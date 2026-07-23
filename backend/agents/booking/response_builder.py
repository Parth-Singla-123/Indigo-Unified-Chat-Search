def format_fare(value) -> str:
    if not isinstance(value, (int, float)):
        return "--"
    if float(value).is_integer():
        return f"₹{int(value):,}"
    return f"₹{value:,.2f}"


def build_next_question(state: dict) -> str | None:
    origin = state.get("origin")
    destination = state.get("destination")
    date = state.get("date")

    if destination and not origin:
        return "Great choice. Which city would you like to fly from?"
    if origin and not destination:
        return "Nice. Where would you like to travel to? I can also suggest options if you are undecided."
    if origin and destination and not date:
        return "Perfect. When would you like to travel?"
    return "I can help with routes and fares. Tell me your origin city, or say 'suggest destinations' and I will find options from available fare data."


def build_discovery_response(mcp_result: dict | None, state: dict) -> str:
    if not isinstance(mcp_result, dict):
        if state.get("origin") and not state.get("destination"):
            return "I can suggest destinations from your origin once I fetch trend fares. Please try again."
        if state.get("destination") and not state.get("origin"):
            return "I can suggest the best departure cities once I fetch trend fares. Please try again."
        return "Tell me at least one city, and I will suggest best routes using live Redis fare data only."

    if mcp_result.get("error"):
        return "I could not fetch redis fare data right now. Please try again in a moment."

    origin = mcp_result.get("origin") or state.get("origin")
    destination = mcp_result.get("destination") or state.get("destination")
    ranked_routes = mcp_result.get("ranked_routes") if isinstance(mcp_result.get("ranked_routes"), list) else []
    options = mcp_result.get("options") if isinstance(mcp_result.get("options"), list) else []

    ranked_valid = [
        r for r in ranked_routes
        if isinstance(r, dict)
        and isinstance((r.get("best_option") or {}).get("price"), (int, float))
        and isinstance(r.get("origin"), str)
        and isinstance(r.get("destination"), str)
    ]

    if ranked_valid:
        top_three = sorted(ranked_valid, key=lambda x: (x.get("best_option") or {}).get("price"))[:3]
        lines = []
        for idx, item in enumerate(top_three, start=1):
            best = item.get("best_option") or {}
            lines.append(f"{idx}) {item.get('origin')} to {item.get('destination')} - {format_fare(best.get('price'))}")

        joined = " | ".join(lines)
        if origin and not state.get("destination"):
            return (
                f"Here are top fare-backed destinations from {origin}: {joined}. "
                "Tell me which one you want, and I will show date-wise options."
            )

        return (
            f"Here are the best fare-backed routes I found: {joined}. "
            "Pick one and I will continue with exact dates."
        )

    priced = [x for x in options if isinstance(x, dict) and isinstance(x.get("price"), (int, float))]
    priced = sorted(priced, key=lambda x: x["price"])[:4]

    if origin and destination and priced:
        sample = ", ".join(f"{item.get('date')}: {format_fare(item.get('price'))}" for item in priced if item.get("date"))
        if sample:
            return (
                f"Based on Redis fare data, a strong option is {origin} to {destination}. "
                f"Lowest fares currently include {sample}. "
                "Do you want me to lock this route or check another date?"
            )

    best = mcp_result.get("fare")
    date = mcp_result.get("date")
    if origin and destination and isinstance(best, (int, float)):
        if date:
            return (
                f"Based on Redis fare data, best fare I found is {format_fare(best)} for {origin} to {destination} on {date}. "
                "Would you like to continue with this route?"
            )
        return (
            f"Based on Redis fare data, best fare I found is {format_fare(best)} for {origin} to {destination}. "
            "Would you like me to check a specific date?"
        )

    message = mcp_result.get("message")
    if isinstance(message, str) and message:
        return f"I checked Redis trend fares and found: {message}."

    return "I could not find priced trend routes in Redis for this request yet. Please try another city or date."


def build_auto_comparison_response(comparisons: list[dict], recommended: dict | None, query: str) -> str:
    if not comparisons:
        return "I compared available destinations from your query context, but I could not find enough priced routes to rank yet."

    top_lines = []
    for idx, row in enumerate(comparisons[:3], start=1):
        fare = row.get("fare")
        route = f"{row.get('origin')} to {row.get('destination')}"
        top_lines.append(f"{idx}) {route} at {format_fare(fare)}")

    summary = " | ".join(top_lines)

    if recommended:
        reason_bits = []
        if recommended.get("theme_score", 0) > 0:
            reason_bits.append("theme match")
        if isinstance(recommended.get("fare"), (int, float)):
            reason_bits.append("best available fare")
        reason = ", ".join(reason_bits) if reason_bits else "overall fit"

        return (
            f"I compared destinations automatically based on your request and current fare data. "
            f"Top options: {summary}. "
            f"Best pick right now is {recommended.get('origin')} to {recommended.get('destination')} ({reason}). "
            "I have updated the ticket options in the interface accordingly."
        )

    return (
        f"I compared destinations automatically based on your request and current fare data. "
        f"Top options: {summary}. "
        "I have updated the ticket options in the interface accordingly."
    )



