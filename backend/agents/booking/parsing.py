import re
from datetime import datetime, timedelta
from difflib import get_close_matches

from backend.agents.booking.constants import (
    CABIN_ALIASES,
    LOCAL_IATA_CODES,
    LOCAL_LOCATION_CODES,
    MONTH_NAME_TO_INDEX,
    STOPWORDS_LOCATION_TOKENS,
    WEEKDAY_TO_INDEX,
)
from backend.agents.booking.types import BookingEntities


def normalize_text(text: str | None) -> str:
    return (text or "").strip().lower()


def resolve_location_token(token: str | None) -> str | None:
    if not token:
        return None

    cleaned = normalize_text(token)

    if cleaned in STOPWORDS_LOCATION_TOKENS:
        return None

    if re.fullmatch(r"[a-z]{3}", cleaned):
        code = cleaned.upper()
        return code if code in LOCAL_IATA_CODES else None

    direct = LOCAL_LOCATION_CODES.get(cleaned)
    if direct:
        return direct

    for location_name in sorted(LOCAL_LOCATION_CODES.keys(), key=len, reverse=True):
        if re.search(rf"\b{re.escape(location_name)}\b", cleaned):
            return LOCAL_LOCATION_CODES.get(location_name)

    closest = get_close_matches(cleaned, list(LOCAL_LOCATION_CODES.keys()), n=1, cutoff=0.82)
    if closest:
        return LOCAL_LOCATION_CODES.get(closest[0])

    return None


def extract_local_date(text: str) -> str | None:
    text = normalize_text(text)
    today = datetime.now().date()

    iso_match = re.search(r"\b\d{4}-\d{2}-\d{2}\b", text)
    if iso_match:
        return iso_match.group(0)

    if re.search(r"\bday after tomorrow\b", text):
        return (today + timedelta(days=2)).isoformat()

    if re.search(r"\btomorrow\b", text):
        return (today + timedelta(days=1)).isoformat()

    if re.search(r"\btoday\b", text):
        return today.isoformat()

    if re.search(r"\bnext week\b", text):
        return (today + timedelta(days=7)).isoformat()

    if re.search(r"\b(weekend|long weekend)\b", text):
        target_idx = WEEKDAY_TO_INDEX["saturday"]
        delta = (target_idx - today.weekday()) % 7
        if delta == 0:
            delta = 7
        return (today + timedelta(days=delta)).isoformat()

    next_weekday_match = re.search(
        r"\bnext\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b",
        text,
    )
    if next_weekday_match:
        target_idx = WEEKDAY_TO_INDEX[next_weekday_match.group(1)]
        delta = (target_idx - today.weekday()) % 7
        if delta == 0:
            delta = 7
        return (today + timedelta(days=delta)).isoformat()

    short_weekday_match = re.search(
        r"\bnext\s+(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)\b",
        text,
    )
    if short_weekday_match:
        short_to_full = {
            "mon": "monday",
            "tue": "tuesday",
            "tues": "tuesday",
            "wed": "wednesday",
            "thu": "thursday",
            "thur": "thursday",
            "thurs": "thursday",
            "fri": "friday",
            "sat": "saturday",
            "sun": "sunday",
        }
        target = short_to_full[short_weekday_match.group(1)]
        target_idx = WEEKDAY_TO_INDEX[target]
        delta = (target_idx - today.weekday()) % 7
        if delta == 0:
            delta = 7
        return (today + timedelta(days=delta)).isoformat()

    this_or_on_weekday_match = re.search(
        r"\b(?:this|on)\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b",
        text,
    )
    if this_or_on_weekday_match:
        target_idx = WEEKDAY_TO_INDEX[this_or_on_weekday_match.group(1)]
        delta = (target_idx - today.weekday()) % 7
        return (today + timedelta(days=delta)).isoformat()

    day_month_match = re.search(
        r"\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)\b",
        text,
    )
    if day_month_match:
        day = int(day_month_match.group(1))
        month = MONTH_NAME_TO_INDEX[day_month_match.group(2)]
        year = today.year
        try:
            candidate = datetime(year, month, day).date()
        except ValueError:
            return None
        if candidate < today:
            candidate = datetime(year + 1, month, day).date()
        return candidate.isoformat()

    month_day_match = re.search(
        r"\b(jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)\s+(\d{1,2})(?:st|nd|rd|th)?\b",
        text,
    )
    if month_day_match:
        month = MONTH_NAME_TO_INDEX[month_day_match.group(1)]
        day = int(month_day_match.group(2))
        year = today.year
        try:
            candidate = datetime(year, month, day).date()
        except ValueError:
            return None
        if candidate < today:
            candidate = datetime(year + 1, month, day).date()
        return candidate.isoformat()

    return None


