import re
from dataclasses import dataclass
from typing import Optional

@dataclass(frozen=True)
class ThemeRule:
    keywords: tuple[str, ...]
    display_cities: tuple[str, ...]
    destination_codes: tuple[str, ...]
    confidence: float
    trip_label: str  # display label used in discovery responses

THEME_CONFIDENCE_THRESHOLD = 0.85

THEME_RULES: tuple[ThemeRule, ...] = (
    ThemeRule(
        keywords=("dosa", "dosai", "idli", "south indian breakfast"),
        display_cities=("Chennai", "Bengaluru"),
        destination_codes=("MAA", "BLR"),
        confidence=0.62,
        trip_label="South Indian food tour",
    ),
    ThemeRule(
        keywords=("vada pav", "pav bhaji", "pavbhaji"),
        display_cities=("Mumbai",),
        destination_codes=("BOM",),
        confidence=0.94,
        trip_label="Mumbai street food trip",
    ),
    ThemeRule(
        keywords=("biryani",),
        display_cities=("Hyderabad", "Lucknow"),
        destination_codes=("HYD", "LKO"),
        confidence=0.70,
        trip_label="biryani food tour",
    ),
    ThemeRule(
        keywords=("beach", "beaches", "sea side", "seaside", "coastal", "sea view"),
        display_cities=("Goa", "Chennai"),
        destination_codes=("GOI", "MAA"),
        confidence=0.72,
        trip_label="beach getaway",
    ),
    ThemeRule(
        # Nightlife: Goa is THE party capital, not just Mumbai
        keywords=("nightlife", "clubs", "party", "clubbing", "rave"),
        display_cities=("Goa", "Mumbai", "Bangkok"),
        destination_codes=("GOI", "BOM", "BKK"),
        confidence=0.68,
        trip_label="party and nightlife trip",
    ),
    ThemeRule(
        keywords=("shopping", "luxury shopping", "mall", "retail", "outlet", "luxury"),
        display_cities=("Dubai", "Mumbai"),
        destination_codes=("DXB", "BOM"),
        confidence=0.60,
        trip_label="shopping and luxury trip",
    ),
    ThemeRule(
        keywords=("temple", "spiritual", "pilgrimage", "sacred", "holy", "dham", "mandir", "darshan", "shrine", "religious"),
        display_cities=("Chennai", "Lucknow", "Kolkata"),
        destination_codes=("MAA", "LKO", "CCU"),
        confidence=0.75,
        trip_label="spiritual pilgrimage",
    ),
    ThemeRule(
        keywords=("tech hub", "startup", "it city"),
        display_cities=("Bengaluru",),
        destination_codes=("BLR",),
        confidence=0.90,
        trip_label="tech city visit",
    ),
    ThemeRule(
        keywords=("honeymoon", "romantic", "couple trip", "anniversary"),
        display_cities=("Goa", "Dubai", "Bangkok"),
        destination_codes=("GOI", "DXB", "BKK"),
        confidence=0.65,
        trip_label="romantic getaway",
    ),
    ThemeRule(
        # Ghat/river: Lucknow (Gomti) and Kolkata (Ganges ghats)
        keywords=("river", "riverside", "rafting", "ghat", "ghats"),
        display_cities=("Lucknow", "Kolkata"),
        destination_codes=("LKO", "CCU"),
        confidence=0.62,
        trip_label="riverside and ghat visit",
    ),
    ThemeRule(
        # Snow removed: no DESTINATION_TRAITS has a snow trait
        keywords=("hills", "mountain", "mountains", "trekking", "trek", "hiking"),
        display_cities=("Ranchi", "Bengaluru"),
        destination_codes=("IXR", "BLR"),
        confidence=0.60,
        trip_label="hills and trekking adventure",
    ),
    ThemeRule(
        keywords=("heritage", "history", "historical", "culture", "mughal", "monument", "fort"),
        display_cities=("Lucknow", "Ahmedabad", "Kolkata"),
        destination_codes=("LKO", "AMD", "CCU"),
        confidence=0.62,
        trip_label="heritage and culture tour",
    ),
    ThemeRule(
        keywords=("food", "foodie", "cuisine", "street food", "culinary"),
        display_cities=("Hyderabad", "Lucknow", "Mumbai"),
        destination_codes=("HYD", "LKO", "BOM"),
        confidence=0.55,
        trip_label="food exploration trip",
    ),
    ThemeRule(
        # Covers orphan nature/wildlife keywords that have DESTINATION_TRAITS traits
        keywords=("nature", "wildlife", "waterfall", "forest", "jungle"),
        display_cities=("Ranchi", "Goa"),
        destination_codes=("IXR", "GOI"),
        confidence=0.55,
        trip_label="nature and wildlife retreat",
    ),
    ThemeRule(
        keywords=("adventure", "camping", "cliff"),
        display_cities=("Ranchi", "Bengaluru"),
        destination_codes=("IXR", "BLR"),
        confidence=0.55,
        trip_label="adventure trip",
    ),
)

def find_theme_rule(query: str) -> Optional[ThemeRule]:
    text = (query or "").lower()
    matched_rule = None

    for rule in THEME_RULES:
        # Use word-boundary matching to prevent substring false positives
        # e.g. "rave" must not match inside "travel", "beach" must not match inside "beaches"
        if any(re.search(rf"\b{re.escape(keyword)}\b", text) for keyword in rule.keywords):
            if matched_rule is None or rule.confidence > matched_rule.confidence:
                matched_rule = rule

    return matched_rule


def should_clarify_theme(query: str) -> bool:
    rule = find_theme_rule(query)
    if not rule:
        return False
    return rule.confidence < THEME_CONFIDENCE_THRESHOLD or len(rule.destination_codes) != 1


def build_theme_clarification_state(query: str) -> dict | None:
    rule = find_theme_rule(query)
    if not rule:
        return None

    if not should_clarify_theme(query):
        return None

    return {
        "kind": "destination",
        "options": list(rule.destination_codes),
        "labels": list(rule.display_cities),
        "source": "theme_rule",
    }