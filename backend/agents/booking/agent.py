import logging
import os
import re
import asyncio

from backend.state.session_store import get_session, save_session

from backend.mcp_layer.clients.mcp_client import mcp_client
from backend.agents.booking.intent import (
    detect_fast_path_intent,
    has_explicit_location_hint,
    infer_intent_rule_based,
    is_generic_flight_request,
    should_extract_entities,
    wants_auto_comparison,
    wants_discovery_suggestions,
)
from backend.agents.booking.parsing import extract_local_entities, resolve_clarification_reply
from backend.agents.booking.parsing import resolve_location_token
from backend.agents.booking.response_builder import (
    build_auto_comparison_response,
    build_discovery_response,
    build_next_question,
    build_clarification_response,
    build_concise_response,
    build_flight_results,
    build_generic_fallback_response,
)
from backend.agents.booking.state_manager import merge_booking_state
from backend.agents.booking.theme_rules import find_theme_rule, should_clarify_theme
from backend.agents.booking.constants import SMALL_TALK_RESPONSES
from backend.agents.booking.constants import LOCAL_IATA_CODES
from backend.agents.booking.constants import DESTINATION_TRAITS

from backend.foundry.client import (
    LLM_AVAILABLE,
    classify_user_intent,
    extract_booking_entities,
    generate_chat_response,
    rank_destinations_for_query,
    understand_user_query,
)


