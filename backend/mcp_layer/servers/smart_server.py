import os
import sys
from datetime import datetime
from functools import lru_cache
from typing import Optional

os.environ.setdefault("FASTMCP_LOG_ENABLED", "false")
os.environ.setdefault("FASTMCP_LOG_LEVEL", "ERROR")

from fastmcp import FastMCP

sys.path.append(os.path.abspath(os.path.dirname(__file__)))

from redis_flight_service import (
    get_available_destinations_for_origin,
    get_available_origins_for_destination,
    get_least_flight_for_date,
    get_least_flights_for_next_7_days,
)
from trends_service import TrendsService


mcp = FastMCP("smart-flight-server")
FAST_FAIL_EXTERNAL = os.getenv("SMART_SERVER_FAST_FAIL", "true").lower() == "true"


# ============================================
# CACHES
# ============================================


@lru_cache(maxsize=1000)
def cached_next_7_days(origin, destination):
    return get_least_flights_for_next_7_days(origin, destination, "LKR")


@lru_cache(maxsize=2000)
def cached_single_date(origin, destination, date):
    return get_least_flight_for_date(origin, destination, date, "LKR")


# ============================================
# HELPERS
# ============================================


def extract_min_fare(data):

    best_price = float("inf")
    best_date = None

    for date, val in data.get("next_7_days", {}).items():

        if not val:
            continue

        fare = val.get("fare")

        if not fare:
            continue

        if "lowestFare" in fare and fare["lowestFare"] is not None:
            price = fare["lowestFare"]
        elif "amount" in fare and fare["amount"] is not None:
            price = fare["amount"]
        else:
            continue

        if not isinstance(price, (int, float)):
            continue

        if price < best_price:
            best_price = price
            best_date = date

    if best_date is None:
        return None

    return {
        "date": best_date,
        "price": best_price
    }


def extract_price(result):
    if not result or "fare" not in result:
        return None

    fare = result["fare"]
    if "lowestFare" in fare:
        return fare["lowestFare"]
    if "amount" in fare:
        return fare["amount"]
    return None


def _to_float(value):
    if isinstance(value, (int, float)):
        return float(value)
    return None


def extract_options_from_fare(fare_payload, date, route, limit=4):
    """Extract candidate fare options from a fare payload."""

    if not isinstance(fare_payload, dict):
        return []

    candidates = []

    def walk(node):
        if isinstance(node, dict):
            for key, value in node.items():
                key_l = str(key).lower()
                if key_l in {"lowestfare", "amount", "price", "fare", "totalfare"}:
                    numeric = _to_float(value)
                    if numeric is not None:
                        candidates.append(numeric)
                walk(value)
        elif isinstance(node, list):
            for item in node:
                walk(item)

    walk(fare_payload)

    if not candidates:
        single = extract_price({"fare": fare_payload})
        if isinstance(single, (int, float)):
            candidates = [float(single)]

    unique_prices = sorted(set(candidates))[:limit]

    return [
        {
            "id": f"{route}-{date}-{idx+1}",
            "route": route,
            "date": date,
            "price": price,
        }
        for idx, price in enumerate(unique_prices)
    ]


def ensure_minimum_options(options, route, date, target_count):
    """Return only Redis-derived options; never synthesize fares."""
    normalized = [opt for opt in options if isinstance(opt, dict) and isinstance(opt.get("price"), (int, float))]
    normalized = sorted(normalized, key=lambda x: x["price"])
    return normalized[:target_count]


def expand_undated_options(options, daily_summary, route, target_count=12):
    """Return only Redis-derived undated options; no synthetic expansion."""
    valid = [
        item for item in options
        if isinstance(item, dict)
        and isinstance(item.get("date"), str)
        and isinstance(item.get("price"), (int, float))
    ]

    valid = sorted(valid, key=lambda x: x["price"])[:target_count]

    counts_by_date = {}
    for item in valid:
        counts_by_date[item["date"]] = counts_by_date.get(item["date"], 0) + 1

    for summary in daily_summary:
        date = summary.get("date") if isinstance(summary, dict) else None
        if isinstance(date, str):
            summary["count"] = counts_by_date.get(date, 0)

    return valid


