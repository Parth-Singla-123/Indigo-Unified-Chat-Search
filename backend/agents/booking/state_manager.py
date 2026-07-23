from backend.agents.booking.intent import (
    has_explicit_date_intent,
    wants_flexible_dates,
)

def merge_booking_state(state: dict, entities: dict, query: str) -> dict:
    previous_destination = state.get("destination")
    previous_date = state.get("date")

    if entities.get("origin"):
        state["origin"] = entities["origin"]

    if entities.get("destination"):
        state["destination"] = entities["destination"]

    if isinstance(entities.get("passengers"), int) and entities.get("passengers") > 0:
        state["passengers"] = entities["passengers"]

    if entities.get("cabin"):
        state["cabin"] = entities["cabin"]

    destination_changed = bool(entities.get("destination")) and entities.get("destination") != previous_destination
    explicit_date = has_explicit_date_intent(query)
    flexible = wants_flexible_dates(query)

    if not explicit_date and (flexible or destination_changed):
        state["date"] = None
    elif entities.get("date"):
        state["date"] = entities["date"]
    elif previous_date:
        state["date"] = previous_date

    return state