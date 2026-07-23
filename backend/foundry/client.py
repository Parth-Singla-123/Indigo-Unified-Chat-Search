import json
import os
import time
from datetime import datetime
from pathlib import Path

try:
    from dotenv import load_dotenv
except Exception:
    def load_dotenv(*args, **kwargs):
        return False

try:
    from openai import AsyncOpenAI
    _OPENAI_IMPORT_ERROR = None
except Exception as exc:
    AsyncOpenAI = None
    _OPENAI_IMPORT_ERROR = exc

from backend.foundry.prompts import (
    BOOKING_CHAT_SYSTEM_PROMPT,
    BOOKING_EXTRACTION_SYSTEM_PROMPT,
    DESTINATION_RANKING_SYSTEM_PROMPT,
    INTENT_CLASSIFIER_SYSTEM_PROMPT,
    QUERY_UNDERSTANDING_SYSTEM_PROMPT,
    TRAVEL_DISCOVERY_SYSTEM_PROMPT,
)


load_dotenv(Path(__file__).resolve().parents[1] / ".env")

AZURE_OPENAI_ENDPOINT = os.getenv("AZURE_OPENAI_ENDPOINT")
AZURE_OPENAI_API_KEY = os.getenv("AZURE_OPENAI_API_KEY")
AZURE_OPENAI_DEPLOYMENT = os.getenv("AZURE_OPENAI_DEPLOYMENT")
BOOKING_ENABLE_LLM_MODE = os.getenv("BOOKING_ENABLE_LLM", "auto").lower().strip()

_HAS_LLM_CREDS = bool(
    AZURE_OPENAI_ENDPOINT
    and AZURE_OPENAI_API_KEY
    and AZURE_OPENAI_DEPLOYMENT
)

_LLM_ENABLED_BY_MODE = (
    _HAS_LLM_CREDS if BOOKING_ENABLE_LLM_MODE == "auto"
    else BOOKING_ENABLE_LLM_MODE == "true"
)

LLM_AVAILABLE = bool(
    _LLM_ENABLED_BY_MODE and _HAS_LLM_CREDS and AsyncOpenAI is not None
)

client = AsyncOpenAI(
    api_key=AZURE_OPENAI_API_KEY,
    base_url=AZURE_OPENAI_ENDPOINT
) if LLM_AVAILABLE else None

_CACHE_TTL_SECONDS = float(os.getenv("FOUNDRY_CACHE_TTL", "45"))
_MAX_CACHE_SIZE = int(os.getenv("FOUNDRY_CACHE_MAX", "512"))
_LLM_TIMEOUT_SECONDS = max(1.0, float(os.getenv("FOUNDRY_TIMEOUT_SECONDS", "2.0")))
_llm_cache: dict[str, tuple[float, dict]] = {}


def _cache_get(key: str) -> dict | None:
    item = _llm_cache.get(key)
    if not item:
        return None
    ts, value = item
    if time.time() - ts > _CACHE_TTL_SECONDS:
        _llm_cache.pop(key, None)
        return None
    return value


def _cache_set(key: str, value: dict) -> None:
    if len(_llm_cache) >= _MAX_CACHE_SIZE:
        oldest = min(_llm_cache, key=lambda x: _llm_cache[x][0])
        _llm_cache.pop(oldest, None)
    _llm_cache[key] = (time.time(), value)


def _clean_json_text(raw_text: str) -> str:
    return (raw_text or "").replace("```json", "").replace("```", "").strip()


def _default_entities() -> dict:
    return {
        "origin": None,
        "destination": None,
        "date": None,
        "passengers": None,
        "cabin": None,
    }


def _state_signature(state: dict) -> dict:
    history = state.get("history") if isinstance(state.get("history"), list) else []
    recent = [
        {
            "role": item.get("role"),
            "content": str(item.get("content") or "")[:120],
        }
        for item in history[-4:]
        if isinstance(item, dict)
    ]
    return {
        "origin": state.get("origin"),
        "destination": state.get("destination"),
        "date": state.get("date"),
        "passengers": state.get("passengers"),
        "cabin": state.get("cabin"),
        "recent": recent,
    }


def _mcp_signature(mcp_data: dict | None) -> dict | str:
    if not isinstance(mcp_data, dict):
        return "none"
    ranked = mcp_data.get("ranked_routes") if isinstance(mcp_data.get("ranked_routes"), list) else []
    compact_ranked = []
    for row in ranked[:4]:
        if not isinstance(row, dict):
            continue
        best = row.get("best_option") if isinstance(row.get("best_option"), dict) else {}
        compact_ranked.append(
            {
                "origin": row.get("origin"),
                "destination": row.get("destination"),
                "price": best.get("price"),
                "date": best.get("date"),
            }
        )
    return {
        "origin": mcp_data.get("origin"),
        "destination": mcp_data.get("destination"),
        "date": mcp_data.get("date"),
        "fare": mcp_data.get("fare"),
        "ranked": compact_ranked,
    }


