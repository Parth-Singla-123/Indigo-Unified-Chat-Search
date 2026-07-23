from dataclasses import dataclass, field
from typing import Any, Optional

@dataclass
class BookingEntities:
    origin: Optional[str] = None
    destination: Optional[str] = None
    date: Optional[str] = None
    passengers: Optional[int] = None
    cabin: Optional[str] = None

@dataclass
class ClarificationState:
    kind: Optional[str] = None
    options: list[str] = field(default_factory=list)
    labels: list[str] = field(default_factory=list)
    source: Optional[str] = None

@dataclass
class FlightResults:
    route: Optional[str] = None
    origin: Optional[str] = None
    destination: Optional[str] = None
    requested_date: Optional[str] = None
    daily_summary: list[dict[str, Any]] = field(default_factory=list)
    options: list[dict[str, Any]] = field(default_factory=list)
    options_by_date: dict[str, list[dict[str, Any]]] = field(default_factory=dict)