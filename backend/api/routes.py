from fastapi import APIRouter
import os
from backend.models.schemas import ChatRequest, MultiRouteFaresRequest
from backend.orchestrator.orchestrator import orchestrator
from backend.state.session_store import get_session
from backend.mcp_layer.servers.redis_flight_service import get_least_flights_for_next_n_days

import time

router = APIRouter()
INSTANT_RESPONSE_MODE = os.getenv("INSTANT_RESPONSE_MODE", "true").lower() == "true"


def _build_suggested_options(flight_results: dict | None) -> list[dict[str, str]]:
    if not isinstance(flight_results, dict):
        return [
            {"label": "Cheapest routes this week", "query": "Show me cheapest flight routes this week"},
            {"label": "Top destination suggestions", "query": "Suggest top destinations based on current fares"},
            {"label": "Best weekend trip options", "query": "Show best weekend trip options"},
            {"label": "Lowest fares from Delhi", "query": "Show lowest fares from DEL"},
        ]

    options: list[dict[str, str]] = []

    ranked = flight_results.get("ranked_routes") if isinstance(flight_results.get("ranked_routes"), list) else []
    for row in ranked[:4]:
        if not isinstance(row, dict):
            continue
        origin = row.get("origin")
        destination = row.get("destination")
        best = row.get("best_option") if isinstance(row.get("best_option"), dict) else {}
        date = best.get("date")
        if isinstance(origin, str) and isinstance(destination, str):
            label = f"{origin} -> {destination}"
            if isinstance(date, str) and date:
                label = f"{label} ({date})"
            options.append(
                {
                    "label": label,
                    "query": f"Show flight options from {origin} to {destination}" + (f" on {date}" if isinstance(date, str) and date else ""),
                }
            )

    if options:
        return options[:4]

    origin = flight_results.get("origin")
    destination = flight_results.get("destination")
    daily = flight_results.get("daily_summary") if isinstance(flight_results.get("daily_summary"), list) else []
    for d in daily[:4]:
        if not isinstance(d, dict):
            continue
        date = d.get("date")
        if isinstance(origin, str) and isinstance(destination, str) and isinstance(date, str):
            options.append(
                {
                    "label": f"{origin} -> {destination} ({date})",
                    "query": f"Show flight options from {origin} to {destination} on {date}",
                }
            )

    if options:
        return options[:4]

    fallback_options: list[dict[str, str]] = [
        {"label": "Cheapest routes this week", "query": "Show me cheapest flight routes this week"},
        {"label": "Top destination suggestions", "query": "Suggest top destinations based on current fares"},
        {"label": "Best weekend trip options", "query": "Show best weekend trip options"},
    ]

    if isinstance(origin, str) and origin:
        fallback_options.insert(0, {"label": f"Best fares from {origin}", "query": f"Show best fares from {origin}"})
    elif isinstance(destination, str) and destination:
        fallback_options.insert(0, {"label": f"Best routes to {destination}", "query": f"Show best routes to {destination}"})
    else:
        fallback_options.insert(0, {"label": "Lowest fares from Delhi", "query": "Show lowest fares from DEL"})

    return fallback_options[:4]


async def _ensure_flight_results(session_id: str, result: dict) -> dict:
    if not isinstance(result, dict):
        return {"response": "Sorry, something went wrong.", "flight_results": None, "suggested_options": []}

    state = get_session(session_id)

    if isinstance(result.get("flight_results"), dict):
        out = dict(result)
        out["flight_results"] = dict(out["flight_results"])
        out["flight_results"]["refresh_nonce"] = int(time.time() * 1000)
        state["last_flight_results"] = out["flight_results"]
        out["suggested_options"] = _build_suggested_options(out.get("flight_results"))
        return out

    cached = state.get("last_flight_results") if isinstance(state.get("last_flight_results"), dict) else None
    if isinstance(cached, dict):
        out = dict(result)
        out["flight_results"] = dict(cached)
        out["flight_results"]["refresh_nonce"] = int(time.time() * 1000)
        out["suggested_options"] = _build_suggested_options(out.get("flight_results"))
        return out

    origin = state.get("origin")
    destination = state.get("destination")
    date = state.get("date")

    if INSTANT_RESPONSE_MODE:
        out = dict(result)
        out["flight_results"] = None
        out["suggested_options"] = _build_suggested_options(None)
        return out

    mcp_result = None
    computed = None
    try:
        from backend.mcp_layer.clients.mcp_client import mcp_client
        from backend.agents.booking.response_builder import build_flight_results
        if origin or destination:
            mcp_result = await mcp_client.search_flights(origin=origin, destination=destination, date=date)
            computed = build_flight_results(mcp_result, state) if isinstance(mcp_result, dict) else None
    except Exception:
        mcp_result = None
        computed = None
    if isinstance(computed, dict):
        computed["refresh_nonce"] = int(time.time() * 1000)
        state["last_flight_results"] = computed

    out = dict(result)
    out["flight_results"] = computed
    out["suggested_options"] = _build_suggested_options(computed)
    return out


@router.post("/chat")
async def chat(request: ChatRequest):

    try:

        result = await orchestrator.process_message(
            session_id=request.session_id,
            user_message=request.message
        )

        normalized = await _ensure_flight_results(request.session_id, result)
        return normalized

    except Exception as e:

        import traceback

        traceback.print_exc()

        return {
            "error": str(e)
        }


@router.post("/fares/multi-route")
async def multi_route_fares(request: MultiRouteFaresRequest):
    """
    Fetch real Redis fares for multiple routes for the next N days.
    Returns a mapping of "ORIGIN-DESTINATION" -> {date: lowestFare (INR number)}.
    """
    safe_days = max(1, min(int(request.days or 5), 14))
    currency = (request.currency or "INR").upper()
    result: dict[str, dict[str, float | None]] = {}

    for route in request.routes:
        origin = route.origin.strip().upper()[:3]
        destination = route.destination.strip().upper()[:3]
        if not origin or not destination:
            continue

        key = f"{origin}-{destination}"
        redis_data = get_least_flights_for_next_n_days(
            origin=origin,
            destination=destination,
            currency=currency,
            days=safe_days,
        )

        date_fares: dict[str, float | None] = {}
        next_n = redis_data.get("next_7_days") if isinstance(redis_data, dict) else None
        if isinstance(next_n, dict):
            for date_str, payload in next_n.items():
                if payload is None:
                    date_fares[date_str] = None
                    continue
                fare_obj = payload.get("fare") if isinstance(payload, dict) else None
                # Extract lowestFare from the nested fare object
                lowest: float | None = None
                if isinstance(fare_obj, dict):
                    lf = fare_obj.get("lowestFare")
                    if lf is None:
                        lf = fare_obj.get("totalFare") or fare_obj.get("fare")
                    if isinstance(lf, (int, float)):
                        lowest = float(lf)
                    elif isinstance(lf, str):
                        try:
                            lowest = float(lf.replace(",", ""))
                        except ValueError:
                            lowest = None
                date_fares[date_str] = lowest

        result[key] = date_fares

    return {"routes": result}