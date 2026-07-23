import os
import time
import requests
from threading import Lock
from datetime import datetime, timedelta, timezone

from dotenv import load_dotenv
from pathlib import Path

# ✅ Find project root dynamically
BASE_DIR = Path(__file__).resolve()

for parent in BASE_DIR.parents:
    env_path = parent / ".env"
    if env_path.exists():
        load_dotenv(env_path)
        break



# ---------------- CONFIG ----------------

TOKEN_URL = os.getenv("ADOBE_TOKEN_URL")
REPORT_URL = os.getenv("ADOBE_REPORT_URL")

CLIENT_ID = os.getenv("CLIENT_ID")
CLIENT_SECRET = os.getenv("CLIENT_SECRET")
USER_KEY = os.getenv("USER_KEY")
X_API_KEY = os.getenv("X_API_KEY")

CACHE_TTL = 86400  
API_FETCH_LIMIT = 1000
REQUEST_TIMEOUT = max(0.2, float(os.getenv("TRENDS_HTTP_TIMEOUT", "1.0")))


# ---------------- SINGLETON SERVICE ----------------

class TrendsService:
    _instance = None
    _lock = Lock()

    def __new__(cls):
        if cls._instance is None:
            with cls._lock:
                if cls._instance is None:
                    cls._instance = super().__new__(cls)
                    cls._instance._initialize()
        return cls._instance

    def _initialize(self):
        self.token = None
        self.token_expiry = 0
        self._fetch_lock = Lock()

        # ✅ GLOBAL DATA CACHE
        self.global_data = None
        self.last_fetch_time = 0

        # ✅ O(1) lookup maps
        self.origin_map = {}
        self.destination_map = {}

    # ---------------- TOKEN ----------------

    def _get_token(self):
        self._validate_config(TOKEN_URL, CLIENT_ID, CLIENT_SECRET, USER_KEY)

        now = time.time()

        if self.token and now < self.token_expiry:
            return self.token

        response = requests.post(
            TOKEN_URL,
            timeout=REQUEST_TIMEOUT,
            headers={
                "content-type": "application/x-www-form-urlencoded",
                "user_key": USER_KEY
            },
            data={
                "grant_type": "client_credentials",
                "client_id": CLIENT_ID,
                "client_secret": CLIENT_SECRET,
                "scope": "openid,AdobeID,additional_info.projectedProductContext"
            }
        )

        if response.status_code != 200:
            raise Exception(f"Token API failed: {response.text}")

        data = response.json()

        token = data.get("access_token")
        if not token:
            raise Exception("Token missing")

        self.token = token
        self.token_expiry = now + data.get("expires_in", 3600) - 60

        return self.token

    # ---------------- DATE RANGE ----------------

    def _get_date_range(self):
        now = datetime.now(timezone.utc)

        first_day_current = now.replace(day=1)
        last_month = first_day_current - timedelta(days=1)
        first_day_last = last_month.replace(day=1)

        start = first_day_last.strftime("%Y-%m-%dT00:00:00.000")
        end = now.strftime("%Y-%m-%dT%H:%M:%S.000")

        return f"{start}/{end}"

    # ---------------- FETCH + CACHE ----------------

    def _fetch_and_build(self):

        now = time.time()

        # ✅ ONLY PLACE WHERE CACHE USED
        if self.global_data and (now - self.last_fetch_time < CACHE_TTL):
            return

        with self._fetch_lock:
            now = time.time()
            if self.global_data and (now - self.last_fetch_time < CACHE_TTL):
                return

            self._validate_config(REPORT_URL, X_API_KEY)

            token = self._get_token()

            payload = {
                "rsid": "indigoaviationprodenvnew",
                "globalFilters": [
                    {
                        "type": "dateRange",
                        "dateRange": self._get_date_range()
                    }
                ],
                "metricContainer": {
                    "metrics": [
                        {
                            "columnId": "0",
                            "id": "metrics/event11",
                            "sort": "desc",
                            "filters": ["0"]
                        }
                    ],
                    "metricFilters": [
                        {
                            "id": "0",
                            "type": "segment",
                            "segmentId": "All_Visits"
                        }
                    ]
                },
                "dimension": "variables/evar130",
                "settings": {
                    "limit": API_FETCH_LIMIT
                }
            }

            response = requests.post(
                REPORT_URL,
                timeout=REQUEST_TIMEOUT,
                headers={
                    "Authorization": f"Bearer {token}",
                    "content-type": "application/json",
                    "accept": "application/json",
                    "user_key": USER_KEY,
                    "x-api-key": X_API_KEY
                },
                json=payload
            )

            if response.status_code != 200:
                raise Exception(f"Report API failed: {response.text}")

            data = response.json()
            rows = data.get("rows", [])

            self.global_data = rows
            self.last_fetch_time = now

            self._build_indexes(rows)

    @staticmethod
    def _validate_config(*values):
        if any(not value for value in values):
            raise Exception("Trends service configuration is incomplete")

    # ---------------- BUILD INDEX ----------------

    def _build_indexes(self, rows):
        self.origin_map = {}
        self.destination_map = {}

        for r in rows:
            try:
                value = r.get("value")
                data = r.get("data")

                if not value or not data:
                    continue

                parts = value.split("-")
                if len(parts) != 2:
                    continue

                origin, destination = parts
                score = data[0]
            except Exception:
                continue

            entry = {
                "origin": origin,
                "destination": destination,
                "score": score
            }

            self.origin_map.setdefault(origin, []).append(entry)
            self.destination_map.setdefault(destination, []).append(entry)

        for routes in self.origin_map.values():
            routes.sort(key=lambda route: route["score"], reverse=True)

        for routes in self.destination_map.values():
            routes.sort(key=lambda route: route["score"], reverse=True)


    # ---------------- METHODS ----------------


    def get_destinations(self, origin, limit):
        if not origin:
            return []

        self._fetch_and_build()

        results = self.origin_map.get(origin.upper(), [])
        return [
            {"destination": r["destination"], "score": r["score"]}
            for r in results[:limit]
        ]


    def get_origins(self, destination, limit):
        if not destination:
            return []

        self._fetch_and_build()

        results = self.destination_map.get(destination.upper(), [])
        return [
            {"origin": r["origin"], "score": r["score"]}
            for r in results[:limit]
        ]
