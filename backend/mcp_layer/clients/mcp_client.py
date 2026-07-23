import asyncio
import json
import os
import sys
import time
from pathlib import Path
from typing import Any

try:
    from mcp.client.session import ClientSession
    from mcp.client.stdio import stdio_client, StdioServerParameters
    _MCP_IMPORT_ERROR = None
except Exception as exc:
    ClientSession = None
    stdio_client = None
    StdioServerParameters = None
    _MCP_IMPORT_ERROR = exc


class MCPClient:

    def __init__(self):
        self.session = None
        self.conn = None
        self._session_cm = None
        self._stdio_cm = None
        self._lock = asyncio.Lock()
        self._result_cache: dict[tuple[Any, Any, Any], tuple[float, dict[str, Any]]] = {}
        self._result_cache_ttl = float(os.getenv("MCP_RESULT_CACHE_TTL", "60"))
        self._result_cache_max_size = int(os.getenv("MCP_RESULT_CACHE_MAX_SIZE", "2000"))
        self._tool_timeout_seconds = max(0.3, float(os.getenv("MCP_TOOL_TIMEOUT_SECONDS", "1.0")))

    @property
    def _server_path(self) -> Path:
        return Path(__file__).resolve().parents[1] / "servers" / "smart_server.py"

    @property
    def _project_root(self) -> Path:
        return Path(__file__).resolve().parents[2]

    async def connect(self):
        if _MCP_IMPORT_ERROR is not None or ClientSession is None or stdio_client is None or StdioServerParameters is None:
            raise RuntimeError(f"MCP client dependencies unavailable: {_MCP_IMPORT_ERROR}")

        if self.session is not None:
            return

        async with self._lock:
            if self.session is not None:
                return

            server = StdioServerParameters(
                command=sys.executable,
                args=[str(self._server_path)],
                cwd=str(self._project_root),
                env={
                    **os.environ,
                    "FASTMCP_LOG_ENABLED": "false",
                    "FASTMCP_LOG_LEVEL": "ERROR"
                }
            )

            self._stdio_cm = stdio_client(server)
            self.conn = await self._stdio_cm.__aenter__()
            read_stream, write_stream = self.conn

            self._session_cm = ClientSession(read_stream, write_stream)
            self.session = await self._session_cm.__aenter__()
            await self.session.initialize()

    async def __aenter__(self):
        await self.connect()
        return self

    async def __aexit__(self, exc_type, exc, tb):
        await self.close()

    async def close(self):
        async with self._lock:
            if self._session_cm is not None:
                await self._session_cm.__aexit__(None, None, None)
            if self._stdio_cm is not None:
                await self._stdio_cm.__aexit__(None, None, None)

            self.session = None
            self.conn = None
            self._session_cm = None
            self._stdio_cm = None

    async def _call_tool(self, tool_name: str, arguments: dict[str, Any]):
        await self.connect()

        try:
            return await asyncio.wait_for(
                self.session.call_tool(tool_name, arguments),
                timeout=self._tool_timeout_seconds,
            )
        except Exception:
            await self.close()
            raise

    @staticmethod
    def _extract_payload(result) -> dict[str, Any]:
        structured = getattr(result, "structuredContent", None)
        if isinstance(structured, dict):
            return structured

        texts = []
        for item in getattr(result, "content", []) or []:
            text = getattr(item, "text", None)
            if text:
                texts.append(text)

        if len(texts) == 1:
            try:
                payload = json.loads(texts[0])
            except json.JSONDecodeError:
                return {"message": texts[0]}

            if isinstance(payload, dict):
                return payload

        if texts:
            return {"content": texts}

        raise RuntimeError("MCP tool returned no content")

    @staticmethod
    def _normalize_search_result(payload: dict[str, Any]) -> dict[str, Any]:
        route = payload.get("route")
        best_option = payload.get("best_option")
        ranked_routes = payload.get("ranked_routes") if isinstance(payload.get("ranked_routes"), list) else []

        if not route:
            if ranked_routes:
                return {
                    **payload,
                    "ranked_routes": ranked_routes,
                }
            return payload

        if not isinstance(best_option, dict):
            best_option = {}

        daily_summary = payload.get("daily_summary")
        if not isinstance(daily_summary, list):
            daily_summary = []

        options = payload.get("options")
        if not isinstance(options, list):
            options = []

        origin, _, destination = route.partition("-")
        return {
            "origin": origin or None,
            "destination": destination or None,
            "date": best_option.get("date"),
            "fare": best_option.get("price"),
            "ranked_routes": ranked_routes,
            "daily_summary": daily_summary,
            "options": options,
            "raw": payload
        }

    async def search_flights(self, origin=None, destination=None, date=None):
        cache_key = (
            origin.upper() if isinstance(origin, str) else origin,
            destination.upper() if isinstance(destination, str) else destination,
            date,
        )

        now = time.time()
        if self._result_cache:
            expired_keys = [
                key for key, (ts, _) in self._result_cache.items()
                if now - ts >= self._result_cache_ttl
            ]
            for key in expired_keys:
                self._result_cache.pop(key, None)

        cached = self._result_cache.get(cache_key)
        if cached and (now - cached[0] < self._result_cache_ttl):
            return cached[1]

        arguments = {
            "origin": origin,
            "destination": destination,
            "date": date
        }
        result = await self._call_tool(
            "smart_flight_search",
            {key: value for key, value in arguments.items() if value is not None}
        )

        payload = self._extract_payload(result)
        normalized = self._normalize_search_result(payload)

        if len(self._result_cache) >= self._result_cache_max_size:
            oldest_key = min(self._result_cache, key=lambda key: self._result_cache[key][0])
            self._result_cache.pop(oldest_key, None)

        self._result_cache[cache_key] = (now, normalized)
        return normalized

    async def list_supported_destinations(self, origin=None, limit=30):
        arguments = {"limit": int(limit)}
        if origin is not None:
            arguments["origin"] = origin

        result = await self._call_tool("list_supported_destinations", arguments)
        return self._extract_payload(result)



mcp_client = MCPClient()


async def main():
    async with MCPClient() as client:
        print(await client.search_flights(origin="DEL"))
        print(await client.search_flights(destination="BOM"))
        print(await client.search_flights(origin="DEL", destination="MAA"))
        print(await client.search_flights(origin="DEL", destination="MAA", date="2026-06-25"))


if __name__ == "__main__":
    asyncio.run(main())