async def extract_booking_entities(
    message: str,
    current_state: dict
):

    if not LLM_AVAILABLE or client is None:
        return _default_entities()

    today = datetime.now().strftime("%Y-%m-%d")

    cache_key = f"extract::{today}::{message.strip().lower()}::{json.dumps(_state_signature(current_state), sort_keys=True)}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    prompt = f"""
{BOOKING_EXTRACTION_SYSTEM_PROMPT}

Today's date: {today}

Current booking state:
Origin: {current_state.get('origin')}
Destination: {current_state.get('destination')}
Date: {current_state.get('date')}
Passengers: {current_state.get('passengers')}
Cabin: {current_state.get('cabin')}

Airport examples:
Delhi=DEL, Mumbai=BOM, Bangalore=BLR, Goa=GOI, Hyderabad=HYD,
Dubai=DXB, Bangkok=BKK, Chennai=MAA, Lucknow=LKO

User message:
{message}
"""

    response = await client.responses.create(
        model=AZURE_OPENAI_DEPLOYMENT,
        input=prompt,
        timeout=_LLM_TIMEOUT_SECONDS,
    )

    result = _clean_json_text(response.output_text)

    try:

        parsed = json.loads(result)

        parsed_entities = {
            "origin": parsed.get("origin"),
            "destination": parsed.get("destination"),
            "date": parsed.get("date"),
            "passengers": parsed.get("passengers"),
            "cabin": parsed.get("cabin"),
        }
        _cache_set(cache_key, parsed_entities)
        return parsed_entities

    except Exception as e:

        print("Entity Extraction Error:", e)
        print("Raw LLM Output:", result)

        return _default_entities()


async def generate_chat_response(
    state: dict,
    user_message: str,
    scenario: str = "",
    mcp_data: dict | None = None
):

    if not LLM_AVAILABLE or client is None:
        return "I can only respond using Redis flight fare data right now. Share route and date, and I will fetch the best fares."

    history = state.get("history", [])

    history_text = "\n".join(
        [
            f"{item['role']}: {item['content']}"
            for item in history[-8:]
        ]
    )

    cache_key = f"chat::{scenario}::{user_message.strip().lower()}::{json.dumps(_state_signature(state), sort_keys=True)}::{json.dumps(_mcp_signature(mcp_data), sort_keys=True)}"
    cached = _cache_get(cache_key)
    if cached and isinstance(cached, dict) and cached.get("response"):
        return str(cached["response"])

    prompt = f"""
{BOOKING_CHAT_SYSTEM_PROMPT}

Scenario: {scenario or "GENERAL"}

Booking state:
Origin: {state.get('origin')}
Destination: {state.get('destination')}
Date: {state.get('date')}
Passengers: {state.get('passengers')}
Cabin: {state.get('cabin')}

MCP result:
{json.dumps(mcp_data, indent=2) if mcp_data else "None"}

Conversation history:
{history_text}

Latest user message:
{user_message}
"""

    response = await client.responses.create(
        model=AZURE_OPENAI_DEPLOYMENT,
        input=prompt,
        timeout=_LLM_TIMEOUT_SECONDS,
    )

    text = response.output_text.strip()
    _cache_set(cache_key, {"response": text})
    return text


async def generate_travel_recommendations(state: dict, user_message: str) -> str:
    if not LLM_AVAILABLE or client is None:
        return "I can suggest routes using Redis fare trends. Tell me your origin city, and I will find the best-valued destinations."
    history = state.get("history", [])
    history_text = "\n".join(
        [f"{item['role']}: {item['content']}" for item in history[-6:]]
    )

    cache_key = f"discover::{user_message.strip().lower()}::{state.get('origin')}::{state.get('destination')}"
    cached = _cache_get(cache_key)
    if cached and isinstance(cached, dict) and cached.get("response"):
        return str(cached["response"])

    prompt = f"""
{TRAVEL_DISCOVERY_SYSTEM_PROMPT}

Known user context:
Origin: {state.get('origin')}
Destination: {state.get('destination')}
Date: {state.get('date')}

Recent history:
{history_text}

User message:
{user_message}
"""

    response = await client.responses.create(
        model=AZURE_OPENAI_DEPLOYMENT,
        input=prompt,
        timeout=_LLM_TIMEOUT_SECONDS,
    )
    text = response.output_text.strip()
    _cache_set(cache_key, {"response": text})
    return text


async def classify_user_intent(query: str, state: dict) -> dict:
    if not LLM_AVAILABLE or client is None:
        return {"intent": "unclear", "confidence": 0.0, "reason": "llm_unavailable"}

    state_hint = {
        "origin": state.get("origin"),
        "destination": state.get("destination"),
        "date": state.get("date"),
    }

    cache_key = f"intent::{query.strip().lower()}::{json.dumps(state_hint, sort_keys=True)}"
    cached = _cache_get(cache_key)
    if cached and isinstance(cached, dict) and cached.get("intent"):
        return cached

    prompt = f"""
{INTENT_CLASSIFIER_SYSTEM_PROMPT}