def build_daily_summary_from_next_7_days(route, data):
    daily_summary = []
    all_options = []

    for date, val in (data.get("next_7_days") or {}).items():
        if not val or not isinstance(val, dict):
            daily_summary.append(
                {
                    "date": date,
                    "cheapest": None,
                    "count": 0,
                }
            )
            continue

        fare_payload = val.get("fare") if isinstance(val.get("fare"), dict) else val
        options = extract_options_from_fare(fare_payload, date, route, limit=8)
        cheapest = options[0]["price"] if options else None
        daily_summary.append(
            {
                "date": date,
                "cheapest": cheapest,
                "count": len(options),
            }
        )
        all_options.extend(options)

    all_options = sorted(all_options, key=lambda x: x["price"])[:12]
    return daily_summary, all_options


def build_dated_route_result(route, date, raw_result):
    price = extract_price(raw_result)
    fare_payload = raw_result.get("fare") if isinstance(raw_result, dict) else None
    same_day_options = extract_options_from_fare(fare_payload, date, route, limit=4)

    if not same_day_options and isinstance(price, (int, float)):
        same_day_options = [
            {
                "id": f"{route}-{date}-1",
                "route": route,
                "date": date,
                "price": float(price),
            }
        ]

    same_day_options = ensure_minimum_options(same_day_options, route, date, target_count=4)
    best_price = same_day_options[0]["price"] if same_day_options else price
    best_option = {
        "date": date,
        "price": best_price,
    } if best_price is not None else None

    return {
        "route": route,
        "best_option": best_option,
        "daily_summary": [
            {
                "date": date,
                "cheapest": best_price,
                "count": len(same_day_options),
            }
        ],
        "options": same_day_options,
    }


def build_undated_route_result(route, data):
    best = extract_min_fare(data)
    daily_summary, options = build_daily_summary_from_next_7_days(route, data)
    options = expand_undated_options(options, daily_summary, route, target_count=12)
    return {
        "route": route,
        "best_option": best,
        "daily_summary": daily_summary,
        "options": options,
    }


def build_route_result(origin, destination, date):
    route = f"{origin}-{destination}"
    if date:
        raw_result = cached_single_date(origin, destination, date)
        return build_dated_route_result(route, date, raw_result)

    data = cached_next_7_days(origin, destination)
    return build_undated_route_result(route, data)


def extract_best_price(result):
    best = result.get("best_option") if isinstance(result, dict) else None
    if not isinstance(best, dict):
        return None
    price = best.get("price")
    return price if isinstance(price, (int, float)) else None


def is_valid_iata(code):
    return isinstance(code, str) and len(code) == 3 and code.isalpha()


def is_valid_date(date_text):
    try:
        datetime.strptime(date_text, "%Y-%m-%d")
        return True
    except Exception:
        return False


# ============================================
# MAIN TOOL
# ============================================


