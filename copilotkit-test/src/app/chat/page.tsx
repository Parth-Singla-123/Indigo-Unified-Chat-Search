"use client";

import { useEffect, useRef, useState, useCallback, KeyboardEvent, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { useVoiceRecorder } from "@/hooks/useVoiceRecorder";
import { TTSProvider } from "@/lib/TTSContext";
import { useTTSContext } from "@/lib/TTSContext";
import { WaveformVisualizer } from "@/components/WaveformVisualizer";
import { Markdown } from "@copilotkit/react-ui";
import Image from "next/image";
import {
  FLIGHT_RESULTS_CONTEXT_KEY,
  FlightResultsPayload,
  SuggestedChatOption,
  toFlightsQueryParamsFromResults,
} from "@/lib/flightAssistant";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  suggestedOptions?: SuggestedChatOption[];
}

interface AssistantFacts {
  origin?: string;
  destination?: string;
  route?: string;
  date?: string;
  fare?: string;
}

function generateId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function generateSessionId() {
  return `session-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function normalizeAssistantText(raw: string): string {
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

  // Add breathing room for dense one-line responses.
  text = text
    .replace(/\.(\s+)(Would|Do|Shall|Can|Should)\b/g, ".\n\n$2")
    .replace(/\?(\s+)(Would|Do|Shall|Can|Should)\b/g, "?\n\n$2");

  return text.trim();
}

function extractAssistantFacts(text: string): AssistantFacts {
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
    cleaned.match(/(?:₹|INR\s*)([0-9][0-9,]*(?:\.\d{1,2})?)/i) ||
    cleaned.match(/\b(?:fare|price|cost|is|at|for)\b[^0-9]{0,12}([0-9][0-9,]*(?:\.\d{1,2})?)/i) ||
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

function toFlightsQueryParams(facts: AssistantFacts, userQuery: string, assistantText: string): string | null {
  if (!facts.origin || !facts.destination) {
    return null;
  }

  const inferredDate = facts.date || inferDateFromText(assistantText) || inferDateFromText(userQuery) || formatISODate(new Date());
  const finalFare = facts.fare || "₹--";

  const params = new URLSearchParams({
    origin: facts.origin,
    destination: facts.destination,
    date: inferredDate,
    fare: finalFare,
    q: userQuery,
  });

  return params.toString();
}

function mergeFacts(primary: AssistantFacts, fallback: AssistantFacts): AssistantFacts {
  return {
    origin: primary.origin || fallback.origin,
    destination: primary.destination || fallback.destination,
    route: primary.route || fallback.route,
    date: primary.date || fallback.date,
    fare: primary.fare || fallback.fare,
  };
}

// ─── Message bubbles ──────────────────────────────────────────────────────────

function AssistantBubble({ message, isLoading, onOptionClick }: { message?: Message; isLoading?: boolean; onOptionClick?: (query: string) => void }) {
  const normalizedContent = message ? normalizeAssistantText(message.content) : "";
  const facts = message ? extractAssistantFacts(message.content) : {};

  return (
    <div className="flex gap-3 items-start max-w-3xl">
      <img
        src="/assets/chat/6E Skai Logo.png"
        alt="Skai"
        className="h-8 w-8 rounded-full flex-shrink-0 mt-1"
      />
      <div className="bg-white border border-[#E2EBF2] rounded-2xl rounded-tl-none px-5 py-4 shadow-sm text-[#25304B] text-sm leading-relaxed space-y-3">
        {isLoading ? (
          <span className="text-[#9CA3AF] flex items-center gap-2">
            <span className="inline-flex gap-1">
              <span className="w-2 h-2 bg-[#000099] rounded-full animate-bounce" style={{ animationDelay: "0ms" }} />
              <span className="w-2 h-2 bg-[#000099] rounded-full animate-bounce" style={{ animationDelay: "150ms" }} />
              <span className="w-2 h-2 bg-[#000099] rounded-full animate-bounce" style={{ animationDelay: "300ms" }} />
            </span>
          </span>
        ) : message ? (
          <>
            {(facts.route || facts.date || facts.fare) && (
              <div className="flex flex-wrap gap-2">
                {facts.route && (
                  <span className="text-xs font-medium bg-[#F3F6FF] text-[#1F3B8A] px-2.5 py-1 rounded-full border border-[#D7E2FF]">
                    Route: {facts.route}
                  </span>
                )}
                {facts.date && (
                  <span className="text-xs font-medium bg-[#F2FBF7] text-[#166A4D] px-2.5 py-1 rounded-full border border-[#CBF0DE]">
                    Date: {facts.date}
                  </span>
                )}
                {facts.fare && (
                  <span className="text-xs font-medium bg-[#FFF8EE] text-[#8A4B00] px-2.5 py-1 rounded-full border border-[#FFE2BC]">
                    Fare: {facts.fare}
                  </span>
                )}
              </div>
            )}

            <div className="text-[#25304B] leading-relaxed">
              <Markdown content={normalizedContent} />
            </div>
            {Array.isArray(message.suggestedOptions) && message.suggestedOptions.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {message.suggestedOptions.slice(0, 4).map((opt, idx) => (
                  <button
                    key={`${message.id}-opt-${idx}`}
                    onClick={() => onOptionClick?.(opt.query)}
                    className="px-3 py-1.5 bg-[#F3F6FF] border border-[#D7E2FF] rounded-full text-xs text-[#1F3B8A] hover:bg-[#EAF1FF]"
                    title={opt.query}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}

function UserBubble({ content }: { content: string }) {
  return (
    <div className="flex justify-end">
      <div className="bg-[#000099] text-white rounded-2xl rounded-br-none px-5 py-3 max-w-xl text-sm leading-relaxed">
        {content}
      </div>
    </div>
  );
}

// ─── Input bar ────────────────────────────────────────────────────────────────

function InputBar({ onSend, isLoading }: { onSend: (t: string) => void; isLoading: boolean }) {
  const [value, setValue] = useState("");
  const [, setTick] = useState(0);

  const { state: voiceState, audioLevel, startRecording, stopRecording, error: voiceError, clearError } =
    useVoiceRecorder({
      silenceThreshold: 0.02,
      silenceTimeout: 1500,
      onTranscript: (text) => onSend(text),
    });

  const canSend = value.trim().length > 0 && !isLoading;
  const showMic = value.trim().length === 0 && voiceState === "idle";
  const isRecording = voiceState === "recording";
  const isProcessing = voiceState === "processing";

  useEffect(() => {
    if (!isRecording) return;
    const id = setInterval(() => setTick((t) => t + 1), 100);
    return () => clearInterval(id);
  }, [isRecording]);

  const handleSend = useCallback(() => {
    if (!canSend) return;
    onSend(value.trim());
    setValue("");
  }, [canSend, onSend, value]);

  const handleKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); }
  };

  if (isRecording) {
    return (
      <div className="flex items-center gap-3 border-2 border-[#0078D4] rounded-2xl bg-[#F0F9FF] px-5 py-3">
        <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse flex-shrink-0" />
        <span className="text-[#4B5772] text-sm flex-shrink-0">Listening...</span>
        <WaveformVisualizer audioLevel={audioLevel} />
        <button onClick={stopRecording} className="ml-auto w-9 h-9 rounded-full bg-red-500 flex items-center justify-center flex-shrink-0">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="white"><rect x="6" y="6" width="12" height="12" rx="2" /></svg>
        </button>
      </div>
    );
  }

  if (isProcessing) {
    return (
      <div className="flex items-center border-2 border-[#E2EBF2] rounded-2xl bg-[#F5F8FC] px-5 py-3">
        <span className="text-[#9CA3AF] text-sm">Processing…</span>
      </div>
    );
  }

  return (
    <div>
      {voiceError && <p className="text-red-500 text-xs mb-1 px-1">{voiceError}</p>}
      <div className="flex items-center gap-3 border-2 border-[#E2EBF2] focus-within:border-[#000099] rounded-2xl bg-white px-5 py-3 transition-colors">
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKey}
          placeholder="Ask a follow-up question…"
          disabled={isLoading}
          className="flex-1 outline-none text-[#25304B] placeholder-[#7A85A0] text-sm bg-transparent"
        />
        {showMic ? (
          <button
            onClick={() => { clearError(); startRecording(); }}
            disabled={isLoading}
            className="text-[#6B7280] hover:text-[#000099] transition-colors disabled:opacity-40"
            title="Voice input"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" y1="19" x2="12" y2="23" /><line x1="8" y1="23" x2="16" y2="23" />
            </svg>
          </button>
        ) : (
          <button
            onClick={handleSend}
            disabled={!canSend}
            className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${canSend ? "bg-[#000099] hover:bg-[#0000cc]" : "bg-[#E2EBF2]"}`}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={canSend ? "white" : "#9CA3AF"} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Chat page inner (needs Suspense for useSearchParams) ─────────────────────

function ChatInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const initialQuery = searchParams.get("q") ?? "";

  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [redirectStatus, setRedirectStatus] = useState<string | null>(null);
  const sessionIdRef = useRef(generateSessionId());
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const hasSentInitialRef = useRef(false);
  const redirectedMessageIdRef = useRef<string | null>(null);

  const { isMuted, setMuted, play } = useTTSContext();

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  const sendMessage = useCallback(async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || isLoading) return;

    setRedirectStatus(null);
    setMessages((prev) => [...prev, { id: generateId(), role: "user", content: trimmed }]);
    setIsLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session_id: sessionIdRef.current, message: trimmed }),
      });
      const data = await res.json();
      const reply = normalizeAssistantText(data?.response ?? data?.error ?? "Sorry, something went wrong.");
      const suggestedOptions = Array.isArray(data?.suggested_options)
        ? (data.suggested_options as SuggestedChatOption[]).filter((x) => x && typeof x.label === "string" && typeof x.query === "string")
        : [];
      const assistantMsg: Message = { id: generateId(), role: "assistant", content: reply, suggestedOptions };
      setMessages((prev) => [...prev, assistantMsg]);
      const assistantFacts = extractAssistantFacts(reply);
      const queryFacts = extractAssistantFacts(trimmed);
      const facts = mergeFacts(assistantFacts, queryFacts);
      const rawFlightResults = data?.flight_results;
      const flightResults = rawFlightResults && typeof rawFlightResults === "object"
        ? (rawFlightResults as FlightResultsPayload)
        : null;
      if (flightResults) {
        sessionStorage.setItem(FLIGHT_RESULTS_CONTEXT_KEY, JSON.stringify(flightResults));
      }

      const flightsQuery = toFlightsQueryParams(facts, trimmed, reply) || toFlightsQueryParamsFromResults(flightResults, trimmed);

      const redirectToFlights = async () => {
        if (!flightsQuery) return;
        if (redirectedMessageIdRef.current === assistantMsg.id) return;
        redirectedMessageIdRef.current = assistantMsg.id;
        setRedirectStatus("Redirecting to flight results...");
        await new Promise((resolve) => setTimeout(resolve, 350));
        router.push(`/flights?${flightsQuery}`);
      };

      // Redirect must not depend on mute state; only audio playback does.
      if (flightsQuery) {
        router.prefetch(`/flights?${flightsQuery}`);
        setRedirectStatus(isMuted ? "Flight details found. Opening results..." : "Playing audio summary. Redirecting to results next...");
      }

      const playback = isMuted ? Promise.resolve() : play(reply, assistantMsg.id);
      void playback.then(redirectToFlights);
    } catch {
      setRedirectStatus(null);
      setMessages((prev) => [...prev, { id: generateId(), role: "assistant", content: "Couldn't connect to the assistant. Please try again." }]);
    } finally {
      setIsLoading(false);
    }
  }, [isLoading, isMuted, play, router]);

  // Auto-send the initial query from the search bar
  useEffect(() => {
    if (hasSentInitialRef.current || !initialQuery) return;
    hasSentInitialRef.current = true;
    sendMessage(initialQuery);
  }, [initialQuery, sendMessage]);

  return (
    <div className="min-h-screen bg-[#F5F8FC] flex flex-col">
      {/* Top nav */}
      <header className="sticky top-0 z-50 bg-white border-b border-[#E2EBF2] shadow-sm">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between">
          <button onClick={() => router.push("/")} className="flex items-center gap-2 text-[#4B5772] hover:text-[#000099] transition-colors">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="19" y1="12" x2="5" y2="12" /><polyline points="12 19 5 12 12 5" />
            </svg>
            <Image src="/assets/home/indigo-logo.svg" alt="IndiGo" width={100} height={32} priority />
          </button>
          <div className="flex items-center gap-3">
            <img src="/assets/chat/6E Skai Logo.png" alt="Skai" className="h-8 w-8 rounded-full" />
            <span className="font-semibold text-[#25304B] text-base">6E Skai</span>
            <span className="text-xs bg-[#EAF8FF] text-[#000099] px-2 py-0.5 rounded-full font-medium">AI Assistant</span>
          </div>
          <button
            onClick={() => setMuted(!isMuted)}
            className="text-[#6B7280] hover:text-[#000099] transition-colors"
            title={isMuted ? "Unmute" : "Mute"}
          >
            {isMuted ? (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <line x1="23" y1="9" x2="17" y2="15" /><line x1="17" y1="9" x2="23" y2="15" />
              </svg>
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07" /><path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
              </svg>
            )}
          </button>
        </div>
      </header>

      {/* Messages area */}
      <main className="flex-1 max-w-3xl w-full mx-auto px-4 py-8 flex flex-col gap-5">
        {redirectStatus && (
          <div className="sticky top-2 z-20 rounded-xl border border-[#CFE1FF] bg-[#EEF4FF] px-3 py-2 text-xs text-[#123A8A] shadow-sm">
            {redirectStatus}
          </div>
        )}

        {/* Welcome state */}
        {messages.length === 0 && !isLoading && (
          <div className="flex flex-col items-center justify-center flex-1 gap-4 text-center py-20">
            <img src="/assets/chat/6E Skai Logo.png" alt="Skai" className="h-16 w-16 rounded-full shadow-md" />
            <h1 className="text-2xl font-bold text-[#25304B]">Hi, I'm 6E Skai</h1>
            <p className="text-[#4B5772] text-base max-w-md">Your IndiGo AI travel assistant. Ask me about flights, fares, trending destinations, or anything travel-related.</p>
            <div className="flex flex-wrap gap-2 justify-center mt-2">
              {["I want to explore destinations", "Cheapest flight from Delhi", "Fly to Goa this weekend", "Where should I travel in July?"].map((s) => (
                <button
                  key={s}
                  onClick={() => sendMessage(s)}
                  className="px-4 py-2 bg-white border border-[#E2EBF2] rounded-full text-sm text-[#000099] hover:bg-[#EAF8FF] hover:border-[#000099] transition-colors shadow-sm"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg) =>
          msg.role === "assistant" ? (
            <AssistantBubble key={msg.id} message={msg} onOptionClick={(q) => void sendMessage(q)} />
          ) : (
            <UserBubble key={msg.id} content={msg.content} />
          )
        )}
        {isLoading && <AssistantBubble isLoading />}
        <div ref={messagesEndRef} />
      </main>

      {/* Input bar - sticky bottom */}
      <div className="sticky bottom-0 bg-[#F5F8FC] border-t border-[#E2EBF2] py-4">
        <div className="max-w-3xl mx-auto px-4">
          <InputBar onSend={sendMessage} isLoading={isLoading} />
          <p className="text-center text-xs text-[#9CA3AF] mt-2">Powered by IndiGo AI · 6E Skai</p>
        </div>
      </div>
    </div>
  );
}

// ─── Page export ──────────────────────────────────────────────────────────────

export default function ChatPage() {
  return (
    <TTSProvider>
      <Suspense>
        <ChatInner />
      </Suspense>
    </TTSProvider>
  );
}