class BookingAgent:

    _LLM_MODE = os.getenv("BOOKING_ENABLE_LLM", "auto").lower().strip()
    INSTANT_RESPONSE_MODE = os.getenv("INSTANT_RESPONSE_MODE", "true").lower() == "true"
    USE_LLM_UNDERSTANDING = (
        LLM_AVAILABLE if _LLM_MODE == "auto"
        else (_LLM_MODE == "true" and LLM_AVAILABLE)
    )
    USE_LLM = USE_LLM_UNDERSTANDING and not INSTANT_RESPONSE_MODE
    USE_SECONDARY_INTENT_CLASSIFIER = os.getenv("USE_SECONDARY_INTENT_CLASSIFIER", "false").lower() == "true"
    HAS_REDIS_CONFIG = bool(os.getenv("REDIS_HOST"))
    DEFAULT_ORIGIN = os.getenv("DEFAULT_TRAVEL_ORIGIN", "DEL").upper()
    CITY_LABELS = {
        "DEL": "Delhi",
        "BOM": "Mumbai",
        "BLR": "Bengaluru",
        "GOI": "Goa",
        "HYD": "Hyderabad",
        "DXB": "Dubai",
        "BKK": "Bangkok",
        "MAA": "Chennai",
        "LKO": "Lucknow",
        "CCU": "Kolkata",
        "PNQ": "Pune",
        "AMD": "Ahmedabad",
        "PAT": "Patna",
        "IXR": "Ranchi",
    }
    DISCOVERY_MAX_CANDIDATES = max(3, min(int(os.getenv("DISCOVERY_MAX_CANDIDATES", "6")), 30))
    DISCOVERY_PARALLEL_FETCH = max(2, min(int(os.getenv("DISCOVERY_PARALLEL_FETCH", "6")), 12))
    DISCOVERY_SKIP_LLM_RANK_IF_CLEAR_WINNER = os.getenv("DISCOVERY_SKIP_LLM_RANK_IF_CLEAR_WINNER", "true").lower() == "true"
    DISCOVERY_CLEAR_WINNER_PRICE_GAP_RATIO = max(0.0, min(float(os.getenv("DISCOVERY_CLEAR_WINNER_PRICE_GAP_RATIO", "0.15")), 0.9))

    @classmethod
    def _theme_hint_cities(cls, query: str) -> list[str]:
        rule = find_theme_rule(query)
        return list(rule.display_cities) if rule else []

    @classmethod
    def _theme_confidence(cls, query: str) -> float:
        rule = find_theme_rule(query)
        return rule.confidence if rule else 0.0

    @classmethod
    def _theme_destination_code(cls, query: str) -> str | None:
        rule = find_theme_rule(query)
        if not rule or len(rule.destination_codes) != 1:
            return None
        if rule.confidence < 0.85:
            return None
        return rule.destination_codes[0]

    @classmethod
    def _normalize_entity_code(cls, value: str | None) -> str | None:
        if not value or not isinstance(value, str):
            return None
        cleaned = value.strip()
        upper = cleaned.upper()
        if len(upper) == 3 and upper in LOCAL_IATA_CODES:
            return upper
        return resolve_location_token(cleaned)

    @classmethod
    def _apply_intent_bias_to_ranked_routes(cls, query: str, mcp_result: dict) -> dict:
        if not isinstance(mcp_result, dict):
            return mcp_result

        ranked = mcp_result.get("ranked_routes")
        if not isinstance(ranked, list) or not ranked:
            return mcp_result

        rule = find_theme_rule(query)
        if not rule or not rule.destination_codes:
            return mcp_result

        themed = [
            r for r in ranked
            if isinstance(r, dict) and r.get("destination") in set(rule.destination_codes)
        ]
        if not themed:
            return mcp_result

        def _price(item: dict):
            best = item.get("best_option") if isinstance(item.get("best_option"), dict) else {}
            p = best.get("price")
            return p if isinstance(p, (int, float)) else float("inf")

        themed = sorted(themed, key=_price)
        others = [r for r in ranked if r not in themed]
        mcp_result["ranked_routes"] = themed + others

        best = themed[0]
        if isinstance(best, dict):
            mcp_result["origin"] = best.get("origin") or mcp_result.get("origin")
            mcp_result["destination"] = best.get("destination") or mcp_result.get("destination")
            if isinstance(best.get("best_option"), dict):
                mcp_result["fare"] = best["best_option"].get("price")
                mcp_result["date"] = best["best_option"].get("date")

        return mcp_result

    @classmethod
    def _theme_codes_from_recent_context(cls, query: str, state: dict) -> list[str]:
        codes = []
        rule = find_theme_rule(query)
        if rule:
            codes.extend(list(rule.destination_codes))

        history = state.get("history", [])
        for item in history[-8:]:
            if item.get("role") != "user":
                continue
            h_rule = find_theme_rule(str(item.get("content") or ""))
            if h_rule:
                codes.extend(list(h_rule.destination_codes))

        seen = set()
        unique = []
        for code in codes:
            if code and code not in seen:
                seen.add(code)
                unique.append(code)
        return unique

    @classmethod
    def _query_theme_keywords(cls, query: str) -> set[str]:
        """Extract canonical trait keywords from query, matching DESTINATION_TRAITS vocabulary."""
        text = (query or "").lower()
        # (pattern, canonical_trait_name) — canonical must exist in DESTINATION_TRAITS values
        _checks: list[tuple[str, str]] = [
            (r"\bbeach(es)?\b", "beach"),
            (r"\b(ghat|ghats|riverside)\b", "river"),
            (r"\brivers?\b", "river"),
            (r"\brafting\b", "river"),
            (r"\bdosas?|dosai|idli\b", "dosa"),
            (r"\bfoodie?\b", "food"),
            (r"\b(cuisine|culinary|street\s+food)\b", "food"),
            (r"\bnightlife\b", "nightlife"),
            (r"\b(shopping|mall|retail)\b", "shopping"),
            (r"\bluxury\b", "luxury"),
            (r"\bheritage\b", "heritage"),
            (r"\bculture\b", "culture"),
            (r"\btech\b", "tech"),
            (r"\bweekend\b", "weekend"),
            (r"\b(temple|mandir|shrine)\b", "temple"),
            (r"\b(spiritual|sacred|darshan|dham|religious)\b", "spiritual"),
            (r"\bpilgrimage\b", "spiritual"),
            (r"\bfamily\b", "family"),
            (r"\bromantic\b", "romantic"),
            (r"\bnature\b", "nature"),
            (r"\bsnow\b", "snow"),
            (r"\b(mountain|mountains|hills?)\b", "hills"),
            (r"\bbiryani\b", "biryani"),
            (r"\bparty\b", "party"),
            (r"\badventure\b", "adventure"),
            (r"\b(trek|trekking|hiking)\b", "trek"),
            (r"\bwildlife\b", "wildlife"),
            (r"\b(waterfall|forest|jungle)\b", "nature"),
        ]
        keywords: set[str] = set()
        for pattern, trait in _checks:
            if re.search(pattern, text):
                keywords.add(trait)
        return keywords

    @classmethod
    def _plan_traits(cls, plan: dict | None) -> set[str]:
        if not isinstance(plan, dict):
            return set()
        traits = plan.get("traits") if isinstance(plan.get("traits"), list) else []
        return {str(item).strip().lower() for item in traits if str(item).strip()}

    @classmethod
    def _rank_discovery_routes(cls, query: str, ranked_routes: list[dict], plan: dict | None = None) -> list[dict]:
        wanted = cls._query_theme_keywords(query) | cls._plan_traits(plan)
        theme_rule = find_theme_rule(query)
        preferred_codes = set(theme_rule.destination_codes) if theme_rule else set()
        scored = []

        for row in ranked_routes:
            if not isinstance(row, dict):
                continue
            destination = row.get("destination")
            best = row.get("best_option") if isinstance(row.get("best_option"), dict) else {}
            fare = best.get("price")
            traits = DESTINATION_TRAITS.get(destination, set())
            trait_hits = len(wanted.intersection(traits))
            fare_penalty = float(fare) / 100000.0 if isinstance(fare, (int, float)) else 9.0
            code_bonus = 3.0 if destination in preferred_codes else 0.0
            score = (trait_hits * 2.5) + code_bonus - fare_penalty
            reason_bits = []
            if trait_hits:
                reason_bits.append("matches your trip theme")
            if destination in preferred_codes:
                reason_bits.append("strong theme fit")
            if isinstance(fare, (int, float)):
                reason_bits.append("good fare value")
            scored.append((score, {**row, "reason": ", ".join(reason_bits) or "good overall fit"}))

        if not scored:
            return ranked_routes

        scored.sort(key=lambda item: item[0], reverse=True)
        return [row for _, row in scored]

    @classmethod
    def _theme_fallback_result(cls, query: str, state: dict, plan: dict | None = None) -> dict:
        wanted = cls._query_theme_keywords(query) | cls._plan_traits(plan)
        theme_rule = find_theme_rule(query)
        preferred_codes = list(theme_rule.destination_codes) if theme_rule else []
        origin = state.get("origin") or cls.DEFAULT_ORIGIN
        date = state.get("date")

        scored = []
        for destination, traits in DESTINATION_TRAITS.items():
            if destination == origin:
                continue
            trait_hits = len(wanted.intersection(traits))
            preferred_bonus = 3 if destination in preferred_codes else 0
            score = float(trait_hits + preferred_bonus)
            scored.append((score, destination))

        scored.sort(key=lambda item: (item[0], item[1]), reverse=True)
        top_destinations = [code for _, code in scored[:4] if code]
        ranked_routes = [
            {
                "origin": origin,
                "destination": code,
                "best_option": {"date": date, "price": None},
                "reason": "theme match",
            }
            for code in top_destinations
        ]
        return {
            "origin": origin,
            "destination": top_destinations[0] if top_destinations else None,
            "date": date,
            "fare": None,
            "ranked_routes": ranked_routes,
            "daily_summary": [],
            "options": [],
        }

    @classmethod
    def _theme_fallback_response(cls, query: str, result: dict) -> str:
        # Words too generic to indicate a specific travel theme
        _generic = {"weekend", "family", "travel", "trip"}
        specific_keywords = cls._query_theme_keywords(query) - _generic
        has_specific_theme = bool(specific_keywords or find_theme_rule(query))

        origin = cls.CITY_LABELS.get(result.get("origin"), result.get("origin") or cls.DEFAULT_ORIGIN)

        if not has_specific_theme:
            date_hint = f" for {result.get('date')}" if result.get("date") else ""
            return (
                f"Happy to plan your trip from {origin}{date_hint}! "
                "What kind of experience are you looking for — beach, hills, spiritual, heritage, food, or nightlife? "
                "I will find the best fare-backed destinations."
            )

        ranked_routes = result.get("ranked_routes") if isinstance(result.get("ranked_routes"), list) else []
        city_names = [
            cls.CITY_LABELS.get(row.get("destination"), row.get("destination"))
            for row in ranked_routes
            if isinstance(row, dict)
        ]
        if not city_names:
            return "I understood the kind of trip you want. Share one preference like beach, temple, hills, or weekend and I will narrow it down."

        # Derive trip label directly from the matched theme rule — single source of truth in THEME_RULES
        rule = find_theme_rule(query)
        trip_type = rule.trip_label if rule else "leisure trip"

        joined = ", ".join(city_names[:4])
        if result.get("date"):
            return (
                f"I understood you are planning a {trip_type} from {origin} around {result.get('date')}. "
                f"Best matching options are {joined}. Tap one and I will find the best fares."
            )
        return (
            f"I understood you are planning a {trip_type} from {origin}. "
            f"Best matching options are {joined}. Tap one and I will find the best fares."
        )

    @classmethod
    def _fallback_mcp_result_from_ranked_routes(
        cls,
        ranked_routes: list[dict],
        origin: str | None,
        destination: str | None,
        date: str | None,
    ) -> dict | None:
        if not origin or not destination or not isinstance(ranked_routes, list):
            return None

        matched = None
        for row in ranked_routes:
            if not isinstance(row, dict):
                continue
            if row.get("origin") == origin and row.get("destination") == destination:
                matched = row
                break

        if not isinstance(matched, dict):
            return None

        best = matched.get("best_option") if isinstance(matched.get("best_option"), dict) else {}
        best_price = best.get("price") if isinstance(best.get("price"), (int, float)) else None
        best_date = date or (best.get("date") if isinstance(best.get("date"), str) else None)

        daily_summary = []
        options = []
        if isinstance(best_date, str) and isinstance(best_price, (int, float)):
            daily_summary = [{"date": best_date, "cheapest": best_price, "count": 1}]
            options = [{"id": f"fallback-{origin}-{destination}-{best_date}", "date": best_date, "price": best_price}]

        return {
            "origin": origin,
            "destination": destination,
            "date": best_date,
            "fare": best_price,
            "ranked_routes": ranked_routes,
            "daily_summary": daily_summary,
            "options": options,
        }

    async def _recover_direct_route_from_context(self, state: dict) -> dict | None:
        origin = state.get("origin")
        destination = state.get("destination")
        date = state.get("date")
        if not origin or not destination:
            return None

        cached = state.get("last_flight_results") if isinstance(state.get("last_flight_results"), dict) else None
        cached_ranked = cached.get("ranked_routes") if isinstance(cached, dict) and isinstance(cached.get("ranked_routes"), list) else []
        fallback = self._fallback_mcp_result_from_ranked_routes(cached_ranked, origin, destination, date)
        if isinstance(fallback, dict):
            return fallback

        try:
            baseline = await mcp_client.search_flights(origin=origin, date=date)
        except Exception:
            return None

        baseline_ranked = baseline.get("ranked_routes") if isinstance(baseline, dict) and isinstance(baseline.get("ranked_routes"), list) else []
        return self._fallback_mcp_result_from_ranked_routes(baseline_ranked, origin, destination, date)

    @classmethod
    def _score_destination_for_query(cls, destination: str, fare: float | None, query: str) -> float:
        traits = DESTINATION_TRAITS.get(destination, set())
        wanted = cls._query_theme_keywords(query)
        theme_score = len([k for k in wanted if k in traits])
        fare_penalty = float(fare) / 100000.0 if isinstance(fare, (int, float)) else 9.0
        return float(theme_score) - fare_penalty

    @classmethod
    def _has_clear_price_winner(cls, candidates: list[dict]) -> bool:
        fares = []
        for row in candidates:
            if not isinstance(row, dict):
                continue
            fare = row.get("fare")
            if isinstance(fare, (int, float)) and fare > 0:
                fares.append(float(fare))
        if len(fares) < 2:
            return False
        fares = sorted(fares)
        cheapest = fares[0]
        second = fares[1]
        if second <= 0:
            return False
        gap_ratio = (second - cheapest) / second
        return gap_ratio >= cls.DISCOVERY_CLEAR_WINNER_PRICE_GAP_RATIO
    
    @classmethod
    def _should_clarify_first(cls, query: str, state: dict) -> bool:
        if is_generic_flight_request(query) and not has_explicit_location_hint(query):
            return False

        if has_explicit_location_hint(query):
            return False

        theme_cities = cls._theme_hint_cities(query)
        if theme_cities:
            return should_clarify_theme(query)

        text = (query or "").lower()
        travel_intent = any(word in text for word in ["travel", "fly", "flight", "vacation", "trip", "visit", "go to"])
        return travel_intent and not state.get("origin") and not state.get("destination")
    
    async def handle(
        self,
        session_id: str,
        query: str
    ):

        state = get_session(session_id)

        if "history" not in state:
            state["history"] = []

        logger = logging.getLogger(__name__)
        logger.debug("User query: %s", query)
        logger.debug("State before: %s", state)

        state["history"].append(
            {
                "role": "user",
                "content": query
            }
        )

        async def _contextual_results(current_query: str) -> dict | None:
            cached = state.get("last_flight_results")
            if isinstance(cached, dict):
                return dict(cached)
            if self.INSTANT_RESPONSE_MODE and not state.get("origin") and not state.get("destination"):
                return None
            try:
                snapshot = await mcp_client.search_flights(
                    origin=state.get("origin"),
                    destination=state.get("destination"),
                    date=state.get("date"),
                )
                snapshot = self._apply_intent_bias_to_ranked_routes(current_query, snapshot)
                built = build_flight_results(snapshot, state)
                if isinstance(built, dict):
                    state["last_flight_results"] = built
                return built
            except Exception:
                return None

        async def _render_response(scenario: str, fallback_text: str, mcp_data: dict | None = None) -> str:
            if not self.USE_LLM:
                return fallback_text
            try:
                return await generate_chat_response(
                    state=state,
                    user_message=query,
                    scenario=scenario,
                    mcp_data=mcp_data,
                )
            except Exception:
                return fallback_text

        async def _respond_theme_fallback() -> dict:
            """Build and return a theme-based discovery fallback response."""
            fallback_result = self._theme_fallback_result(query, state, plan)
            rule_resp = self._theme_fallback_response(query, fallback_result)
            # Use LLM for richer destination descriptions when available.
            # Intentionally uses USE_LLM_UNDERSTANDING (not USE_LLM) so the LLM can
            # enhance text even in INSTANT_RESPONSE_MODE — no MCP call is needed here.
            if self.USE_LLM_UNDERSTANDING:
                try:
                    response = await generate_chat_response(
                        state=state,
                        user_message=query,
                        scenario="THEME_DISCOVERY",
                        mcp_data=fallback_result,
                    )
                except Exception:
                    response = rule_resp
            else:
                response = rule_resp
            fr = build_flight_results(fallback_result, state)
            if isinstance(fr, dict):
                state["last_flight_results"] = fr
            state["history"].append({"role": "assistant", "content": response})
            save_session(session_id, state)
            return {"response": response, "flight_results": fr}

        fast_intent = detect_fast_path_intent(query, state)
        inferred_intent, intent_confidence = infer_intent_rule_based(query, state)

        if self.USE_LLM_UNDERSTANDING and self.USE_SECONDARY_INTENT_CLASSIFIER and intent_confidence < 0.7:
            try:
                llm_intent = await classify_user_intent(query, state)
                candidate = str(llm_intent.get("intent") or "").strip().lower()
                candidate_confidence = float(llm_intent.get("confidence") or 0.0)
                allowed = {"booking", "discovery", "small_talk", "greeting", "confirmation", "modify", "unclear"}
                if candidate in allowed and candidate_confidence >= max(0.55, intent_confidence):
                    inferred_intent = candidate
                    intent_confidence = candidate_confidence
            except Exception:
                pass

        if fast_intent == "greeting" and not state.get("origin") and not state.get("destination"):
            fallback = (
                "Hi. I can help you book flights, compare fares, or suggest destinations. "
                "Where would you like to travel from?"
            )
            response = await _render_response("GREETING", fallback, None)
            flight_results = await _contextual_results(query)
            state["history"].append({"role": "assistant", "content": response})
            save_session(session_id, state)
            return {"response": response, "flight_results": flight_results}

        if fast_intent == "small_talk" or inferred_intent == "small_talk":
            text = (query or "").strip().lower()
            fallback = None
            for key, value in SMALL_TALK_RESPONSES.items():
                if key in text:
                    fallback = value
                    break
            if not fallback:
                fallback = "Happy to help. Tell me your route and date whenever you are ready."
            flight_results = await _contextual_results(query)
            response = await _render_response("GENERAL_ASSISTANT", fallback, state.get("last_flight_results") if isinstance(state.get("last_flight_results"), dict) else None)
            state["history"].append({"role": "assistant", "content": response})
            save_session(session_id, state)
            return {"response": response, "flight_results": flight_results}

        local_entities_obj = extract_local_entities(query)
        local_entities = {
            "origin": local_entities_obj.origin,
            "destination": local_entities_obj.destination,
            "date": local_entities_obj.date,
            "passengers": local_entities_obj.passengers,
            "cabin": local_entities_obj.cabin,
        }

        explicit_destination_request = bool(local_entities.get("destination"))
        force_direct_booking = explicit_destination_request and not wants_auto_comparison(query)

        plan = None

        # Generic LLM-first planning block:
        # 1) Understand user intent/entities.
        # 2) Ground choices to MCP-supported destinations.
        # 3) Rank only supported candidates and return best available option.
        if self.USE_LLM_UNDERSTANDING:
            try:
                plan = await understand_user_query(query, state)
            except Exception:
                plan = None

            if isinstance(plan, dict):
                planned_entities = plan.get("entities") if isinstance(plan.get("entities"), dict) else {}

                for key in ["origin", "destination", "date", "passengers", "cabin"]:
                    if not local_entities.get(key) and planned_entities.get(key):
                        local_entities[key] = planned_entities.get(key)

                local_entities["origin"] = self._normalize_entity_code(local_entities.get("origin"))
                local_entities["destination"] = self._normalize_entity_code(local_entities.get("destination"))

                for key in ["origin", "destination", "date", "passengers", "cabin"]:
                    if local_entities.get(key):
                        state[key] = local_entities.get(key)

                needs_discovery = bool(plan.get("needs_suggestions")) or str(plan.get("intent") or "") in {"discovery", "compare"}
                if force_direct_booking:
                    needs_discovery = False
                if needs_discovery:
                    origin = state.get("origin")
                    date = state.get("date")

                    candidates = []

                    if origin:
                        try:
                            baseline = await mcp_client.search_flights(origin=origin, date=date)
                            ranked = baseline.get("ranked_routes") if isinstance(baseline, dict) and isinstance(baseline.get("ranked_routes"), list) else []
                            for row in ranked[:self.DISCOVERY_MAX_CANDIDATES]:
                                if not isinstance(row, dict):
                                    continue
                                dest = row.get("destination")
                                best = row.get("best_option") if isinstance(row.get("best_option"), dict) else {}
                                fare = best.get("price")
                                if isinstance(dest, str) and isinstance(fare, (int, float)):
                                    candidates.append(
                                        {
                                            "origin": origin,
                                            "destination": dest,
                                            "fare": fare,
                                            "date": best.get("date"),
                                            "traits": sorted(list(DESTINATION_TRAITS.get(dest, set()))),
                                            "_mcp": None,
                                        }
                                    )
                        except Exception:
                            candidates = []

                    if not candidates:
                        # Fallback to MCP ranked routes if origin is absent.
                        try:
                            baseline = await mcp_client.search_flights(origin=origin, date=date) if origin else await mcp_client.search_flights()
                            ranked = baseline.get("ranked_routes") if isinstance(baseline, dict) and isinstance(baseline.get("ranked_routes"), list) else []
                            for row in ranked[:8]:
                                if not isinstance(row, dict):
                                    continue
                                org = row.get("origin")
                                dest = row.get("destination")
                                best = row.get("best_option") if isinstance(row.get("best_option"), dict) else {}
                                fare = best.get("price")
                                if isinstance(org, str) and isinstance(dest, str) and isinstance(fare, (int, float)):
                                    candidates.append(
                                        {
                                            "origin": org,
                                            "destination": dest,
                                            "fare": fare,
                                            "date": best.get("date"),
                                            "traits": sorted(list(DESTINATION_TRAITS.get(dest, set()))),
                                        }
                                    )
                        except Exception:
                            candidates = []

                    if candidates:
                        ranked = []
                        if not (self.DISCOVERY_SKIP_LLM_RANK_IF_CLEAR_WINNER and self._has_clear_price_winner(candidates)):
                            ranking = await rank_destinations_for_query(query, state, candidates)
                            ranked = ranking.get("ranked") if isinstance(ranking, dict) and isinstance(ranking.get("ranked"), list) else []

                        # Map ranking output back to real candidate rows.
                        scored = []
                        for item in ranked:
                            if not isinstance(item, dict):
                                continue
                            org = item.get("origin")
                            dest = item.get("destination")
                            score = item.get("score") if isinstance(item.get("score"), (int, float)) else 0.0
                            reason = str(item.get("reason") or "")
                            matched = next((c for c in candidates if c.get("origin") == org and c.get("destination") == dest), None)
                            if matched:
                                scored.append({**matched, "score": float(score), "reason": reason})

                        if not scored:
                            scored = [{**c, "score": -float(c.get("fare", 0)) / 100000.0, "reason": "fare-ranked"} for c in candidates]

                        scored = sorted(scored, key=lambda x: x.get("score", float("-inf")), reverse=True)
                        best = scored[0]
                        best_origin = best.get("origin")
                        best_destination = best.get("destination")

                        selected = best.get("_mcp") if isinstance(best.get("_mcp"), dict) else None
                        if not isinstance(selected, dict):
                            selected = await mcp_client.search_flights(
                                origin=best_origin,
                                destination=best_destination,
                                date=state.get("date"),
                            )
                        selected["ranked_routes"] = [
                            {
                                "origin": c.get("origin"),
                                "destination": c.get("destination"),
                                "best_option": {"price": c.get("fare"), "date": c.get("date")},
                                "reason": c.get("reason"),
                            }
                            for c in scored[:5]
                        ]

                        state["origin"] = best_origin
                        state["destination"] = best_destination

                        response = await _render_response(
                            "GROUNDED_DISCOVERY",
                            build_discovery_response(selected, state),
                            selected,
                        )
                        flight_results = build_flight_results(selected, state)
                        if isinstance(flight_results, dict):
                            state["last_flight_results"] = flight_results

                        state["history"].append({"role": "assistant", "content": response})
                        save_session(session_id, state)
                        return {"response": response, "flight_results": flight_results}

                # LLM-first generic handling for non-discovery turns.
                plan_confidence = float(plan.get("confidence") or 0.0)
                plan_intent = str(plan.get("intent") or "unclear").strip().lower()

                if plan_confidence >= 0.55:
                    if plan_intent in {"small_talk", "greeting", "confirmation"}:
                        mcp_context = None
                        try:
                            mcp_context = await mcp_client.search_flights(
                                origin=state.get("origin"),
                                destination=state.get("destination"),
                                date=state.get("date"),
                            )
                        except Exception:
                            mcp_context = None

                        response = await _render_response(
                            "GENERAL_ASSISTANT",
                            "Happy to help. Tell me your route and I will suggest the best options.",
                            mcp_context,
                        )
                        flight_results = build_flight_results(mcp_context, state) if isinstance(mcp_context, dict) else None
                        if isinstance(flight_results, dict):
                            state["last_flight_results"] = flight_results
                        state["history"].append({"role": "assistant", "content": response})
                        save_session(session_id, state)
                        return {"response": response, "flight_results": flight_results}

                    if state.get("origin") and state.get("destination"):
                        try:
                            grounded = await mcp_client.search_flights(
                                origin=state.get("origin"),
                                destination=state.get("destination"),
                                date=state.get("date"),
                            )
                        except Exception:
                            grounded = None

                        if isinstance(grounded, dict):
                            response = await _render_response(
                                "GROUNDED_BOOKING",
                                build_concise_response(grounded, state) or build_generic_fallback_response(grounded, state),
                                grounded,
                            )
                            flight_results = build_flight_results(grounded, state)
                            if isinstance(flight_results, dict):
                                state["last_flight_results"] = flight_results
                            state["history"].append({"role": "assistant", "content": response})
                            save_session(session_id, state)
                            return {"response": response, "flight_results": flight_results}

                    response = await _render_response(
                        "MISSING_INFO",
                        build_next_question(state),
                        None,
                    )
                    flight_results = await _contextual_results(query)
                    state["history"].append({"role": "assistant", "content": response})
                    save_session(session_id, state)
                    return {"response": response, "flight_results": flight_results}

        theme_rule = find_theme_rule(query)
        theme_driven_query = bool(theme_rule)

        # Discovery path works with origin-only, destination-only, or no explicit route using Redis-backed MCP data.
        if not force_direct_booking and (wants_discovery_suggestions(query) or inferred_intent == "discovery" or theme_driven_query):
            if local_entities.get("origin"):
                state["origin"] = local_entities.get("origin")
            if local_entities.get("destination"):
                state["destination"] = local_entities.get("destination")
            if local_entities.get("date"):
                state["date"] = local_entities.get("date")
            if not state.get("origin"):
                state["origin"] = self.DEFAULT_ORIGIN

            # For theme-led asks (e.g., spiritual place), avoid getting stuck on previous destination.
            if theme_driven_query and not has_explicit_location_hint(query) and not local_entities.get("destination"):
                state["destination"] = None

            if self.INSTANT_RESPONSE_MODE and not state.get("destination"):
                return await _respond_theme_fallback()

            if not self.HAS_REDIS_CONFIG:
                return await _respond_theme_fallback()

            try:
                mcp_result = await mcp_client.search_flights(
                    origin=state.get("origin"),
                    destination=state.get("destination"),
                    date=state.get("date"),
                )
                mcp_result = self._apply_intent_bias_to_ranked_routes(query, mcp_result)
                ranked_routes = mcp_result.get("ranked_routes") if isinstance(mcp_result.get("ranked_routes"), list) else []
                if ranked_routes:
                    mcp_result["ranked_routes"] = self._rank_discovery_routes(query, ranked_routes, plan)[:4]
                    best_ranked = mcp_result["ranked_routes"][0]
                    if isinstance(best_ranked, dict):
                        mcp_result["origin"] = best_ranked.get("origin") or mcp_result.get("origin")
                        mcp_result["destination"] = best_ranked.get("destination") or mcp_result.get("destination")
                        best_option = best_ranked.get("best_option") if isinstance(best_ranked.get("best_option"), dict) else {}
                        mcp_result["fare"] = best_option.get("price") or mcp_result.get("fare")
                        mcp_result["date"] = best_option.get("date") or mcp_result.get("date")
                if not state.get("origin") and mcp_result.get("origin"):
                    state["origin"] = mcp_result.get("origin")
                if not state.get("destination") and mcp_result.get("destination"):
                    state["destination"] = mcp_result.get("destination")

                response = build_discovery_response(mcp_result, state)
                response = await _render_response(
                    "MCP_DISCOVERY",
                    response,
                    mcp_result if isinstance(mcp_result, dict) else None,
                )

                flight_results = build_flight_results(mcp_result, state)
                if isinstance(flight_results, dict):
                    state["last_flight_results"] = flight_results
                state["history"].append({"role": "assistant", "content": response})
                save_session(session_id, state)
                return {"response": response, "flight_results": flight_results}
            except Exception:
                return await _respond_theme_fallback()

        if inferred_intent == "unclear" and not local_entities.get("origin") and not local_entities.get("destination"):
            fallback = (
                "I want to make sure I understood you correctly. "
                "Are you looking to book a flight, or would you like destination suggestions based on current fares?"
            )
            flight_results = await _contextual_results(query)
            response = await _render_response(
                "UNCLEAR_INTENT",
                fallback,
                state.get("last_flight_results") if isinstance(state.get("last_flight_results"), dict) else None,
            )
            state["history"].append({"role": "assistant", "content": response})
            save_session(session_id, state)
            return {"response": response, "flight_results": flight_results}

        if wants_auto_comparison(query):
            origin = state.get("origin") or local_entities.get("origin")
            candidate_dests = []

            if state.get("destination"):
                candidate_dests.append(state.get("destination"))
            if local_entities.get("destination"):
                candidate_dests.append(local_entities.get("destination"))

            candidate_dests.extend(self._theme_codes_from_recent_context(query, state))

            if origin:
                try:
                    trend_result = await mcp_client.search_flights(origin=origin)
                    ranked = trend_result.get("ranked_routes") if isinstance(trend_result, dict) else []
                    if isinstance(ranked, list):
                        for row in ranked[:6]:
                            if isinstance(row, dict) and isinstance(row.get("destination"), str):
                                candidate_dests.append(row.get("destination"))
                except Exception:
                    pass

            # Deduplicate while preserving order.
            seen = set()
            deduped = []
            for code in candidate_dests:
                if code and code not in seen:
                    seen.add(code)
                    deduped.append(code)

            if origin and len(deduped) >= 2:
                async def _fetch_compare(dest: str) -> dict | None:
                    try:
                        r = await mcp_client.search_flights(
                            origin=origin,
                            destination=dest,
                            date=state.get("date"),
                        )
                    except Exception:
                        return None

                    fare = r.get("fare") if isinstance(r, dict) else None
                    if not isinstance(fare, (int, float)):
                        options = r.get("options") if isinstance(r, dict) and isinstance(r.get("options"), list) else []
                        priced = [o.get("price") for o in options if isinstance(o, dict) and isinstance(o.get("price"), (int, float))]
                        fare = min(priced) if priced else None

                    score = self._score_destination_for_query(dest, fare, query)
                    theme_score = len([k for k in self._query_theme_keywords(query) if k in DESTINATION_TRAITS.get(dest, set())])
                    return {
                        "origin": origin,
                        "destination": dest,
                        "fare": fare,
                        "score": score,
                        "theme_score": theme_score,
                        "result": r,
                    }

                fetched = await asyncio.gather(*[_fetch_compare(dest) for dest in deduped[:5]])
                comparisons = [row for row in fetched if isinstance(row, dict)]

                comparisons = [c for c in comparisons if isinstance(c.get("fare"), (int, float))]
                comparisons = sorted(comparisons, key=lambda x: x.get("score", float("-inf")), reverse=True)
                best_result = comparisons[0] if comparisons else None

                if comparisons and best_result and isinstance(best_result.get("result"), dict):
                    state["origin"] = origin
                    state["destination"] = best_result.get("destination")

                    ranked_routes = [
                        {
                            "origin": c.get("origin"),
                            "destination": c.get("destination"),
                            "best_option": {
                                "price": c.get("fare"),
                                "date": (c.get("result") or {}).get("date"),
                            },
                        }
                        for c in comparisons[:5]
                    ]

                    selected_result = dict(best_result.get("result") or {})
                    selected_result["ranked_routes"] = ranked_routes

                    response = await _render_response(
                        "AUTO_COMPARISON",
                        build_auto_comparison_response(comparisons, best_result, query),
                        selected_result,
                    )
                    flight_results = build_flight_results(selected_result, state)
                    if isinstance(flight_results, dict):
                        state["last_flight_results"] = flight_results

                    state["history"].append({"role": "assistant", "content": response})
                    save_session(session_id, state)
                    return {"response": response, "flight_results": flight_results}

        if self._should_clarify_first(query, state):
            theme_cities = self._theme_hint_cities(query)
            theme_confidence = self._theme_confidence(query)
            fallback = build_clarification_response(
                theme_cities=theme_cities,
                theme_confidence=theme_confidence,
                state=state,
            )

            rule = find_theme_rule(query)
            if rule and should_clarify_theme(query):
                state["clarification"] = {
                    "kind": "destination",
                    "options": list(rule.destination_codes),
                    "labels": list(rule.display_cities),
                    "source": "theme_rule",
                }

            flight_results = await _contextual_results(query)
            response = await _render_response(
                "CLARIFICATION",
                fallback,
                state.get("last_flight_results") if isinstance(state.get("last_flight_results"), dict) else None,
            )
            state["history"].append(
                {
                    "role": "assistant",
                    "content": response
                }
            )
            save_session(session_id, state)
            return {
                "response": response,
                "flight_results": flight_results
            }

        generic_flight_request = is_generic_flight_request(query) and not has_explicit_location_hint(query)
        skip_extraction = generic_flight_request

        clarification_entities_obj = resolve_clarification_reply(
            query,
            state.get("clarification")
        )
        clarification_entities = {
            "origin": clarification_entities_obj.origin,
            "destination": clarification_entities_obj.destination,
            "date": clarification_entities_obj.date,
            "passengers": clarification_entities_obj.passengers,
            "cabin": clarification_entities_obj.cabin,
        }

        if any(clarification_entities.values()):
            entities = clarification_entities
        elif any(local_entities.values()):
            entities = local_entities
        elif skip_extraction:
            entities = {
                "origin": None,
                "destination": None,
                "date": None,
                "passengers": None,
                "cabin": None,
            }
        elif self.USE_LLM_UNDERSTANDING and should_extract_entities(query, state):
            entities = await extract_booking_entities(
                query,
                state
            )
        else:
            entities = {
                "origin": None,
                "destination": None,
                "date": None,
                "passengers": None,
                "cabin": None,
            }

        theme_destination = self._theme_destination_code(query)
        if theme_destination and not has_explicit_location_hint(query) and not entities.get("destination"):
            entities["destination"] = theme_destination

        entities["origin"] = self._normalize_entity_code(entities.get("origin"))
        entities["destination"] = self._normalize_entity_code(entities.get("destination"))

        logger.debug("Extracted entities: %s", entities)

        if has_explicit_location_hint(query):
            state["clarification"] = None
            
        if entities.get("destination") and state.get("clarification"):
            state["clarification"] = None

        state = merge_booking_state(state=state, entities=entities, query=query)

        logger.debug("State after update: %s", state)

        if not state.get("origin") or not state.get("destination"):
            response = await _render_response("MISSING_INFO", build_next_question(state), None)

            flight_results = await _contextual_results(query)
            state["history"].append({"role": "assistant", "content": response})
            save_session(session_id, state)
            return {
                "response": response,
                "flight_results": flight_results,
            }

        try:

            mcp_result = await mcp_client.search_flights(
                origin=state.get("origin"),
                destination=state.get("destination"),
                date=state.get("date")
            )

            logger.debug("MCP result: %s", mcp_result)

        except Exception as e:

            logger.exception("MCP search failed: %s", e)

            recovered = await self._recover_direct_route_from_context(state)
            if isinstance(recovered, dict):
                response = build_concise_response(recovered, state) or build_generic_fallback_response(recovered, state)
                state["history"].append(
                    {
                        "role": "assistant",
                        "content": response
                    }
                )
                save_session(
                    session_id,
                    state
                )

                flight_results = build_flight_results(recovered, state)
                if isinstance(flight_results, dict):
                    state["last_flight_results"] = flight_results

                return {
                    "response": response,
                    "flight_results": flight_results
                }

            return {
                "response": "Sorry, I could not retrieve flight information."
            }

        concise_response = build_concise_response(mcp_result, state)
        response = concise_response

        if self.USE_LLM:
            try:
                response = await generate_chat_response(
                    state=state,
                    user_message=query,
                    scenario="MCP_FLIGHT_SEARCH",
                    mcp_data=mcp_result
                )
            except Exception:
                response = concise_response or build_generic_fallback_response(mcp_result, state)
        elif not response:
            response = build_generic_fallback_response(mcp_result, state)

        state["history"].append(
            {
                "role": "assistant",
                "content": response
            }
        )

        save_session(
            session_id,
            state
        )

        flight_results = build_flight_results(mcp_result, state)
        if isinstance(flight_results, dict):
            state["last_flight_results"] = flight_results

        return {
            "response": response,
            "flight_results": flight_results
        }


logging.getLogger(__name__).debug("Booking agent initialized")

booking_agent = BookingAgent()