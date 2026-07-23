"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Pencil,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  Funnel,
  Armchair,
  Plane,
} from "lucide-react";
import { FlightsChatOverlay } from "@/components/FlightsChatOverlay";
import {
  FLIGHT_CHAT_CONTEXT_KEY,
  FLIGHT_RESULTS_CONTEXT_KEY,
  FlightChatContext,
  FlightDaySummary,
  FlightOption,
  FlightResultsPayload,
} from "@/lib/flightAssistant";

function normalizeAirportCode(value: string | undefined): string {
  if (!value) return "";
  const cleaned = value.trim().toUpperCase();
  return /^[A-Z]{3}$/.test(cleaned) ? cleaned : cleaned.slice(0, 3);
}

function parseFare(rawFare: string | undefined): string {
  const fallbackFare = "₹7,236";
  if (!rawFare || !rawFare.trim()) return fallbackFare;

  const normalized = rawFare.trim();
  if (normalized === "--" || normalized === "₹--") {
    return "₹--";
  }

  const numeric = normalized.replace(/[^0-9.]/g, "");
  let parsed = Number.parseFloat(numeric);

  if (!Number.isFinite(parsed)) {
    const matched = normalized.match(/([0-9][0-9,]*(?:\.\d{1,2})?)/);
    parsed = matched ? Number.parseFloat(matched[1].replace(/,/g, "")) : Number.NaN;
  }

  if (!Number.isFinite(parsed)) {
    return normalized.includes("₹") ? normalized : fallbackFare;
  }

  return `₹${parsed.toLocaleString("en-IN", { maximumFractionDigits: parsed % 1 === 0 ? 0 : 2 })}`;
}

function parseFareNumber(rawFare: string | undefined): number | null {
  if (!rawFare || !rawFare.trim()) return null;
  const numeric = rawFare.trim().replace(/[^0-9.]/g, "");
  const parsed = Number.parseFloat(numeric);
  return Number.isFinite(parsed) ? parsed : null;
}

function toFareDisplay(value: string | number | null | undefined): string {
  if (typeof value === "number" && Number.isFinite(value)) {
    return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: value % 1 === 0 ? 0 : 2 })}`;
  }
  if (typeof value === "string") {
    if (value.trim() === "--" || value.trim() === "₹--") {
      return "--";
    }
    return parseFare(value);
  }
  return "--";
}

function toFareNumber(value: string | number | null | undefined): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string") {
    const normalized = value.trim();
    if (!normalized || normalized === "--" || normalized === "₹--") {
      return null;
    }
    const parsed = Number.parseFloat(normalized.replace(/[^0-9.]/g, ""));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function parseDate(rawDate: string | undefined): Date {
  if (!rawDate) return new Date();
  const parsed = new Date(rawDate);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

function withOrdinal(day: number): string {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`;
  const mod10 = day % 10;
  if (mod10 === 1) return `${day}st`;
  if (mod10 === 2) return `${day}nd`;
  if (mod10 === 3) return `${day}rd`;
  return `${day}th`;
}

function formatHeaderDate(date: Date): string {
  const day = withOrdinal(date.getDate());
  const month = new Intl.DateTimeFormat("en-IN", { month: "short" }).format(date);
  return `${day} ${month}`;
}

