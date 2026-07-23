import re
from difflib import SequenceMatcher

from backend.agents.booking.constants import (
    CONFIRMATION_PHRASES,
    GREETING_KEYWORDS,
    LOCAL_LOCATION_CODES,
    SMALL_TALK_RESPONSES,
    TRAVEL_DISCOVERY_HINTS,
)


def _normalize(query: str) -> str:
    return (query or "").strip().lower()


def _contains_fuzzy_word(text: str, phrase: str, threshold: float = 0.86) -> bool:
    if not text or not phrase:
        return False
    if phrase in text:
        return True

    words = re.findall(r"[a-z]+", text)
    phrase_words = phrase.split()

    if len(phrase_words) == 1:
        token = phrase_words[0]
        return any(SequenceMatcher(None, token, w).ratio() >= threshold for w in words)

    phrase_len = len(phrase_words)
    for i in range(0, max(len(words) - phrase_len + 1, 0)):
        window = " ".join(words[i:i + phrase_len])
        if SequenceMatcher(None, phrase, window).ratio() >= threshold:
            return True
    return False


def has_explicit_date_intent(query: str) -> bool:
    text = _normalize(query)
    date_patterns = [
        r"\b\d{4}-\d{2}-\d{2}\b",
        r"\btoday\b",
        r"\btomorrow\b",
        r"\bday after tomorrow\b",
        r"\bnext\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday|week)\b",
        r"\bnext\s+(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)\b",
        r"\b(on|this)\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b",
        r"\bon\s+\d{1,2}(st|nd|rd|th)?\b",
        r"\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)\b",
    ]
    return any(re.search(pattern, text, flags=re.IGNORECASE) for pattern in date_patterns)


def wants_flexible_dates(query: str) -> bool:
    text = _normalize(query)
    flexible_patterns = [
        r"\bwhole week\b",
        r"\bthis week\b",
        r"\bfor week\b",
        r"\bweek trip\b",
        r"\bover (the )?next few days\b",
        r"\bnext week\b",
        r"\bany date\b",
        r"\bflexible\b",
        r"\bcheapest (flights|fare)\b",
    ]
    return any(re.search(pattern, text, flags=re.IGNORECASE) for pattern in flexible_patterns)


def has_explicit_location_hint(query: str) -> bool:
    text = _normalize(query)
    if not text:
        return False

    city_or_airport = list(LOCAL_LOCATION_CODES.keys()) + ["del", "bom", "blr", "goi", "hyd", "dxb", "bkk", "maa"]

    if re.search(r"\b([a-z]{3,20})\s+to\s+([a-z]{3,20})\b", text):
        return True

    location_patterns = [
        r"\bfrom\s+([a-z]{3,20})\b",
        r"\bto\s+([a-z]{3,20})\b",
        r"\b(origin|destination)\b",
        r"\bmake\s+it\s+[a-z]{3,20}\b",
        r"\bgoing\s+to\s+[a-z]{3,20}\b",
    ]
    if any(re.search(pattern, text) for pattern in location_patterns):
        return True

    return any(_contains_fuzzy_word(text, token) for token in city_or_airport)


def is_generic_flight_request(query: str) -> bool:
    text = _normalize(query)
    generic_patterns = [
        r"\bcheapest flights?\b",
        r"\bsuggest flights?\b",
        r"\bfind flights?\b",
        r"\bshow me flights?\b",
        r"\bflight options?\b",
        r"\bi want to travel\b",
        r"\bi want to go\b",
    ]
    return any(re.search(pattern, text, flags=re.IGNORECASE) for pattern in generic_patterns)


def detect_fast_path_intent(query: str, state: dict) -> str:
    text = _normalize(query)
    if not text:
        return "unknown"

    if text in CONFIRMATION_PHRASES:
        return "confirmation"

    if any(text == g or text.startswith(f"{g} ") for g in GREETING_KEYWORDS):
        return "greeting"

    for key in SMALL_TALK_RESPONSES:
        if _contains_fuzzy_word(text, key):
            return "small_talk"

    if any(hint in text for hint in TRAVEL_DISCOVERY_HINTS):
        return "discovery"

    booking_words = ["flight", "fly", "travel", "trip", "book", "fare", "ticket"]
    if any(word in text for word in booking_words) or has_explicit_location_hint(text):
        return "booking"

    if state.get("origin") or state.get("destination"):
        return "booking"

    return "unknown"


