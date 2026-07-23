import json
import os
import redis
from datetime import datetime, timedelta
from pathlib import Path
from threading import Lock

# ================================
# ENV
# ================================
from dotenv import load_dotenv

# ✅ Find project root dynamically
BASE_DIR = Path(__file__).resolve()

for parent in BASE_DIR.parents:
    env_path = parent / ".env"
    if env_path.exists():
        load_dotenv(env_path)
        break


REDIS_HOST = os.getenv("REDIS_HOST")
REDIS_PORT = int(os.getenv("REDIS_PORT", "10000"))
REDIS_PASSWORD = os.getenv("REDIS_PASSWORD")
REDIS_DB = int(os.getenv("REDIS_DB", 0))
REDIS_SSL = os.getenv("REDIS_SSL", "true").lower() == "true"
REDIS_CONNECT_TIMEOUT = float(os.getenv("REDIS_CONNECT_TIMEOUT", "0.5"))

ENVIRONMENT = os.getenv("REDIS_FARE_NAMESPACE", "lfc_qa")

# ================================
# REDIS CONNECTION
# ================================
redis_client = None
redis_lock = Lock()


def get_redis_client():
    global redis_client

    if redis_client is not None:
        try:
            redis_client.ping()
            return redis_client
        except Exception:
            redis_client = None

    if not REDIS_HOST:
        return None

    with redis_lock:
        if redis_client is not None:
            return redis_client

        try:
            candidate = redis.Redis(
                host=REDIS_HOST,
                port=REDIS_PORT,
                db=REDIS_DB,
                password=REDIS_PASSWORD,
                ssl=REDIS_SSL,
                decode_responses=True,
                socket_connect_timeout=REDIS_CONNECT_TIMEOUT,
                socket_timeout=REDIS_CONNECT_TIMEOUT
            )
            candidate.ping()
            redis_client = candidate
        except Exception:
            redis_client = None

        return redis_client



# ================================
# KEY BUILDER
# ================================


def build_key(origin: str, destination: str, date: str, currency: str) -> str:
    return (
        f"{ENVIRONMENT}:OND:"
        f"{origin.upper()}:"
        f"{destination.upper()}:"
        f"{date[:7]}:"
        f"{currency.upper()}"
    )


# ================================
# SINGLE DATE
# ================================


def get_least_flight_for_date(
    origin: str,
    destination: str,
    date: str,
    currency: str
):
    client = get_redis_client()
    if client is None:
        return {"error": "Redis not connected", "route": f"{origin}-{destination}", "date": date}

    try:
        key = build_key(origin, destination, date, currency)
        fare_data = client.hget(key, date)

        if not fare_data:
            return {
                "error": "No fare found",
                "route": f"{origin}-{destination}",
                "date": date
            }

        return {
            "route": f"{origin}-{destination}",
            "date": date,
            "fare": json.loads(fare_data)
        }

    except Exception as e:
        return {"error": str(e)}



# ================================
# NEXT 7 DAYS
# ================================


def get_least_flights_for_next_7_days(
    origin: str,
    destination: str,
    currency: str
):
    return get_least_flights_for_next_n_days(
        origin=origin,
        destination=destination,
        currency=currency,
        days=7,
    )


def get_least_flights_for_next_n_days(
    origin: str,
    destination: str,
    currency: str,
    days: int = 7,
):
    client = get_redis_client()

    if client is None:
        return {"error": "Redis not connected", "route": f"{origin}-{destination}", "currency": currency}

    try:
        result = {}
        today = datetime.now().date()

        monthly_cache = {}

        safe_days = max(1, min(int(days or 7), 30))

        for i in range(1, safe_days + 1):

            current_date = today + timedelta(days=i)
            date_str = current_date.strftime("%Y-%m-%d")
            month = current_date.strftime("%Y-%m")

            if month not in monthly_cache:

                key = f"{ENVIRONMENT}:OND:{origin.upper()}:{destination.upper()}:{month}:{currency.upper()}"

                raw_data = client.hgetall(key)

                # Normalize once per month for O(1) lookups per date.
                monthly_cache[month] = {
                    str(k)[:10]: v
                    for k, v in raw_data.items()
                    if isinstance(k, str) and len(k) >= 10
                }

            all_dates = monthly_cache[month]

            matched_value = all_dates.get(date_str)

            result[date_str] = (
                {"fare": json.loads(matched_value)}
                if matched_value
                else None
            )


        return {
            "route": f"{origin}-{destination}",
            "currency": currency,
            "next_7_days": result
        }

    except Exception as e:
        return {"error": str(e)}


def get_available_destinations_for_origin(origin: str, limit: int = 100):
    client = get_redis_client()
    if client is None:
        return []

    try:
        safe_limit = max(1, min(int(limit or 100), 500))
        pattern = f"{ENVIRONMENT}:OND:{origin.upper()}:*:*:*"
        destinations = set()

        for key in client.scan_iter(match=pattern, count=1000):
            parts = str(key).split(":")
            if len(parts) >= 6:
                dest = parts[3].upper()
                if len(dest) == 3 and dest.isalpha():
                    destinations.add(dest)
            if len(destinations) >= safe_limit:
                break

        return sorted(destinations)[:safe_limit]
    except Exception:
        return []


def get_available_origins_for_destination(destination: str, limit: int = 100):
    client = get_redis_client()
    if client is None:
        return []

    try:
        safe_limit = max(1, min(int(limit or 100), 500))
        pattern = f"{ENVIRONMENT}:OND:*:{destination.upper()}:*:*"
        origins = set()

        for key in client.scan_iter(match=pattern, count=1000):
            parts = str(key).split(":")
            if len(parts) >= 6:
                org = parts[2].upper()
                if len(org) == 3 and org.isalpha():
                    origins.add(org)
            if len(origins) >= safe_limit:
                break

        return sorted(origins)[:safe_limit]
    except Exception:
        return []