import os

sessions = {}

HISTORY_MAX_TURNS = 40  # cap per session to prevent unbounded memory growth
_DEFAULT_ORIGIN = os.getenv("DEFAULT_TRAVEL_ORIGIN", "DEL").upper()


def get_session(session_id: str):

    if session_id not in sessions:

        sessions[session_id] = {
            "origin": _DEFAULT_ORIGIN,
            "destination": None,
            "date": None,
            "passengers": None,
            "cabin": None,
            "last_flight_results": None,
            "history": []
        }

    if not sessions[session_id].get("origin"):
        sessions[session_id]["origin"] = _DEFAULT_ORIGIN

    return sessions[session_id]


def save_session(
    session_id: str,
    data: dict
):

    if "history" not in data:
        data["history"] = []

    # Trim history to the most recent turns so memory stays bounded
    if len(data["history"]) > HISTORY_MAX_TURNS:
        data["history"] = data["history"][-HISTORY_MAX_TURNS:]

    sessions[session_id] = data