def build_clarification_response(theme_cities: list[str], theme_confidence: float, state: dict) -> str:
    if theme_cities:
        if len(theme_cities) == 1 and theme_confidence >= 0.85:
            return (
                f"Are you thinking of {theme_cities[0]}? Once you confirm, I will pull the best fares."
            )
        joined = " or ".join(theme_cities)
        return (
            f"Do you mean {joined}? Confirm one city and I will find the best flight options."
        )

    if state.get("origin") and not state.get("destination"):
        return "Where would you like to go?"

    if state.get("destination") and not state.get("origin"):
        return "Which city would you like to fly from?"

    return "I can help with that. Which route are you planning, for example Delhi to Mumbai?"



def build_concise_response(mcp_result: dict | None, state: dict) -> str | None:
    if not isinstance(mcp_result, dict):
        return None

    origin = mcp_result.get("origin") or state.get("origin")
    destination = mcp_result.get("destination") or state.get("destination")
    options = mcp_result.get("options") if isinstance(mcp_result.get("options"), list) else []
    daily_summary = mcp_result.get("daily_summary") if isinstance(mcp_result.get("daily_summary"), list) else []
    requested_date = state.get("date")

    if not origin or not destination:
        return None

    if requested_date:
        dated_options = [
            opt for opt in options
            if isinstance(opt, dict) and opt.get("date") == requested_date and isinstance(opt.get("price"), (int, float))
        ]
        dated_options = sorted(dated_options, key=lambda x: x["price"])[:4]

        if dated_options:
            best = dated_options[0]["price"]
            return (
                f"Great pick. I found {len(dated_options)} options from {origin} to {destination} for {requested_date}. "
                f"Lowest fare starts at {format_fare(best)}. "
                "Want me to continue with the cheapest one or compare nearby dates?"
            )

        return (
            f"I couldn't find fares from {origin} to {destination} for {requested_date}. "
            "I can quickly check nearby dates instead."
        )

    priced_options = [
        opt for opt in options
        if isinstance(opt, dict) and isinstance(opt.get("price"), (int, float))
    ]
    priced_options = sorted(priced_options, key=lambda x: x["price"])[:12]

    if priced_options:
        best = priced_options[0]["price"]
        return (
            f"Great route. I found {len(priced_options)} options from {origin} to {destination} over the next few days. "
            f"Lowest fare starts at {format_fare(best)}. "
            "Tell me your preferred date and I will narrow it down."
        )

    if daily_summary:
        available_days = [d for d in daily_summary if isinstance(d, dict) and isinstance(d.get("cheapest"), (int, float))]
        if available_days:
            best = min(available_days, key=lambda x: x["cheapest"])["cheapest"]
            return (
                f"I found fares from {origin} to {destination} over the next few days, "
                f"starting at {format_fare(best)}. "
                "Share your preferred date and I will shortlist the best options."
            )

    return None




def build_flight_results(mcp_result: dict | None, state: dict) -> dict | None:
    if not isinstance(mcp_result, dict):
        return None

    raw = mcp_result.get("raw") if isinstance(mcp_result.get("raw"), dict) else {}
    route = raw.get("route")

    origin = mcp_result.get("origin") or state.get("origin")
    destination = mcp_result.get("destination") or state.get("destination")

    if route and (not origin or not destination):
        route_origin, _, route_destination = route.partition("-")
        origin = origin or route_origin or None
        destination = destination or route_destination or None

    daily_summary = mcp_result.get("daily_summary")
    options = mcp_result.get("options")
    ranked_routes = mcp_result.get("ranked_routes") if isinstance(mcp_result.get("ranked_routes"), list) else []

    if not isinstance(daily_summary, list):
        daily_summary = []

    if not isinstance(options, list):
        options = []

    options_by_date = {}
    for option in options:
        if not isinstance(option, dict):
            continue
        date_value = option.get("date")
        if not isinstance(date_value, str):
            continue
        options_by_date.setdefault(date_value, []).append(option)

    for date_value in options_by_date:
        options_by_date[date_value] = sorted(
            options_by_date[date_value],
            key=lambda x: x.get("price") if isinstance(x.get("price"), (int, float)) else float("inf")
        )

    if not route and origin and destination:
        route = f"{origin}-{destination}"

    if not route and not daily_summary and not options and not ranked_routes:
        return None

    return {
        "route": route,
        "origin": origin,
        "destination": destination,
        "requested_date": state.get("date"),
        "daily_summary": daily_summary,
        "options": options,
        "options_by_date": options_by_date,
        "ranked_routes": ranked_routes,
    }



def build_generic_fallback_response(mcp_result: dict | None, state: dict) -> str:
    origin = (mcp_result or {}).get("origin") if isinstance(mcp_result, dict) else None
    destination = (mcp_result or {}).get("destination") if isinstance(mcp_result, dict) else None
    origin = origin or state.get("origin")
    destination = destination or state.get("destination")

    if origin and destination:
        return (
            f"I found flight options from {origin} to {destination}. "
            "Tell me your preferred date and I will find the best fare."
        )
    next_question = build_next_question(state)
    if next_question:
        return next_question
    return "I can help with flights. Tell me your route and preferred date, and I will start searching."
