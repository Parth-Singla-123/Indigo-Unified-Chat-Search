from pydantic import BaseModel
from typing import Any


class ChatRequest(BaseModel):
    session_id: str
    message: str


class ChatResponse(BaseModel):
    response: str
    flight_results: dict[str, Any] | None = None
    suggested_options: list[dict[str, str]] = []


class RouteQuery(BaseModel):
    origin: str
    destination: str


class MultiRouteFaresRequest(BaseModel):
    routes: list[RouteQuery]
    days: int = 5
    currency: str = "INR"