def extract_local_entities(query: str) -> BookingEntities:
    text = normalize_text(query)
    entities = BookingEntities()

    route_match = re.search(r"\bfrom\s+([a-z ]{3,30})\s+to\s+([a-z ]{3,30})\b", text)
    if route_match:
        entities.origin = resolve_location_token(route_match.group(1))
        entities.destination = resolve_location_token(route_match.group(2))

    if not entities.origin or not entities.destination:
        inverted_route = re.search(r"\bto\s+([a-z ]{3,30})\s+from\s+([a-z ]{3,30})\b", text)
        if inverted_route:
            entities.destination = entities.destination or resolve_location_token(inverted_route.group(1))
            entities.origin = entities.origin or resolve_location_token(inverted_route.group(2))

    if not entities.origin or not entities.destination:
        compact_route = re.search(r"\b([a-z]{3,20})\s+to\s+([a-z]{3,20})\b", text)
        if compact_route:
            entities.origin = entities.origin or resolve_location_token(compact_route.group(1))
            entities.destination = entities.destination or resolve_location_token(compact_route.group(2))

    if not entities.origin:
        for match in re.finditer(r"\bfrom\s+([a-z ]{3,30})\b", text):
            candidate = resolve_location_token(match.group(1))
            if candidate:
                entities.origin = candidate
                break

    if not entities.origin:
        match = re.search(r"\borigin(?:\s+would\s+be|\s+is|\s*=)?\s+([a-z]{3,20})\b", text)
        if match:
            entities.origin = resolve_location_token(match.group(1))

    if not entities.destination:
        for match in re.finditer(r"\bto\s+([a-z ]{3,30})\b", text):
            raw = match.group(1).lower()
            if raw in STOPWORDS_LOCATION_TOKENS:
                continue
            candidate = resolve_location_token(match.group(1))
            if candidate:
                entities.destination = candidate
                break

    if not entities.destination:
        going_match = re.search(r"\bgoing\s+to\s+([a-z ]{3,30})\b", text)
        if going_match:
            entities.destination = resolve_location_token(going_match.group(1))

    if not entities.destination:
        match = re.search(r"\bdestination(?:\s+would\s+be|\s+is|\s*=)?\s+([a-z]{3,20})\b", text)
        if match:
            entities.destination = resolve_location_token(match.group(1))

    if not entities.destination:
        match = re.search(r"\bmake\s+it\s+([a-z]{3,20})\b", text)
        if match:
            entities.destination = resolve_location_token(match.group(1))

    if not entities.destination:
        bare_location = resolve_location_token(text)
        if bare_location:
            entities.destination = bare_location

    passenger_match = re.search(r"\b(\d{1,2})\s*(passenger|passengers|adult|adults|traveler|travellers?)\b", text)
    if passenger_match:
        count = int(passenger_match.group(1))
        if count > 0:
            entities.passengers = count

    for raw, normalized in CABIN_ALIASES.items():
        if raw in text:
            entities.cabin = normalized
            break

    entities.date = extract_local_date(text)
    return entities



def resolve_clarification_reply(query: str, clarification: dict | None) -> BookingEntities:
    entities = BookingEntities()

    if not clarification:
        return entities

    if clarification.get("kind") != "destination":
        return entities

    text = normalize_text(query)
    labels = clarification.get("labels") or []
    options = clarification.get("options") or []

    for label, option in zip(labels, options):
        label_text = normalize_text(label)
        if label_text and label_text in text:
            entities.destination = option
            return entities

    direct = resolve_location_token(text)
    if direct and direct in options:
        entities.destination = direct
        return entities

    tokenized = [resolve_location_token(token) for token in re.findall(r"[a-z]{3,20}", text)]
    for token in tokenized:
        if token and token in options:
            entities.destination = token
            return entities

    return entities