@mcp.tool()
def smart_flight_search(
    origin: Optional[str] = None,
    destination: Optional[str] = None,
    date: Optional[str] = None
):

    try:
        if origin:
            origin = origin.upper()
        if destination:
            destination = destination.upper()

        if origin and not is_valid_iata(origin):
            return {"error": "Invalid origin IATA code"}

        if destination and not is_valid_iata(destination):
            return {"error": "Invalid destination IATA code"}

        if date and not is_valid_date(date):
            return {"error": "Invalid date format. Expected YYYY-MM-DD"}

        if not origin and not destination:
            origin = "DEL"

        # Full route path can resolve directly without trends lookup.
        if origin and destination:
            return build_route_result(origin, destination, date)

        if origin:
            redis_destinations = get_available_destinations_for_origin(origin, limit=40)
            candidates = [{"destination": d, "score": None} for d in redis_destinations]
            if not candidates and not FAST_FAIL_EXTERNAL:
                trends = TrendsService()
                candidates = trends.get_destinations(origin, limit=20)
            if not candidates:
                return {
                    "origin": origin,
                    "message": "No destination trends available"
                }
            best_result = None
            best_price = None
            ranked_routes = []

            for candidate in candidates:
                dest = candidate.get("destination")
                if not isinstance(dest, str):
                    continue

                candidate_result = build_route_result(origin, dest, date)
                candidate_price = extract_best_price(candidate_result)

                if candidate_price is None:
                    continue

                ranked_routes.append(
                    {
                        "origin": origin,
                        "destination": dest,
                        "score": candidate.get("score"),
                        "best_option": candidate_result.get("best_option"),
                    }
                )

                if best_price is None or candidate_price < best_price:
                    best_price = candidate_price
                    best_result = candidate_result

            if best_result is None:
                return {
                    "origin": origin,
                    "message": "No pricing data available for suggested destinations"
                }

            ranked_routes = sorted(
                ranked_routes,
                key=lambda x: (x.get("best_option") or {}).get("price") if isinstance((x.get("best_option") or {}).get("price"), (int, float)) else float("inf")
            )

            if isinstance(best_result, dict):
                best_result["ranked_routes"] = ranked_routes
            return best_result

        if destination:
            redis_origins = get_available_origins_for_destination(destination, limit=40)
            candidates = [{"origin": o, "score": None} for o in redis_origins]
            if not candidates and not FAST_FAIL_EXTERNAL:
                trends = TrendsService()
                candidates = trends.get_origins(destination, limit=20)
            if not candidates:
                return {
                    "destination": destination,
                    "message": "No origin trends available"
                }
            best_result = None
            best_price = None
            ranked_routes = []

            for candidate in candidates:
                org = candidate.get("origin")
                if not isinstance(org, str):
                    continue

                candidate_result = build_route_result(org, destination, date)
                candidate_price = extract_best_price(candidate_result)

                if candidate_price is None:
                    continue

                ranked_routes.append(
                    {
                        "origin": org,
                        "destination": destination,
                        "score": candidate.get("score"),
                        "best_option": candidate_result.get("best_option"),
                    }
                )

                if best_price is None or candidate_price < best_price:
                    best_price = candidate_price
                    best_result = candidate_result

            if best_result is None:
                return {
                    "destination": destination,
                    "message": "No pricing data available"
                }

            ranked_routes = sorted(
                ranked_routes,
                key=lambda x: (x.get("best_option") or {}).get("price") if isinstance((x.get("best_option") or {}).get("price"), (int, float)) else float("inf")
            )

            if isinstance(best_result, dict):
                best_result["ranked_routes"] = ranked_routes
            return best_result

        return {"error": "Unable to resolve route"}

    except Exception as e:
        return {"error": str(e)}


@mcp.tool()
def list_supported_destinations(
    origin: Optional[str] = None,
    limit: int = 30,
):
    try:
        if origin:
            origin = origin.upper()
            if not is_valid_iata(origin):
                return {"error": "Invalid origin IATA code"}

        safe_limit = max(1, min(int(limit or 30), 100))
        if origin:
            redis_destinations = get_available_destinations_for_origin(origin, limit=safe_limit)
            rows = []
            if not FAST_FAIL_EXTERNAL:
                trends = TrendsService()
                rows = trends.get_destinations(origin, limit=safe_limit)
            trend_destinations = [r.get("destination") for r in rows if isinstance(r, dict) and isinstance(r.get("destination"), str)]
            destinations = []
            seen = set()
            for d in redis_destinations + trend_destinations:
                if isinstance(d, str) and d not in seen:
                    seen.add(d)
                    destinations.append(d)
                if len(destinations) >= safe_limit:
                    break
            return {
                "origin": origin,
                "destinations": destinations,
                "rows": rows,
            }

        if FAST_FAIL_EXTERNAL:
            return {
                "destinations": [],
                "count": 0,
            }

        trends = TrendsService()
        trends._fetch_and_build()
        destinations = sorted(list(getattr(trends, "destination_map", {}).keys()))[:safe_limit]
        return {
            "destinations": destinations,
            "count": len(destinations),
        }
    except Exception as e:
        return {"error": str(e)}


# ============================================
# RUN
# ============================================


if __name__ == "__main__":
    try:
        mcp.run(transport="stdio")
    except Exception as e:
        print(f"SERVER CRASH: {e}", file=sys.stderr)
        raise