def wants_discovery_suggestions(query: str) -> bool:
    text = _normalize(query)
    if not text:
        return False

    explicit_patterns = [
        r"\bbest\s+(cities|city|destinations?|places?)\b",
        r"\bwhere\s+(should|can)\s+i\s+(go|fly)\b",
        r"\brecommend\b",
        r"\bsuggest\b",
        r"\bweekend\s+trip\b",
        r"\bbudget\s+trip\b",
        r"\bi\s+want\s+to\s+visit\b",
        r"\bi\s+want\s+to\s+explore\b",
        r"\b(plan|planning)\s+(a\s+)?(trip|vacation|holiday)\b",
        r"\b(river|mountain|mountains|hills|nature|adventure|beach|food|foodie)\b",
        r"\b(shopping|mall|luxury)\b",
        r"\b(nightlife|party|clubbing)\b",
        r"\b(heritage|history|historical|culture|monument)\b",
        r"\b(trek|trekking|hiking)\b",
        r"\b(honeymoon|romantic|anniversary)\b",
        r"\bspiritual\b",
        r"\bpilgrimage\b",
        r"\bholy\s+place\b",
        r"\breligious\s+place\b",
    ]
    if any(re.search(p, text) for p in explicit_patterns):
        return True

    return any(hint in text for hint in TRAVEL_DISCOVERY_HINTS)


def infer_intent_rule_based(query: str, state: dict) -> tuple[str, float]:
    text = _normalize(query)
    if not text:
        return "unclear", 0.0

    if text in CONFIRMATION_PHRASES:
        return "confirmation", 0.97

    if any(text == g or text.startswith(f"{g} ") for g in GREETING_KEYWORDS):
        return "greeting", 0.95

    if wants_discovery_suggestions(text):
        return "discovery", 0.86

    compare_patterns = [
        r"\bwhich\s+one\b",
        r"\bwhich\s+is\s+best\b",
        r"\bbest\b",
        r"\bcompare\b",
        r"\bvs\b",
        r"\bbetter\b",
        r"\bside\s*by\s*side\b",
    ]
    if any(re.search(p, text) for p in compare_patterns):
        return "discovery", 0.88

    modify_patterns = [
        r"\bactually\b",
        r"\binstead\b",
        r"\bchange\b",
        r"\bmake\s+it\b",
        r"\bupdate\b",
        r"\bnot\s+that\b",
    ]
    if any(re.search(p, text) for p in modify_patterns):
        return "modify", 0.9

    if is_generic_flight_request(text) or has_explicit_location_hint(text) or should_extract_entities(text, state):
        return "booking", 0.82

    for key in SMALL_TALK_RESPONSES:
        if _contains_fuzzy_word(text, key):
            return "small_talk", 0.84

    if any(word in text for word in ["flight", "fare", "ticket", "travel", "trip", "airport"]):
        return "booking", 0.68

    if state.get("origin") or state.get("destination"):
        return "booking", 0.62

    return "unclear", 0.35


def wants_auto_comparison(query: str) -> bool:
    text = _normalize(query)
    if not text:
        return False

    patterns = [
        r"\bwhich\s+one\b",
        r"\bwhich\s+is\s+best\b",
        r"\bcompare\b",
        r"\bvs\b",
        r"\bbetter\b",
        r"\bbest\b",
        r"\bflight\s+facility\b",
        r"\bhas\s+flight\b",
        r"\bavailable\s+flights\b",
    ]
    return any(re.search(p, text) for p in patterns)


def should_extract_entities(query: str, state: dict) -> bool:
    text = _normalize(query)
    if not text:
        return False

    has_complete_state = all([
        state.get("origin"),
        state.get("destination"),
        state.get("date"),
    ])

    if not has_complete_state:
        return True

    if text in CONFIRMATION_PHRASES:
        return False

    entity_hints = [
        r"\bfrom\b",
        r"\bto\b",
        r"\borigin\b",
        r"\bdestination\b",
        r"\bmake\s+it\b",
        r"\bgoing\s+to\b",
        r"\btomorrow\b",
        r"\bnext\b",
        r"\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b",
        r"\b(delhi|mumbai|bangalore|bengaluru|goa|hyderabad|dubai|bangkok|chennai|kolkata|pune|ahmedabad|lucknow|gurgaon|gurugram|noida)\b",
        r"\b([A-Z]{3})\b",
        r"\b\d+\s+(passenger|passengers|adult|adults|traveler|travellers|travellers|traveler)\b",
        r"\b(economy|premium economy|business|first)\b",
        r"\b\d{4}-\d{2}-\d{2}\b",
    ]
    return any(re.search(pattern, query, flags=re.IGNORECASE) for pattern in entity_hints)