Current state:
{json.dumps(state_hint)}

User query:
{query}
"""

    response = await client.responses.create(
        model=AZURE_OPENAI_DEPLOYMENT,
        input=prompt,
        timeout=_LLM_TIMEOUT_SECONDS,
    )

    raw = _clean_json_text(response.output_text)
    try:
        parsed = json.loads(raw)
        intent = str(parsed.get("intent") or "unclear").strip().lower()
        confidence = parsed.get("confidence")
        if not isinstance(confidence, (int, float)):
            confidence = 0.0
        result = {
            "intent": intent,
            "confidence": max(0.0, min(1.0, float(confidence))),
            "reason": str(parsed.get("reason") or ""),
        }
        _cache_set(cache_key, result)
        return result
    except Exception:
        return {"intent": "unclear", "confidence": 0.0, "reason": "parse_error"}


async def understand_user_query(query: str, state: dict) -> dict:
    if not LLM_AVAILABLE or client is None:
        return {
            "intent": "unclear",
            "confidence": 0.0,
            "entities": {"origin": None, "destination": None, "date": None, "passengers": None, "cabin": None},
            "needs_suggestions": False,
            "needs_comparison": False,
            "traits": [],
            "user_goal": "",
        }

    state_hint = {
        "origin": state.get("origin"),
        "destination": state.get("destination"),
        "date": state.get("date"),
        "passengers": state.get("passengers"),
        "cabin": state.get("cabin"),
    }

    cache_key = f"understand::{query.strip().lower()}::{json.dumps(state_hint, sort_keys=True)}"
    cached = _cache_get(cache_key)
    if cached and isinstance(cached, dict) and cached.get("intent"):
        return cached

    prompt = f"""
{QUERY_UNDERSTANDING_SYSTEM_PROMPT}

Current state:
{json.dumps(state_hint)}

User query:
{query}
"""

    response = await client.responses.create(
        model=AZURE_OPENAI_DEPLOYMENT,
        input=prompt,
        timeout=_LLM_TIMEOUT_SECONDS,
    )

    raw = _clean_json_text(response.output_text)
    try:
        parsed = json.loads(raw)
        entities = parsed.get("entities") if isinstance(parsed.get("entities"), dict) else {}
        result = {
            "intent": str(parsed.get("intent") or "unclear").strip().lower(),
            "confidence": float(parsed.get("confidence") or 0.0),
            "entities": {
                "origin": entities.get("origin"),
                "destination": entities.get("destination"),
                "date": entities.get("date"),
                "passengers": entities.get("passengers"),
                "cabin": entities.get("cabin"),
            },
            "needs_suggestions": bool(parsed.get("needs_suggestions")),
            "needs_comparison": bool(parsed.get("needs_comparison")),
            "traits": parsed.get("traits") if isinstance(parsed.get("traits"), list) else [],
            "user_goal": str(parsed.get("user_goal") or ""),
        }
        _cache_set(cache_key, result)
        return result
    except Exception:
        return {
            "intent": "unclear",
            "confidence": 0.0,
            "entities": {"origin": None, "destination": None, "date": None, "passengers": None, "cabin": None},
            "needs_suggestions": False,
            "needs_comparison": False,
            "traits": [],
            "user_goal": "",
        }


async def rank_destinations_for_query(query: str, state: dict, candidates: list[dict]) -> dict:
    if not LLM_AVAILABLE or client is None:
        return {"ranked": candidates, "best": candidates[0] if candidates else None}

    compact_candidates = []
    for c in candidates[:10]:
        if not isinstance(c, dict):
            continue
        compact_candidates.append(
            {
                "origin": c.get("origin"),
                "destination": c.get("destination"),
                "fare": c.get("fare"),
                "date": c.get("date"),
                "traits": c.get("traits") if isinstance(c.get("traits"), list) else [],
            }
        )

    cache_key = f"rank::{query.strip().lower()}::{json.dumps(compact_candidates, sort_keys=True)}"
    cached = _cache_get(cache_key)
    if cached and isinstance(cached, dict):
        return cached

    prompt = f"""
{DESTINATION_RANKING_SYSTEM_PROMPT}

User query:
{query}

Current state:
{json.dumps({"origin": state.get("origin"), "destination": state.get("destination"), "date": state.get("date")})}

Candidates:
{json.dumps(compact_candidates)}
"""

    response = await client.responses.create(
        model=AZURE_OPENAI_DEPLOYMENT,
        input=prompt,
        timeout=_LLM_TIMEOUT_SECONDS,
    )

    raw = _clean_json_text(response.output_text)
    try:
        parsed = json.loads(raw)
        ranked = parsed.get("ranked") if isinstance(parsed.get("ranked"), list) else []
        best = parsed.get("best") if isinstance(parsed.get("best"), dict) else None
        result = {"ranked": ranked, "best": best}
        _cache_set(cache_key, result)
        return result
    except Exception:
        return {"ranked": compact_candidates, "best": compact_candidates[0] if compact_candidates else None}