function formatDateCard(date: Date): string {
  const weekday = new Intl.DateTimeFormat("en-IN", { weekday: "short" }).format(date);
  const day = String(date.getDate()).padStart(2, "0");
  const month = new Intl.DateTimeFormat("en-IN", { month: "short" }).format(date);
  return `${weekday}, ${day} ${month}`;
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function toISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseISODate(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function buildDefaultDailySummary(baseDate: Date, fallbackFare: string): FlightDaySummary[] {
  return Array.from({ length: 7 }).map((_, index) => {
    const date = addDays(baseDate, index - 1);
    return {
      date: toISODate(date),
      cheapest: index === 1 ? Number.parseFloat(fallbackFare.replace(/[^0-9.]/g, "")) || null : null,
      count: index === 1 ? 1 : 0,
    };
  });
}

function normalizeFlightResults(
  payload: FlightResultsPayload | null,
  baseDate: Date,
  fallbackFare: string
): FlightResultsPayload {
  const fallbackSummary = buildDefaultDailySummary(baseDate, fallbackFare);

  if (!payload) {
    const fallbackOptionsByDate: Record<string, FlightOption[]> = {};
    for (const day of fallbackSummary) {
      if (day.cheapest == null) continue;
      fallbackOptionsByDate[day.date] = [
        {
          id: `fallback-${day.date}-1`,
          date: day.date,
          price: day.cheapest,
        },
      ];
    }

    return {
      daily_summary: fallbackSummary,
      options: [],
      options_by_date: fallbackOptionsByDate,
    };
  }

  let dailySummary = Array.isArray(payload.daily_summary) ? payload.daily_summary : [];
  if (dailySummary.length === 0) {
    const requested = parseISODate(payload.requested_date) || baseDate;
    dailySummary = buildDefaultDailySummary(requested, fallbackFare);
  }

  if (dailySummary.length === 1) {
    const requested = parseISODate(payload.requested_date || payload.daily_summary[0]?.date) || baseDate;
    const map = new Map(dailySummary.map((day) => [day.date, day]));
    dailySummary = Array.from({ length: 7 }).map((_, index) => {
      const d = toISODate(addDays(requested, index - 1));
      return map.get(d) || { date: d, cheapest: null, count: 0 };
    });
  }

  const options = Array.isArray(payload.options) ? payload.options : [];
  const optionsByDate: Record<string, FlightOption[]> = {};
  const seenByDate = new Map<string, Set<string>>();

  const pushUniqueOption = (date: string, option: FlightOption, fallbackIndex: number) => {
    const dateKey = String(date);
    const existing = seenByDate.get(dateKey) || new Set<string>();
    const uniqKey = `${option.id || `noid-${fallbackIndex}`}-${option.price}`;
    if (existing.has(uniqKey)) {
      return;
    }
    existing.add(uniqKey);
    seenByDate.set(dateKey, existing);
    optionsByDate[dateKey] = optionsByDate[dateKey] || [];
    optionsByDate[dateKey].push(option);
  };

  if (payload.options_by_date && typeof payload.options_by_date === "object") {
    for (const [date, list] of Object.entries(payload.options_by_date)) {
      if (!Array.isArray(list)) {
        continue;
      }
      list.forEach((opt, idx) => {
        if (!opt || typeof opt !== "object") {
          return;
        }
        const candidate = opt as FlightOption;
        if (typeof candidate.price !== "number") {
          return;
        }
        pushUniqueOption(date, candidate, idx);
      });
    }
  }

  options.forEach((option, idx) => {
    if (!option?.date) {
      return;
    }
    if (typeof option.price !== "number") {
      return;
    }
    pushUniqueOption(option.date, option, idx);
  });

  for (const date of Object.keys(optionsByDate)) {
    optionsByDate[date] = [...optionsByDate[date]].sort((a, b) => a.price - b.price);
  }

  for (const day of dailySummary) {
    if (!day?.date || day.cheapest == null) continue;
    if (!optionsByDate[day.date] || optionsByDate[day.date].length === 0) {
      optionsByDate[day.date] = [
        {
          id: `synthetic-${day.date}-1`,
          date: day.date,
          price: day.cheapest,
        },
      ];
    }
  }

  return {
    ...payload,
    daily_summary: dailySummary,
    options,
    options_by_date: optionsByDate,
  };
}

const cityByCode: Record<string, string> = {
  DEL: "Delhi",
  BOM: "Mumbai",
  BLR: "Bengaluru",
  GOI: "Goa",
  HYD: "Hyderabad",
  DXB: "Dubai",
  BKK: "Bangkok",
  MAA: "Chennai",
  LKO: "Lucknow",
  PAT: "Patna",
  IXR: "Ranchi",
};

const destinationImageByCode: Record<string, string> = {
  DXB: "/assets/home/dest-dubai.png",
  BKK: "/assets/home/dest-bangkok.png",
  GOI: "/assets/home/dest-bali.png",
  SIN: "/assets/home/dest-singapore.png",
};

interface DestinationCardOption {
  date: string;
  fare: number;
}

interface DestinationCard {
  key: string;
  origin: string;
  destination: string;
  originCity: string;
  destinationCity: string;
  options: DestinationCardOption[];
}

function routeKey(origin: string, destination: string): string {
  return `${origin}-${destination}`;
}

function getRouteCardImage(destination: string): string {
  return destinationImageByCode[destination] || "/assets/home/india-bg.png";
}

function synthesizeOptions(baseDate: Date, baseFare: number): DestinationCardOption[] {
  // Fallback only — used when Redis data is unavailable
  const dayOffsets = [0, 1, 2, 3, 4];
  return dayOffsets.map((offset) => ({
    date: toISODate(addDays(baseDate, offset)),
    fare: Math.max(0, Math.round(baseFare)),
  }));
}

function redisFaresToOptions(fares: Record<string, number | null>): DestinationCardOption[] {
  return Object.entries(fares)
    .filter((entry): entry is [string, number] => typeof entry[1] === "number")
    .map(([date, fare]) => ({ date, fare }))
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
    .slice(0, 5);
}

function synthesizeFlightOptionsForDay(
  origin: string,
  destination: string,
  date: string,
  baseFare: number,
  existing: FlightOption[] = [],
  targetCount = 3
): FlightOption[] {
  const normalizedBase = Math.max(0, Math.round(baseFare));
  const seeded = [...existing]
    .filter((opt) => opt?.date === date && typeof opt?.price === "number")
    .sort((a, b) => a.price - b.price);

  if (seeded.length >= targetCount) {
    return seeded.slice(0, 4);
  }

  const generated: FlightOption[] = [...seeded];
  const seen = new Set(generated.map((opt) => opt.id || `${opt.date}-${opt.price}`));
  const deltas = [0, 215, 430, 645, 860];

  for (let i = 0; generated.length < targetCount && i < deltas.length; i += 1) {
    const id = `${origin}-${destination}-${date}-ui-${i + 1}`;
    if (seen.has(id)) continue;
    generated.push({
      id,
      route: `${origin}-${destination}`,
      date,
      price: normalizedBase + deltas[i],
    });
    seen.add(id);
  }

  return generated.slice(0, 4);
}

function cheapestFromSummary(summary: FlightDaySummary[]): DestinationCardOption[] {
  return summary
    .filter((item) => typeof item?.date === "string" && typeof item?.cheapest === "number")
    .map((item) => ({ date: item.date, fare: item.cheapest as number }))
    .sort((a, b) => a.fare - b.fare)
    .slice(0, 5);
}

function hasUsableRedisData(fares?: Record<string, number | null>): boolean {
  if (!fares) return false;
  return Object.values(fares).some((value) => typeof value === "number" && Number.isFinite(value));
}

function FlightsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [chatOverlayOpen, setChatOverlayOpen] = useState(false);
  const [chatContext, setChatContext] = useState<FlightChatContext | null>(null);
  const [flightResults, setFlightResults] = useState<FlightResultsPayload | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [selectedRouteKey, setSelectedRouteKey] = useState<string>("");
  const [showFlightsAfterSelection, setShowFlightsAfterSelection] = useState<boolean>(false);
  // Real Redis fares per route: "ORIGIN-DESTINATION" -> { date: fare | null }
  const [redisCardFares, setRedisCardFares] = useState<Record<string, Record<string, number | null>>>({});

  const origin =
    normalizeAirportCode(useMemo(() => searchParams.get("origin") ?? undefined, [searchParams])) || "DEL";
  const destination =
    normalizeAirportCode(useMemo(() => searchParams.get("destination") ?? undefined, [searchParams])) || "BOM";
  const date = parseDate(useMemo(() => searchParams.get("date") ?? undefined, [searchParams]));
  const fare = parseFare(useMemo(() => searchParams.get("fare") ?? undefined, [searchParams]));
  const dateParam = useMemo(() => searchParams.get("date") ?? undefined, [searchParams]);

  const originCity = cityByCode[origin] ?? origin;
  const destinationCity = cityByCode[destination] ?? destination;
  const currentRouteKey = routeKey(origin, destination);

  const normalizedResults = useMemo(
    () => normalizeFlightResults(flightResults, date, fare),
    [date, fare, flightResults]
  );

  const activeSelectedDate = selectedDate || dateParam || toISODate(date);

  useEffect(() => {
    const summaryDates = normalizedResults.daily_summary
      .map((item) => item?.date)
      .filter((value): value is string => typeof value === "string" && value.length > 0);

    const fallbackDate = summaryDates[0] || toISODate(date);
    const preferredDate = dateParam && summaryDates.includes(dateParam) ? dateParam : fallbackDate;

    if (preferredDate && preferredDate !== selectedDate) {
      setSelectedDate(preferredDate);
    }
  }, [date, dateParam, normalizedResults.daily_summary, selectedDate]);

  const chips = [
    "Stretch | Business",
    "Non-stop",
    "Low cost first",
    "Day departures",
    "Nearby airports",
  ];

  const sidebarDefaultFacts = useMemo(
    () => ({
      origin,
      destination,
      date: searchParams.get("date") ?? undefined,
      fare: searchParams.get("fare") ?? undefined,
    }),
    [destination, origin, searchParams]
  );

  const onFlightsQueryUpdate = useCallback(
    (queryString: string, nextResults?: FlightResultsPayload | null) => {
      if (nextResults) {
        sessionStorage.setItem(FLIGHT_RESULTS_CONTEXT_KEY, JSON.stringify(nextResults));
      }
      router.replace(`/flights?${queryString}`);
    },
    [router]
  );

  // Fetch real Redis fares for all destination-card routes whenever ranked routes or current route changes
  useEffect(() => {
    const ranked = Array.isArray(flightResults?.ranked_routes) ? flightResults!.ranked_routes : [];
    const routesToFetch: Array<{ origin: string; destination: string }> = [];

    if (ranked.length > 0) {
      for (const row of ranked.slice(0, 4)) {
        const o = normalizeAirportCode(row?.origin || "");
        const d = normalizeAirportCode(row?.destination || "");
        if (!o || !d) continue;
        const key = routeKey(o, d);
        // Skip if we already have Redis data for this route
        if (!redisCardFares[key]) {
          routesToFetch.push({ origin: o, destination: d });
        }
      }
    } else {
      const key = routeKey(origin, destination);
      if (!redisCardFares[key]) {
        routesToFetch.push({ origin, destination });
      }
    }

    if (routesToFetch.length === 0) return;

    fetch("/api/fares", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ routes: routesToFetch, days: 5, currency: "INR" }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (data?.routes && typeof data.routes === "object") {
          setRedisCardFares((prev) => ({ ...prev, ...data.routes }));
        }
      })
      .catch(() => {
        // Redis unavailable — synthesizeOptions fallback will be used
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flightResults?.ranked_routes, origin, destination]);

  const destinationCards = useMemo<DestinationCard[]>(() => {
    const cards: DestinationCard[] = [];
    const seen = new Set<string>();
    const currentFallbackFare = toFareNumber(fare) ?? parseFareNumber(fare) ?? 7236;

    const ranked = Array.isArray(flightResults?.ranked_routes) ? flightResults!.ranked_routes : [];
    if (ranked.length > 0) {
      for (const row of ranked) {
        const rowOrigin = normalizeAirportCode(row?.origin || origin);
        const rowDestination = normalizeAirportCode(row?.destination || destination);
        if (!rowOrigin || !rowDestination) {
          continue;
        }

        const key = routeKey(rowOrigin, rowDestination);
        if (seen.has(key)) {
          continue;
        }

        const best = row?.best_option;
        const isCurrentRoute = key === currentRouteKey;

        // Prefer real Redis fares; fall back to cheapestFromSummary for current route, then synthesize
        const redisFares = redisCardFares[key];
        const hasRedisData = hasUsableRedisData(redisFares);
        let options: DestinationCardOption[];
        if (hasRedisData && redisFares) {
          const realOptions = redisFaresToOptions(redisFares);
          options = realOptions.length > 0 ? realOptions : (isCurrentRoute ? cheapestFromSummary(normalizedResults.daily_summary) : []);
        } else if (isCurrentRoute) {
          options = cheapestFromSummary(normalizedResults.daily_summary);
        } else {
          options = [];
        }

        // For non-current routes, don't show cards without data.
        if (!isCurrentRoute && options.length === 0) {
          continue;
        }

        if (isCurrentRoute && options.length === 0) {
          options = synthesizeOptions(date, currentFallbackFare);
        }

        cards.push({
          key,
          origin: rowOrigin,
          destination: rowDestination,
          originCity: cityByCode[rowOrigin] ?? rowOrigin,
          destinationCity: cityByCode[rowDestination] ?? rowDestination,
          options,
        });
        seen.add(key);

        if (cards.length >= 4) {
          break;
        }
      }
    } else {
      const key = routeKey(origin, destination);
      const redisFares = redisCardFares[key];
      let options: DestinationCardOption[];
      if (redisFares) {
        const realOptions = redisFaresToOptions(redisFares);
        options = realOptions.length > 0 ? realOptions : cheapestFromSummary(normalizedResults.daily_summary);
      } else {
        options = cheapestFromSummary(normalizedResults.daily_summary);
      }
      if (options.length === 0) {
        options = synthesizeOptions(date, currentFallbackFare);
      }
      cards.push({
        key: currentRouteKey,
        origin,
        destination,
        originCity,
        destinationCity,
        options,
      });
      seen.add(currentRouteKey);
    }

    if (cards.length === 0) {
      cards.push({
        key: currentRouteKey,
        origin,
        destination,
        originCity,
        destinationCity,
        options: synthesizeOptions(date, currentFallbackFare),
      });
    }

    return cards.slice(0, 4);
  }, [
    currentRouteKey,
    date,
    destination,
    destinationCity,
    fare,
    flightResults?.ranked_routes,
    normalizedResults.daily_summary,
    origin,
    originCity,
    redisCardFares,
  ]);

  const activeRouteCard = useMemo(() => {
    if (destinationCards.length === 0) return null;
    return destinationCards.find((card) => card.key === selectedRouteKey) || destinationCards[0];
  }, [destinationCards, selectedRouteKey]);

  const activeSectorOrigin = activeRouteCard?.origin || origin;
  const activeSectorDestination = activeRouteCard?.destination || destination;
  const activeSectorOriginCity = activeRouteCard?.originCity || (cityByCode[activeSectorOrigin] ?? activeSectorOrigin);
  const activeSectorDestinationCity = activeRouteCard?.destinationCity || (cityByCode[activeSectorDestination] ?? activeSectorDestination);
  const activeSectorRouteKey = activeRouteCard?.key || routeKey(activeSectorOrigin, activeSectorDestination);

  const dateCards = useMemo(() => {
    const activeIsCurrentRoute = activeSectorRouteKey === currentRouteKey;
    const source = activeIsCurrentRoute
      ? normalizedResults.daily_summary.map((item) => ({ date: item.date, fare: item.cheapest }))
      : (activeRouteCard?.options || []).map((item) => ({ date: item.date, fare: item.fare }));

    return source.map((item) => {
      const parsed = parseISODate(item.date) || date;
      const displayFare = item.fare == null ? "--" : toFareDisplay(item.fare);
      return {
        key: item.date,
        date: item.date,
        day: formatDateCard(parsed),
        fare: displayFare,
        active: selectedDate ? selectedDate === item.date : item.date === (dateParam || toISODate(date)),
      };
    });
  }, [
    activeRouteCard?.options,
    activeSectorRouteKey,
    currentRouteKey,
    date,
    dateParam,
    normalizedResults.daily_summary,
    selectedDate,
  ]);

  const selectedDayOptions = useMemo(() => {
    const isCurrentRoute = activeSectorRouteKey === currentRouteKey;
    const byDate = normalizedResults.options_by_date || {};
    const list = isCurrentRoute ? [...(byDate[activeSelectedDate] || [])] : [];

    const fallbackFare =
      activeRouteCard?.options.find((opt) => opt.date === activeSelectedDate)?.fare ??
      activeRouteCard?.options[0]?.fare ??
      toFareNumber(fare) ??
      7236;

    return synthesizeFlightOptionsForDay(
      activeSectorOrigin,
      activeSectorDestination,
      activeSelectedDate,
      fallbackFare,
      list,
      3
    );
  }, [
    activeRouteCard,
    activeSectorDestination,
    activeSectorOrigin,
    activeSectorRouteKey,
    activeSelectedDate,
    currentRouteKey,
    fare,
    normalizedResults.options_by_date,
  ]);

  const selectRoute = useCallback(
    (card: DestinationCard, preferredDate?: string) => {
      setSelectedRouteKey(card.key);
      const fallbackDate = preferredDate || card.options[0]?.date || activeSelectedDate;
      if (fallbackDate) {
        setSelectedDate(fallbackDate);
      }
      setShowFlightsAfterSelection(true);

      const params = new URLSearchParams(searchParams.toString());
      params.set("origin", card.origin);
      params.set("destination", card.destination);
      if (fallbackDate) {
        params.set("date", fallbackDate);
      }
      const cardFare = card.options.find((opt) => opt.date === fallbackDate)?.fare ?? card.options[0]?.fare;
      if (typeof cardFare === "number") {
        params.set("fare", toFareDisplay(cardFare));
      }
      router.replace(`/flights?${params.toString()}`);
    },
    [activeSelectedDate, router, searchParams]
  );

  useEffect(() => {
    if (destinationCards.length === 0) {
      return;
    }

    const validSelected = destinationCards.some((card) => card.key === selectedRouteKey);
    if (!selectedRouteKey || !validSelected) {
      setSelectedRouteKey(destinationCards[0].key);
    }
  }, [destinationCards, selectedRouteKey]);

  useEffect(() => {
    if (destinationCards.length <= 1) {
      setShowFlightsAfterSelection(true);
      return;
    }
    if (!selectedRouteKey) {
      setShowFlightsAfterSelection(false);
    }
  }, [destinationCards.length, selectedRouteKey]);

  useEffect(() => {
    const raw = sessionStorage.getItem(FLIGHT_CHAT_CONTEXT_KEY);
    if (!raw) return;

    try {
      const parsed = JSON.parse(raw) as FlightChatContext;
      if (parsed?.assistantMessage && parsed?.userMessage) {
        setChatContext(parsed);
        setChatOverlayOpen(true);
      }
    } catch {
      setChatContext(null);
    } finally {
      sessionStorage.removeItem(FLIGHT_CHAT_CONTEXT_KEY);
    }
  }, []);

  useEffect(() => {
    const raw = sessionStorage.getItem(FLIGHT_RESULTS_CONTEXT_KEY);
    if (!raw) {
      return;
    }

    try {
      const parsed = JSON.parse(raw) as FlightResultsPayload;
      setFlightResults(parsed);
    } catch {
      setFlightResults(null);
    } finally {
      sessionStorage.removeItem(FLIGHT_RESULTS_CONTEXT_KEY);
    }
  }, [searchParams]);

  useEffect(() => {
    setSelectedDate(dateParam || toISODate(date));
  }, [date, dateParam]);

  return (
    <div className="relative min-h-screen w-full bg-[#d7e6f1] text-[#0e2146] font-poppins overflow-x-hidden">
      <div className="w-full bg-[#f4f7fb] border-b border-[#d8e6f3] px-4 md:px-8 py-2.5 flex items-center justify-between gap-3">
        <div className="text-xl md:text-2xl font-semibold tracking-tight text-[#151fae] leading-none select-none">
          IndiGo
        </div>

        <div className="hidden lg:flex h-11 min-w-[560px] rounded-full border border-[#cfe1f0] bg-[#f4f8fd] items-center overflow-hidden text-[#1520ad]">
          <div className="px-5 text-base font-medium whitespace-nowrap">{originCity} - {destinationCity}</div>
          <div className="h-[60%] w-px border-r border-dotted border-[#b8c8da]" />
          <div className="px-5 text-base font-medium whitespace-nowrap">{formatHeaderDate(date)}</div>
          <div className="h-[60%] w-px border-r border-dotted border-[#b8c8da]" />
          <div className="px-5 text-base font-medium whitespace-nowrap">1 Passenger</div>
          <div className="h-[60%] w-px border-r border-dotted border-[#b8c8da]" />
          <button className="px-4">
            <Pencil className="h-4 w-4 stroke-[2.1] text-[#1a28b5]" />
          </button>
        </div>

        <div className="w-8 lg:w-16" />
      </div>

      <div className="mx-auto w-full max-w-[1380px] px-4 md:px-6 pt-5 pb-7">
      <main className={`min-w-0 transition-all duration-300 ${chatOverlayOpen ? "lg:pr-[356px]" : "lg:pr-0"}`}>
        <h1 className={`leading-tight text-black font-medium tracking-tight transition-all duration-300 ${chatOverlayOpen ? "text-sm md:text-base" : "text-lg md:text-2xl"}`}>
          Choose your preferred flight from {originCity} to {destinationCity}
        </h1>

        {destinationCards.length > 0 && (
          <section className="mt-4 rounded-xl border border-[#c9dfee] bg-[#f8fbff] p-3 md:p-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm md:text-base font-semibold text-[#2f3d5e]">Destination options</h2>
              <p className="text-[11px] md:text-xs text-[#5d6c89]">Pick one route and one date option to view flights.</p>
            </div>

            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
              {destinationCards.map((card) => {
                const activeCard = selectedRouteKey ? selectedRouteKey === card.key : card.key === currentRouteKey;
                return (
                  <div
                    key={card.key}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      const keepDate = card.options.some((opt) => opt.date === activeSelectedDate)
                        ? activeSelectedDate
                        : card.options[0]?.date;
                      selectRoute(card, keepDate);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        const keepDate = card.options.some((opt) => opt.date === activeSelectedDate)
                          ? activeSelectedDate
                          : card.options[0]?.date;
                        selectRoute(card, keepDate);
                      }
                    }}
                    className={`rounded-xl border p-3 transition-colors ${
                      activeCard ? "border-[#8dbfe0] bg-[#edf5fb]" : "border-[#d7e6f3] bg-white"
                    }`}
                  >
                    <div className="relative min-h-[144px] pr-[124px]">
                      <div>
                        <div className="text-xs text-[#4f5f7f] text-left">{card.originCity} to {card.destinationCity}</div>
                        <div className="mt-0.5 text-sm font-semibold text-[#1223ac] text-left">{card.origin} - {card.destination}</div>

                        <div className="mt-2.5 grid grid-cols-2 gap-2">
                          {card.options.slice(0, 5).map((opt) => {
                            const isSelected = activeCard && selectedDate === opt.date;

                            return (
                              <button
                                key={`${card.key}-${opt.date}-${opt.fare}`}
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  selectRoute(card, opt.date);

                                }}
                                className={`w-full rounded-lg border px-2.5 py-1.5 text-left ${
                                  isSelected
                                    ? "border-[#7eb8de] bg-[#dff0fb] shadow-[0_2px_8px_rgba(126,184,222,0.32)]"
                                    : "border-[#d7e6f3] bg-[#f9fcff] hover:bg-[#edf5fb]"
                                }`}
                              >
                                <div className="text-[10px] leading-tight text-[#4d5c78]">{formatDateCard(parseISODate(opt.date) || date)}</div>
                                <div className="mt-1 text-xs font-semibold text-[#2c3a5a]">{toFareDisplay(opt.fare)}</div>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="absolute right-0 top-0 bottom-0 w-28 overflow-hidden rounded-lg">
                        <Image
                          src={getRouteCardImage(card.destination)}
                          alt={`${card.destinationCity} destination`}
                          fill
                          sizes="112px"
                          className="object-cover"
                        />
                        <div className="absolute inset-0 bg-gradient-to-l from-black/50 via-black/20 to-transparent" />
                        <div className="absolute right-1.5 bottom-1.5 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold text-[#102197]">
                          {card.destination}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {showFlightsAfterSelection ? (
          <>
        <div className="mt-3 h-10 rounded-full border border-[#cfdfed] bg-[#edf3fa] px-2 flex items-center">
          <div className={`h-7 w-full rounded-full bg-[#1115af] text-white flex items-center justify-center font-semibold tracking-wide transition-all duration-300 ${chatOverlayOpen ? "text-sm md:text-base" : "text-base md:text-xl"}`}>
            <span>{activeSectorOrigin}</span>
            <span className="mx-3 md:mx-5 inline-block w-6 md:w-10 border-t-[2px] border-white opacity-95" />
            <span>{activeSectorDestination}</span>
          </div>
        </div>

        <div className="mt-4 flex items-center gap-1.5 md:gap-2.5">
          <button className="h-8 w-8 flex items-center justify-center text-[#9fb0bf]">
            <ChevronLeft className="h-5 w-5 stroke-[2]" />
          </button>

          <div className="flex-1 overflow-x-auto">
            <div className="grid min-w-[610px] grid-cols-7 gap-1.5">
              {dateCards.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setSelectedDate(item.date);
                    const params = new URLSearchParams(searchParams.toString());
                    params.set("date", item.date);
                    params.set("fare", item.fare === "--" ? "--" : item.fare);
                    router.replace(`/flights?${params.toString()}`);
                  }}
                  className={`h-[64px] rounded-lg px-1 py-1.5 text-center border ${
                    item.active
                      ? "bg-[#9ed4ee] border-[#9ed4ee]"
                      : "bg-[#f2f4f6] border-[#f2f4f6]"
                  }`}
                >
                  <div className={`leading-none text-[#4d5c78] transition-all duration-300 ${chatOverlayOpen ? "text-[10px] md:text-[11px]" : "text-[11px] md:text-xs"}`}>{item.day}</div>
                  <div className={`mt-1 leading-none text-[#2f3f60] font-semibold transition-all duration-300 ${chatOverlayOpen ? "text-[11px]" : "text-xs md:text-sm"}`}>{item.fare}</div>
                  {item.active && (
                    <div className="mx-auto mt-1 h-[2px] w-6 bg-[#79b83c] rounded-full" />
                  )}
                </button>
              ))}
            </div>
          </div>

          <button className="h-8 w-8 flex items-center justify-center text-black">
            <ChevronRight className="h-5 w-5 stroke-[2]" />
          </button>
        </div>

        <div className="mt-3.5 flex items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {chips.map((chip) => (
              <button
                key={chip}
                className={`h-8 rounded-full border border-[#cfe0ef] bg-[#f7f9fb] px-2.5 font-medium text-[#6a7995] transition-all duration-300 ${chatOverlayOpen ? "text-[11px] md:text-xs" : "text-xs md:text-sm"}`}
              >
                {chip}
              </button>
            ))}
          </div>

          <div className="mr-1 flex items-center gap-3 text-[#1522b3] shrink-0">
            <ArrowUpDown className="h-4 w-4 stroke-[2]" />
            <Funnel className="h-4 w-4 stroke-[2]" />
          </div>
        </div>

        <div className="mt-3 rounded-xl border border-[#c9dfee] bg-[#f8fbff] px-3.5 md:px-4 py-2.5">
          <div className="grid grid-cols-1 md:grid-cols-[1.25fr_0.8fr_0.55fr] items-center gap-3">
            <div>
              <div className={`font-semibold text-[#2f3d5e] transition-all duration-300 ${chatOverlayOpen ? "text-sm md:text-base" : "text-base md:text-lg"}`}>Fly Your Way</div>
              <div className={`mt-0.5 text-[#4f5f7f] transition-all duration-300 ${chatOverlayOpen ? "text-[11px] md:text-xs" : "text-xs md:text-sm"}`}>Select your preferred cabin and seats.</div>
            </div>

            <div className="flex items-center justify-start md:justify-center gap-3 md:border-r md:border-dotted border-[#8ea4bc] md:pr-4">
              <div className="h-8 w-8 rounded-full bg-[#deedf7] flex items-center justify-center">
                <Armchair className="h-3.5 w-3.5 text-[#1622b0]" />
              </div>
              <div className={`font-semibold text-[#4e5d7c] transition-all duration-300 ${chatOverlayOpen ? "text-[11px] md:text-xs" : "text-xs md:text-sm"}`}>STRETCH | BUSINESS</div>
            </div>

            <div className="flex items-center justify-start md:justify-center gap-3">
              <div className="h-8 w-8 rounded-full bg-[#deedf7] flex items-center justify-center">
                <Armchair className="h-3.5 w-3.5 text-[#1622b0]" />
              </div>
              <div className={`font-semibold text-[#4e5d7c] transition-all duration-300 ${chatOverlayOpen ? "text-[11px] md:text-xs" : "text-xs md:text-sm"}`}>ECONOMY</div>
            </div>
          </div>
        </div>

        <div className="mt-3.5 space-y-3">
          {selectedDayOptions.length === 0 ? (
            <div className="rounded-xl border border-[#c9dfee] bg-white overflow-hidden">
              <div className="px-3.5 md:px-4 py-5 text-center text-[#5d6c89] text-sm">
                No flights available for this date. Please choose another date.
              </div>
            </div>
          ) : (
            selectedDayOptions.map((option, index) => (
              <button
                key={`${option.id || `${option.date}-${option.price}`}-${index}`}
                type="button"
                onClick={() => {
                  const returnParams = new URLSearchParams(searchParams.toString());
                  returnParams.set("origin", activeSectorOrigin);
                  returnParams.set("destination", activeSectorDestination);
                  returnParams.set("date", option.date || activeSelectedDate);
                  returnParams.set("fare", toFareDisplay(option.price));

                  const params = new URLSearchParams();
                  params.set("origin", activeSectorOrigin);
                  params.set("destination", activeSectorDestination);
                  params.set("date", option.date || activeSelectedDate);
                  params.set("fare", toFareDisplay(option.price));
                  params.set("returnTo", `/flights?${returnParams.toString()}`);
                  router.push(`/pdp?${params.toString()}`);
                }}
                className="w-full text-left rounded-xl border border-[#c9dfee] bg-white overflow-hidden hover:border-[#8dbfe0] hover:shadow-[0_4px_12px_rgba(93,136,171,0.18)] transition-all"
              >
                <div className="h-9 bg-white flex items-center">
                  <div className={`ml-3 inline-block rounded-tr-lg bg-[#e9f2fb] px-2.5 py-1 font-medium text-[#1424b2] transition-all duration-300 ${chatOverlayOpen ? "text-[11px] md:text-xs" : "text-xs md:text-sm"}`}>
                    Nearby airports
                  </div>
                </div>

                <div className="px-3.5 md:px-4 py-3 grid grid-cols-1 md:grid-cols-[1.38fr_0.52fr] gap-2.5 md:gap-3">
                  <div className="pt-1">
                    <div className="text-[11px] md:text-xs text-[#4b5a78] flex items-center gap-1.5">
                      <Plane className="h-3.5 w-3.5 text-[#7a8aa7]" /> 6E {6470 + index}
                    </div>

                    <div className="mt-2.5 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-base md:text-xl leading-none font-semibold text-black">07:05</div>
                        <div className="mt-0.5 text-[10px] md:text-xs text-[#4b5a78]">{activeSectorOrigin}, T1</div>
                      </div>

                      <div className="mx-1 md:mx-3 flex-1 text-center">
                        <div className="text-[10px] md:text-xs text-[#556584]">02h</div>
                        <div className="my-1 h-px bg-[#98cfee]" />
                        <div className="text-[10px] md:text-xs text-[#556584]">Non-stop</div>
                      </div>

                      <div className="text-right">
                        <div className="text-base md:text-xl leading-none font-semibold text-black">09:05</div>
                        <div className="mt-0.5 text-[10px] md:text-xs text-[#4b5a78]">{activeSectorDestination}</div>
                      </div>
                    </div>

                    <div className="mt-2.5 flex items-start justify-between text-[10px] md:text-[11px] leading-[1.3] text-[#222] gap-3">
                      <div>{activeSectorOriginCity} - Main Airport</div>
                      <div className="text-[#94d0ef] text-sm leading-none">--</div>
                      <div className="text-right">{activeSectorDestinationCity} - Main Airport</div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#c9dfee] bg-[#fbfdff] p-3 text-right">
                    <div className="inline-block rounded-lg bg-[#bfe3f8] px-2.5 py-1 text-[11px] md:text-xs font-medium text-[#1323b0]">
                      Economy
                    </div>

                    <div className="mt-3 text-xs md:text-sm text-[#5d6c89]">Starts at</div>
                    <div className="text-lg md:text-xl font-semibold leading-none text-[#2c3a5a]">
                      {toFareDisplay(option.price)}<span className="ml-1 text-sm md:text-base text-[#1220b2]">﹀</span>
                    </div>
                    <div className="mt-2 text-[10px] md:text-[11px] text-[#247733]">+ Earn 662 IndiGo</div>
                    <div className="mt-0.5 text-[10px] md:text-[11px] text-[#247733]">BluChips</div>
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
          </>
        ) : (
          <div className="mt-4 rounded-xl border border-[#c9dfee] bg-white px-4 py-6 text-center text-[#5d6c89] text-sm">
            Select one destination card and a date option to see available flights.
          </div>
        )}
      </main>

      </div>

      <FlightsChatOverlay
        open={chatOverlayOpen}
        onClose={() => setChatOverlayOpen(false)}
        onOpen={() => setChatOverlayOpen(true)}
        context={chatContext}
        defaultFacts={sidebarDefaultFacts}
        onFlightsQueryUpdate={onFlightsQueryUpdate}
      />
    </div>
  );
}

export default function SRPReplica() {
  return (
    <Suspense fallback={<div className="min-h-screen w-full bg-[#d7e6f1]" />}>
      <FlightsPageInner />
    </Suspense>
  );
}