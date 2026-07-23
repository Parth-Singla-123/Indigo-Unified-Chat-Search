export interface AssistantFacts {
  origin?: string;
  destination?: string;
  route?: string;
  date?: string;
  fare?: string;
}

export interface FlightChatContext {
  sessionId: string;
  userMessage: string;
  assistantMessage: string;
  suggestedOptions?: SuggestedChatOption[];
  createdAt: number;
}

export interface FlightOption {
  id?: string;
  route?: string;
  date: string;
  price: number;
}

export interface FlightDaySummary {
  date: string;
  cheapest: number | null;
  count: number;
}

export interface FlightResultsPayload {
  route?: string | null;
  origin?: string | null;
  destination?: string | null;
  requested_date?: string | null;
  daily_summary: FlightDaySummary[];
  options: FlightOption[];
  options_by_date?: Record<string, FlightOption[]>;
  ranked_routes?: Array<{
    origin?: string;
    destination?: string;
    best_option?: {
      price?: number;
      date?: string;
    };
  }>;
}

export interface SuggestedChatOption {
  label: string;
  query: string;
}

export const FLIGHT_CHAT_CONTEXT_KEY = "indigo_flight_chat_context";
export const FLIGHT_RESULTS_CONTEXT_KEY = "indigo_flight_results_context";

export function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function generateSessionId(): string {
  return `session-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function normalizeAssistantText(raw: string): string {
  if (!raw) return raw;

  const replacements: Array<[RegExp, string]> = [
    [/â†’/g, "→"],
    [/â¹/g, "₹"],
    [/\u00a0/g, " "],
  ];

  let text = raw;
  for (const [pattern, replacement] of replacements) {
    text = text.replace(pattern, replacement);
  }

  return text
    .replace(/\.(\s+)(Would|Do|Shall|Can|Should)\b/g, ".\n\n$2")
    .replace(/\?(\s+)(Would|Do|Shall|Can|Should)\b/g, "?\n\n$2")
    .trim();
}

export function extractAssistantFacts(text: string): AssistantFacts {
  const cleaned = normalizeAssistantText(text);
  const withoutIsoDates = cleaned.replace(/\b20\d{2}-\d{2}-\d{2}\b/g, " ");

  const cityToCode: Record<string, string> = {
    delhi: "DEL",
    mumbai: "BOM",
    bangalore: "BLR",
    bengaluru: "BLR",
    goa: "GOI",
    hyderabad: "HYD",
    dubai: "DXB",
    bangkok: "BKK",
    chennai: "MAA",
    lucknow: "LKO",
    kolkata: "CCU",
    calcutta: "CCU",
    ahmedabad: "AMD",
    pune: "PNQ",
    ranchi: "IXR",
    patna: "PAT",
  };

  const routeMatch =
    cleaned.match(/\b([A-Z]{3})\s*(?:→|->|-|to|â|–|—|>)\s*([A-Z]{3})\b/i) ||
    cleaned.match(/\broute\s*[:\-]?\s*([A-Z]{3})\s*(?:→|->|-|to|â|–|—|>)\s*([A-Z]{3})\b/i) ||
    cleaned.match(/\b([A-Z]{3})\s*[-\/]\s*([A-Z]{3})\b/i);

  const cityRouteMatch = cleaned.match(/\bfrom\s+([a-zA-Z\s]+?)\s+to\s+([a-zA-Z\s]+?)\b/i);

  const dateMatch = cleaned.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  const fareMatch =
    cleaned.match(/(?:₹|INR|Rs\.?|Rupees?)\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i) ||
    cleaned.match(/\b(?:fare|price|cost|total|amount)\b[^0-9]{0,16}([0-9][0-9,]*(?:\.\d{1,2})?)/i) ||
    withoutIsoDates.match(/\b([1-9][0-9]{3,}(?:\.\d{1,2})?)\b/);

  let origin = routeMatch?.[1]?.toUpperCase();
  let destination = routeMatch?.[2]?.toUpperCase();

  if ((!origin || !destination) && cityRouteMatch) {
    const originCity = cityRouteMatch[1].trim().toLowerCase();
    const destinationCity = cityRouteMatch[2].trim().toLowerCase();
    origin = cityToCode[originCity] ?? origin;
    destination = cityToCode[destinationCity] ?? destination;
  }

  return {
    origin,
    destination,
    route: origin && destination ? `${origin} → ${destination}` : undefined,
    date: dateMatch ? dateMatch[1] : undefined,
    fare: fareMatch ? `₹${fareMatch[1]}` : undefined,
  };
}

export function mergeFacts(primary: AssistantFacts, fallback: AssistantFacts): AssistantFacts {
  return {
    origin: primary.origin || fallback.origin,
    destination: primary.destination || fallback.destination,
    route: primary.route || fallback.route,
    date: primary.date || fallback.date,
    fare: primary.fare || fallback.fare,
  };
}

function formatISODate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function inferDateFromText(text: string): string | undefined {
  const lower = (text || "").toLowerCase();
  const now = new Date();

  if (lower.includes("day after tomorrow")) {
    const d = new Date(now);
    d.setDate(d.getDate() + 2);
    return formatISODate(d);
  }

  if (lower.includes("tomorrow")) {
    const d = new Date(now);
    d.setDate(d.getDate() + 1);
    return formatISODate(d);
  }

  if (lower.includes("today")) {
    return formatISODate(now);
  }

  return undefined;
}

export function toFlightsQueryParams(
  facts: AssistantFacts,
  userQuery: string,
  assistantText: string
): string | null {
  if (!facts.origin || !facts.destination) {
    return null;
  }

  const inferredDate =
    facts.date || inferDateFromText(assistantText) || inferDateFromText(userQuery) || formatISODate(new Date());
  const fallbackFare = extractAssistantFacts(assistantText).fare || extractAssistantFacts(userQuery).fare;
  const finalFare = facts.fare || fallbackFare || "₹--";

  const params = new URLSearchParams({
    origin: facts.origin,
    destination: facts.destination,
    date: inferredDate,
    fare: finalFare,
    q: userQuery,
  });

  return params.toString();
}


export function toFlightsQueryParamsFromResults(
  payload: FlightResultsPayload | null | undefined,
  fallbackQuery: string
): string | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  const origin = payload.origin || payload.route?.split("-")?.[0] || null;
  const destination = payload.destination || payload.route?.split("-")?.[1] || null;
  if (!origin || !destination) {
    const ranked = Array.isArray(payload.ranked_routes) ? payload.ranked_routes : [];
    const first = ranked[0];
    if (first?.origin && first?.destination) {
      const params = new URLSearchParams({
        origin: first.origin,
        destination: first.destination,
        date: first.best_option?.date || payload.requested_date || formatISODate(new Date()),
        fare: typeof first.best_option?.price === "number" ? `₹${first.best_option.price}` : "₹--",
        q: fallbackQuery,
      });
      return params.toString();
    }
    return null;
  }

  let fare: string = "₹--";
  const options = Array.isArray(payload.options) ? payload.options : [];
  const prices = options
    .map((o) => (typeof o?.price === "number" ? o.price : null))
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);
  if (prices.length) {
    fare = `₹${prices[0]}`;
  }

  const params = new URLSearchParams({
    origin,
    destination,
    date: payload.requested_date || payload.daily_summary?.[0]?.date || formatISODate(new Date()),
    fare,
    q: fallbackQuery,
  });
  return params.toString();
}
