"use client";

import Image from "next/image";
import { useState, KeyboardEvent, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { useVoiceRecorder } from "@/hooks/useVoiceRecorder";
import { WaveformVisualizer } from "@/components/WaveformVisualizer";
import {
  extractAssistantFacts,
  FLIGHT_CHAT_CONTEXT_KEY,
  FLIGHT_RESULTS_CONTEXT_KEY,
  FlightResultsPayload,
  generateSessionId,
  mergeFacts,
  normalizeAssistantText,
  SuggestedChatOption,
  toFlightsQueryParams,
} from "@/lib/flightAssistant";

const A = "/assets/home";

// ─── Header ──────────────────────────────────────────────────────────────────
function TravelUpdateBar() {
  return (
    <div className="w-full bg-white border-b border-[#E2EBF2]">
      <div className="flex items-center justify-center gap-2 py-3 px-4 text-center">
        <Image src={`${A}/icon-notification.svg`} alt="" width={24} height={24} />
        <p className="text-[#25304B] text-sm md:text-base">
          Important Travel Update: Due to evolving airspace restrictions around Iran and Middle
          East, flights are impacted. Check your flight status{" "}
          <a href="#" className="font-semibold underline underline-offset-2">
            here
          </a>
          .
        </p>
      </div>
    </div>
  );
}

function GlobalNav() {
  const menu = ["Book", "Trips", "IndiGo BluChip", "6EPick", "Support"];
  return (
    <header className="sticky top-0 z-50 w-full bg-white/80 backdrop-blur-md border-b-4 border-[#EAF8FF] shadow-sm">
      <div className="max-w-[1280px] mx-auto px-6 flex items-center justify-between h-[72px]">
        <Image src={`${A}/indigo-logo.svg`} alt="IndiGo" width={133} height={40} priority />

        <nav className="hidden md:flex items-center gap-8">
          {menu.map((item) => (
            <a
              key={item}
              href="#"
              className="flex items-center gap-1 text-[#25304B] text-base font-medium hover:text-[#000099] transition-colors"
            >
              {item}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2 cursor-pointer">
          <div className="w-9 h-9 rounded-full bg-[#000099] text-white flex items-center justify-center text-sm font-semibold">
            IV
          </div>
          <span className="hidden md:block text-[#25304B] text-sm font-medium">Ishika Verma</span>
          <Image src={`${A}/icon-chevron-down.svg`} alt="" width={20} height={20} />
        </div>
      </div>
    </header>
  );
}

// ─── Hero search ─────────────────────────────────────────────────────────────
const heroTabs = [
  { label: "Flights", icon: "icon-airplane.svg" },
  { label: "Hotels", icon: "icon-hotel.svg" },
  { label: "Cabs", icon: "icon-cabs.svg" },
  { label: "Sightseeing", icon: "icon-sightseeing.svg" },
  { label: "More", icon: "icon-direction-ne.svg" },
];

const recentCards = [
  { type: "Flight", lines: ["DEL", "-", "BLR"], meta: ["May 23", "2 PAX"], metaIcons: ["icon-calendar.svg", "icon-profile.svg"] },
  { type: "Sightseeing", lines: ["Food Walk"], meta: ["July 23 - Delhi", "1 PAX"], metaIcons: ["icon-calendar.svg", "icon-profile.svg"] },
  { type: "Cab", lines: ["BOM - T2"], meta: ["Aug 25", "Sedan - 4 seater"], metaIcons: ["icon-calendar.svg", "icon-profile.svg"] },
];

const utilityCards = [
  { title: "Flight Status", subtitle: "Check your flight status", gradient: false },
  { title: "Compensation", subtitle: "Here for you, every step ahead.", gradient: false },
  { title: "Dubai", subtitle: "Starting at ₹24,999", note: "International", gradient: true },
  { title: "Save more on App", subtitle: "Download the IndiGo app", app: true, gradient: false },
];

function HeroSearch() {
  const [activeTab, setActiveTab] = useState("Flights");
  const [query, setQuery] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const router = useRouter();
  const sessionIdRef = useRef(generateSessionId());

  const {
    state: voiceState,
    audioLevel,
    startRecording,
    stopRecording,
    error: voiceError,
    clearError,
  } = useVoiceRecorder({
    silenceThreshold: 0.02,
    silenceTimeout: 1400,
    onTranscript: (text) => {
      setQuery(text);
      void handleSearch(text);
    },
  });

  const handleSearch = useCallback(
    async (value?: string) => {
      const q = (value ?? query).trim();
      if (!q || isSubmitting) return;

      setSearchError(null);
      setIsSubmitting(true);

      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            session_id: sessionIdRef.current,
            message: q,
          }),
        });

        const data = await response.json();
        const assistantReply = normalizeAssistantText(data?.response ?? data?.error ?? "Sorry, something went wrong.");
        const suggestedOptions = Array.isArray(data?.suggested_options)
          ? (data.suggested_options as SuggestedChatOption[]).filter((x) => x && typeof x.label === "string" && typeof x.query === "string")
          : [];
        const assistantFacts = extractAssistantFacts(assistantReply);
        const queryFacts = extractAssistantFacts(q);
        const facts = mergeFacts(assistantFacts, queryFacts);

        const flightsQuery =
          toFlightsQueryParams(facts, q, assistantReply) ||
          new URLSearchParams({
            origin: "DEL",
            destination: "BOM",
            date: new Date().toISOString().slice(0, 10),
            fare: "₹--",
            q,
          }).toString();

        sessionStorage.setItem(
          FLIGHT_CHAT_CONTEXT_KEY,
          JSON.stringify({
            sessionId: sessionIdRef.current,
            userMessage: q,
            assistantMessage: assistantReply,
            suggestedOptions,
            createdAt: Date.now(),
          })
        );

        const rawFlightResults = data?.flight_results;
        const flightResults = rawFlightResults && typeof rawFlightResults === "object"
          ? (rawFlightResults as FlightResultsPayload)
          : null;
        if (flightResults) {
          sessionStorage.setItem(FLIGHT_RESULTS_CONTEXT_KEY, JSON.stringify(flightResults));
        }

        router.push(`/flights?${flightsQuery}`);
      } catch {
        setSearchError("Unable to reach the assistant right now. Please try again.");
        router.push(`/chat?q=${encodeURIComponent(q)}`);
      } finally {
        setIsSubmitting(false);
      }
    },
    [isSubmitting, query, router]
  );

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void handleSearch();
    }
  };

  const isRecording = voiceState === "recording";
  const isVoiceProcessing = voiceState === "processing";
  const showMicProcessing = isVoiceProcessing || isSubmitting;
  const hasInlineError = Boolean(searchError || voiceError);

  return (
    <section className="relative bg-gradient-to-b from-[#EAF8FF] via-[#F5F8FC] to-white pb-10">
      {/* Anchor tabs */}
      <div className="max-w-[1280px] mx-auto px-6 pt-6">
        <div className="flex gap-2 overflow-x-auto">
          {heroTabs.map((tab) => (
            <button
              key={tab.label}
              onClick={() => setActiveTab(tab.label)}
              className={`flex items-center gap-2 px-5 py-3 rounded-t-xl whitespace-nowrap transition-colors ${
                activeTab === tab.label
                  ? "bg-white text-[#000099] font-semibold shadow-sm"
                  : "text-[#4B5772] hover:text-[#000099]"
              }`}
            >
              <Image src={`${A}/${tab.icon}`} alt="" width={20} height={20} />
              <span className="text-sm">{tab.label}</span>
            </button>
          ))}
        </div>

        {/* Search bar */}
        <div className="bg-white rounded-2xl rounded-tl-none shadow-[0px_0px_24px_0px_rgba(76,93,158,0.12)] p-4 flex flex-col gap-4">
          <div className="flex flex-col lg:flex-row items-stretch gap-3">
            <div className="flex-1 flex items-center gap-3 border border-[#E2EBF2] rounded-xl px-4 py-3">
              <Image src={`${A}/icon-departure.svg`} alt="" width={24} height={24} />
              {isRecording ? (
                <div className="flex items-center gap-3 w-full">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
                  <span className="text-sm text-[#4B5772]">Listening...</span>
                  <WaveformVisualizer audioLevel={audioLevel} />
                </div>
              ) : (
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Where will you IndiGo Today?"
                  disabled={isSubmitting}
                  className="flex-1 outline-none text-[#25304B] placeholder-[#7A85A0] text-base bg-transparent"
                />
              )}
              {isRecording ? (
                <button
                  onClick={stopRecording}
                  className="w-9 h-9 rounded-full bg-red-500 text-white text-xs font-semibold"
                  title="Stop recording"
                >
                  Stop
                </button>
              ) : (
                <button
                  onClick={() => {
                    clearError();
                    startRecording();
                  }}
                  disabled={isSubmitting || isVoiceProcessing}
                  className="text-[#6B7280] hover:text-[#000099] transition-colors disabled:opacity-40"
                  title="Speak your query"
                >
                  {showMicProcessing ? (
                    <span className="inline-flex items-center justify-center w-8 h-8 rounded-full border border-[#D7E2FF] bg-[#F3F6FF] gap-1">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#000099] animate-bounce [animation-delay:0ms]" />
                      <span className="h-1.5 w-1.5 rounded-full bg-[#000099] animate-bounce [animation-delay:120ms]" />
                      <span className="h-1.5 w-1.5 rounded-full bg-[#000099] animate-bounce [animation-delay:240ms]" />
                    </span>
                  ) : (
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                      <line x1="12" y1="19" x2="12" y2="23" />
                      <line x1="8" y1="23" x2="16" y2="23" />
                    </svg>
                  )}
                </button>
              )}
            </div>
            <div className="flex gap-3">
              {["Check-In", "My Trips"].map((b) => (
                <button
                  key={b}
                  className="flex items-center gap-2 px-5 py-3 rounded-xl border border-[#D1EFFF] bg-[#EAF8FF] text-[#000099] text-sm font-medium hover:bg-[#D1EFFF] transition-colors whitespace-nowrap"
                >
                  {b}
                </button>
              ))}
              <button
                onClick={() => void handleSearch()}
                disabled={isSubmitting}
                className="flex items-center gap-2 px-5 py-3 rounded-xl border border-[#000099] bg-[#000099] text-white text-sm font-medium hover:bg-[#0000cc] transition-colors whitespace-nowrap disabled:opacity-70 disabled:cursor-not-allowed"
              >
                AI Search
              </button>
            </div>
          </div>

          {hasInlineError && !isSubmitting && (
            <p className="text-xs text-[#B42318] px-1">{searchError || voiceError}</p>
          )}
        </div>
      </div>

      {/* You might need this */}
      <div className="max-w-[1280px] mx-auto px-6 mt-6">
        <div className="flex items-center justify-between mb-3">
          <p className="text-[#25304B] font-semibold">You might need this</p>
          <a href="#" className="flex items-center gap-1 text-[#000099] text-sm underline underline-offset-2">
            <Image src={`${A}/icon-note.svg`} alt="" width={16} height={16} />
            Tariff Sheet
          </a>
        </div>

        {/* Recent / utility cards row */}
        <div className="flex gap-4 overflow-x-auto pb-2">
          {recentCards.map((c) => (
            <div
              key={c.type}
              className="flex-shrink-0 w-[280px] bg-white rounded-2xl border border-[#E2EBF2] p-4 shadow-[0px_0px_12px_0px_rgba(76,93,158,0.08)]"
            >
              <p className="text-[#7A85A0] text-xs uppercase tracking-wide mb-2">{c.type}</p>
              <div className="flex items-center gap-2 mb-3">
                {c.lines.map((l, i) => (
                  <span key={i} className="text-[#25304B] text-lg font-semibold">
                    {l}
                  </span>
                ))}
              </div>
              <div className="flex items-center gap-4">
                {c.meta.map((m, i) => (
                  <span key={i} className="flex items-center gap-1 text-[#4B5772] text-sm">
                    <Image src={`${A}/${c.metaIcons[i]}`} alt="" width={16} height={16} />
                    {m}
                  </span>
                ))}
              </div>
            </div>
          ))}

          {utilityCards.map((c) => (
            <div
              key={c.title}
              className={`flex-shrink-0 w-[280px] rounded-2xl p-4 border ${
                c.gradient
                  ? "text-white border-transparent bg-[linear-gradient(135deg,#000099_0%,#00AEE5_100%)]"
                  : "bg-white border-[#E2EBF2] shadow-[0px_0px_12px_0px_rgba(76,93,158,0.08)]"
              }`}
            >
              <div className="flex items-center justify-between">
                <div>
                  <p className={`font-semibold text-base ${c.gradient ? "text-white" : "text-[#25304B]"}`}>
                    {c.title}
                  </p>
                  <p className={`text-sm mt-1 ${c.gradient ? "text-white/80" : "text-[#4B5772]"}`}>
                    {c.subtitle}
                  </p>
                  {c.note && (
                    <span className="mt-2 inline-block text-xs bg-white/20 text-white px-2 py-0.5 rounded-full">
                      {c.note}
                    </span>
                  )}
                </div>
                {c.app && <Image src={`${A}/save-app.png`} alt="" width={40} height={40} />}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

// ─── Offers ──────────────────────────────────────────────────────────────────
const stretchFeatures = [
  "Priority check-in",
  "Reserved cabin baggage space",
  "More comfort, more private",
  "Chef-packed meals",
];

const studentStats = [
  { value: "10Kg", label: "Additional baggage" },
  { value: "Zero", label: "Charge on flight change" },
  { value: "10%", label: "off on all flights" },
];

function OffersSection() {
  return (
    <section className="max-w-[1280px] mx-auto px-6 mt-14">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-[#25304B] text-3xl md:text-4xl font-bold font-bauhaus">Offers</h2>
        <a
          href="#"
          className="flex items-center gap-1 text-[#000099] text-sm font-semibold underline underline-offset-2"
        >
          View All Offers
          <Image src={`${A}/icon-arrow-right.svg`} alt="" width={20} height={20} />
        </a>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* IndiGoStretch — large banner */}
        <div className="lg:col-span-2 relative rounded-2xl overflow-hidden min-h-[280px] flex">
          <Image
            src={`${A}/offer-stretch.png`}
            alt="IndiGoStretch"
            fill
            className="object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[rgba(21,32,95,0.85)] via-[rgba(21,32,95,0.5)] to-transparent" />
          <div className="relative z-10 p-8 flex flex-col justify-center max-w-[60%]">
            <h3 className="text-white text-2xl font-bold mb-2">Not business as usual</h3>
            <p className="text-white/90 text-base mb-4">
              Welcome to IndiGoStretch – a business cabin like no other.
            </p>
            <div className="grid grid-cols-2 gap-x-6 gap-y-2 mb-5">
              {stretchFeatures.map((f) => (
                <span key={f} className="text-white/80 text-sm flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#00AEE5]" />
                  {f}
                </span>
              ))}
            </div>
            <button className="self-start bg-white text-[#000099] font-semibold px-6 py-2.5 rounded-full text-sm hover:bg-[#EAF8FF] transition-colors">
              Explore IndiGoStretch
            </button>
          </div>
        </div>

        {/* Hotels on IndiGo */}
        <div className="relative rounded-2xl overflow-hidden min-h-[280px] flex">
          <Image src={`${A}/offer-hotels.png`} alt="Hotels on IndiGo" fill className="object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-[rgba(0,0,153,0.85)] via-[rgba(0,0,153,0.3)] to-transparent" />
          <div className="relative z-10 p-6 flex flex-col justify-end">
            <h3 className="text-white text-xl font-bold mb-1">Hotels on IndiGo</h3>
            <p className="text-white/90 text-sm mb-4">
              Earn IndiGo Bluchips on Hotels and redeem for flights.
            </p>
            <button className="self-start bg-white/20 backdrop-blur-sm text-white font-medium px-5 py-2 rounded-full text-sm hover:bg-white/30 transition-colors">
              Book Now
            </button>
          </div>
        </div>

        {/* Student Special */}
        <div className="lg:col-span-2 rounded-2xl bg-gradient-to-br from-[#000099] to-[#0099FA] p-7 flex flex-col justify-between text-white min-h-[220px]">
          <div>
            <h3 className="text-2xl font-bold mb-2">Student Special</h3>
            <p className="text-white/85 text-sm max-w-[70%]">
              Get discounts on fares and extra baggage allowance when you book with your Student ID
            </p>
          </div>
          <div className="flex flex-wrap gap-8 mt-5">
            {studentStats.map((s) => (
              <div key={s.label}>
                <p className="text-3xl font-bold">{s.value}</p>
                <p className="text-white/75 text-sm">{s.label}</p>
              </div>
            ))}
            <button className="self-end ml-auto bg-white text-[#000099] font-semibold px-6 py-2.5 rounded-full text-sm hover:bg-[#EAF8FF] transition-colors">
              Know More
            </button>
          </div>
        </div>

        {/* SBI promo card */}
        <div className="rounded-2xl bg-white border border-[#E2EBF2] p-6 flex flex-col justify-between min-h-[220px] shadow-[0px_0px_12px_0px_rgba(76,93,158,0.08)]">
          <div>
            <span className="inline-block text-xs font-semibold text-[#209326] bg-[#F0FFF6] px-3 py-1 rounded-full mb-3">
              Exclusive Promo
            </span>
            <h3 className="text-[#25304B] text-xl font-semibold mb-1">Get ₹1,000 off on domestic flights</h3>
            <p className="text-[#4B5772] text-sm">Applicable on SBI credit cards</p>
          </div>
          <div className="flex items-center justify-between mt-4">
            <span className="flex items-center gap-2 bg-[#EAF8FF] text-[#000099] text-sm font-semibold px-4 py-2 rounded-full">
              <Image src={`${A}/icon-baggage-tag.svg`} alt="" width={20} height={20} />
              SBI10
            </span>
            <Image src={`${A}/offer-sbi-card.png`} alt="SBI card" width={64} height={42} className="rounded" />
          </div>
        </div>
      </div>
    </section>
  );
}

// ─── Beyond flights ──────────────────────────────────────────────────────────
const beyondPicks = [
  { title: "Hotels", subtitle: "Come for flights stay with IndiGo", icon: "icon-hotel.svg" },
  { title: "Sightseeing", subtitle: "Explore hidden gems with IndiGo's trust", icon: "icon-sightseeing.svg" },
  { title: "Cabs", subtitle: "Last mile travel companionship", icon: "icon-cabs.svg" },
  { title: "Experiences", subtitle: "Carry life-long memories with us", icon: "icon-experiences.svg" },
  { title: "IndiGo gift vouchers", subtitle: "Gift IndiGo to your loved ones", icon: "icon-vouchers.svg" },
];

function BeyondFlights() {
  return (
    <section className="max-w-[1280px] mx-auto px-6 mt-14">
      <div className="flex items-end justify-between mb-6">
        <div>
          <h2 className="text-[#25304B] text-3xl md:text-4xl font-bold font-bauhaus">
            IndiGo beyond the flights
          </h2>
          <p className="text-[#4B5772] text-base mt-1">Powered by our trusted partners</p>
        </div>
        <a
          href="#"
          className="flex items-center gap-1 text-[#000099] text-sm font-semibold underline underline-offset-2"
        >
          More 6EPicks
          <Image src={`${A}/icon-arrow-right.svg`} alt="" width={20} height={20} />
        </a>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        {beyondPicks.map((p) => (
          <div
            key={p.title}
            className="bg-white rounded-2xl border border-[#E2EBF2] p-5 hover:shadow-md transition-shadow cursor-pointer"
          >
            <div className="w-12 h-12 rounded-xl bg-[#EAF8FF] flex items-center justify-center mb-3">
              <Image src={`${A}/${p.icon}`} alt="" width={28} height={28} />
            </div>
            <h3 className="text-[#000099] font-semibold text-lg mb-1">{p.title}</h3>
            <p className="text-[#4B5772] text-sm leading-snug">{p.subtitle}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

// ─── Slider (IndiGoal community) ─────────────────────────────────────────────
function CommunitySlider() {
  return (
    <section className="max-w-[1280px] mx-auto px-6 mt-14">
      <div className="relative rounded-3xl overflow-hidden min-h-[300px] flex items-center">
        <Image src={`${A}/slider-bg.png`} alt="" fill className="object-cover" />
        <div className="absolute inset-0 bg-gradient-to-r from-[rgba(0,0,153,0.8)] to-[rgba(0,174,229,0.3)]" />
        <div className="relative z-10 p-10 max-w-[55%]">
          <Image src={`${A}/slider-logo.png`} alt="IndiGoal" width={200} height={40} className="mb-4 h-10 w-auto object-contain" />
          <h3 className="text-white text-3xl font-bold mb-3 font-bauhaus leading-tight">
            Explore the World through the lens of our Community
          </h3>
          <p className="text-white/85 text-base mb-6 max-w-[80%]">
            The world belongs to those who can capture its beauty. All you need is a camera. Keep it
            real, tell us your story. Join the community.
          </p>
          <button className="bg-white text-[#000099] font-semibold px-7 py-3 rounded-full text-sm hover:bg-[#EAF8FF] transition-colors">
            Explore now
          </button>
        </div>
      </div>
    </section>
  );
}

// ─── One Click Away ──────────────────────────────────────────────────────────
const destinations = [
  { name: "Dubai", image: "dest-dubai.png", price: "₹18,999", strike: "₹24,999" },
  { name: "Singapore", image: "dest-singapore.png", price: "₹19,499" },
  { name: "Bali, Indonesia", image: "dest-bali.png", price: "₹21,999" },
  { name: "Bangkok", image: "dest-bangkok.png", price: "₹15,999" },
  { name: "New Zealand", image: "dest-newzealand.png", price: "₹23,199", strike: "₹29,999" },
];

function OneClickAway() {
  const [filter, setFilter] = useState<"Domestic" | "International">("International");
  return (
    <section className="max-w-[1280px] mx-auto px-6 mt-14">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
        <div>
          <h2 className="text-[#25304B] text-3xl md:text-4xl font-bold font-bauhaus">One Click Away</h2>
          <p className="text-[#4B5772] text-base mt-1">
            Discover destinations that match your travel mood - just one click away
          </p>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-sm text-[#4B5772]">
            From: <span className="font-semibold text-[#25304B]">DEL, Delhi</span>
          </span>
          <div className="flex gap-1 bg-[#EAF8FF] rounded-full p-1">
            {(["Domestic", "International"] as const).map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`px-4 py-1.5 rounded-full text-sm font-medium transition-colors ${
                  filter === f ? "bg-[#000099] text-white" : "text-[#4B5772]"
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex gap-4 overflow-x-auto pb-3">
        {destinations.map((d) => (
          <div
            key={d.name}
            className="relative flex-shrink-0 w-[330px] rounded-2xl overflow-hidden border border-[#d7e6f3] shadow-[0px_8px_20px_rgba(76,93,158,0.12)] hover:shadow-[0px_14px_28px_rgba(76,93,158,0.2)] transition-shadow cursor-pointer group bg-white"
          >
            <div className="absolute inset-y-0 right-0 w-[44%]">
              <Image
                src={`${A}/${d.image}`}
                alt={d.name}
                fill
                className="object-cover group-hover:scale-105 transition-transform duration-300"
              />
              <div className="absolute inset-0 bg-gradient-to-l from-[#07163255] via-[#07163233] to-transparent" />
            </div>

            <div className="relative min-h-[200px] p-4 pr-[46%] flex flex-col justify-between bg-gradient-to-br from-[#f6fbff] to-white">
              <div>
                <h3 className="text-[#1f3d67] text-xl font-semibold leading-tight">{d.name}</h3>
                <p className="text-[#6a7c99] text-xs mt-1">Curated flight deal</p>
              </div>

              <div className="text-right">
                <p className="text-[#7a8ca7] text-[11px]">Best fare this week</p>
                <div className="flex items-end justify-end gap-2">
                  <span className="text-[#0d4b91] text-xl font-bold">{d.price}</span>
                  {d.strike && <span className="text-[#8fa1ba] text-sm line-through">{d.strike}</span>}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="flex justify-end mt-2">
        <a href="#" className="flex items-center gap-1 text-[#000099] text-sm font-semibold underline underline-offset-2">
          Explore more
          <Image src={`${A}/icon-arrow-right.svg`} alt="" width={20} height={20} />
        </a>
      </div>
    </section>
  );
}

// ─── Latest Updates / Social ─────────────────────────────────────────────────
const socialPosts = [
  { image: "social-post1.png", handle: "@IndiGo6E", caption: "Capturing skies, one journey at a time." },
  { image: "social-post2.png", handle: "@IndiGo6E", caption: "New horizons, new destinations." },
  { image: "social-post3.png", handle: "@IndiGo6E", caption: "Where will you IndiGo next?" },
  { image: "social-post-video.png", handle: "@IndiGo6E", caption: "Behind the scenes with IndiGo." },
];

function SocialUpdates() {
  return (
    <section className="max-w-[1280px] mx-auto px-6 mt-14">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <h2 className="text-[#25304B] text-3xl md:text-4xl font-bold font-bauhaus">
            IndiGo on Social Media
          </h2>
          <span className="text-[#000099] font-semibold text-lg">@IndiGo6E</span>
        </div>
        <div className="flex gap-2">
          <button className="w-9 h-9 rounded-full border border-[#E2EBF2] flex items-center justify-center text-[#4B5772] rotate-180 hover:bg-[#EAF8FF]">
            <Image src={`${A}/icon-arrow-right.svg`} alt="prev" width={20} height={20} />
          </button>
          <button className="w-9 h-9 rounded-full border border-[#E2EBF2] flex items-center justify-center text-[#4B5772] hover:bg-[#EAF8FF]">
            <Image src={`${A}/icon-arrow-right.svg`} alt="next" width={20} height={20} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {socialPosts.map((p, i) => (
          <div
            key={i}
            className="rounded-2xl overflow-hidden border border-[#E2EBF2] bg-white shadow-[0px_0px_12px_0px_rgba(76,93,158,0.08)] hover:shadow-md transition-shadow cursor-pointer"
          >
            {/* user header */}
            <div className="flex items-center gap-2 p-3">
              <div className="w-8 h-8 rounded-full bg-[#000099] text-white flex items-center justify-center text-xs font-bold">
                6E
              </div>
              <span className="text-[#25304B] text-sm font-semibold">{p.handle}</span>
            </div>
            {/* 1:1 post */}
            <div className="relative aspect-square">
              <Image src={`${A}/${p.image}`} alt="" fill className="object-cover" />
            </div>
            {/* post info */}
            <div className="p-3">
              <Image src={`${A}/social-icons.svg`} alt="" width={20} height={20} className="mb-2" />
              <p className="text-[#4B5772] text-sm line-clamp-2">{p.caption}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

// ─── India by IndiGo ─────────────────────────────────────────────────────────
const indiaStats = [
  { value: "96", label: "Domestic Destinations" },
  { value: "45", label: "International Destinations" },
  { value: "850 Mn+", label: "Happy Customers" },
  { value: "400+", label: "Fleet Strong" },
];

function IndiaByIndiGo() {
  return (
    <section className="relative mt-16 overflow-hidden">
      <Image src={`${A}/india-bg.png`} alt="" fill className="object-cover" />
      <div className="absolute inset-0 bg-gradient-to-r from-white via-white/90 to-white/50" />
      <div className="relative z-10 max-w-[1280px] mx-auto px-6 py-14">
        <div className="flex flex-col lg:flex-row items-start gap-12">
          <div className="lg:w-1/3">
            <div className="flex items-baseline gap-1 flex-wrap">
              <span className="font-bold leading-none font-bauhaus text-[#0032A6] text-[72px]">
                India
              </span>
              <span className="font-bold font-bauhaus text-[#0032A6] text-[36px]">
                by
              </span>
              <span className="font-bold leading-none font-bauhaus text-[#0032A6] text-[72px]">
                IndiGo
              </span>
            </div>
          </div>
          <div className="lg:w-2/3 grid grid-cols-2 md:grid-cols-3 gap-8">
            <div className="col-span-2 md:col-span-1">
              <p className="text-[#0032A6] font-bold text-5xl font-bauhaus">2,200+</p>
              <p className="text-[#4B5772] text-base mt-1">daily flights</p>
            </div>
            {indiaStats.map((s) => (
              <div key={s.label}>
                <p className="text-[#0032A6] font-bold text-4xl font-bauhaus">{s.value}</p>
                <p className="text-[#7A85A0] text-sm mt-1">{s.label}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

// ─── Footer ──────────────────────────────────────────────────────────────────
const footerLinks: Record<string, string[]> = {
  COMPANY: [
    "About us",
    "IndiGo Green – ESG report",
    "6E Embrace - Diversity Equity & Inclusion",
    "IndiGoReach - Our CSR initiatives",
    "Board of Directors",
    "Leadership Team",
    "Investor Relations",
    "InterGlobe Enterprises",
    "RPWD - Equal Opportunity Policy",
    "Transgender Persons Policy",
    "HIV/AIDS workplace policy",
    "Seat/Aircraft information",
  ],
  SUPPORT: [
    "Plan B",
    "Special/Disability Assistance",
    "Medical Assistance",
    "Seat Select",
    "6E Eats",
    "Add-ons & Services",
    "Baggage",
    "Refund Claim",
    "Charter Services",
    "Hotels",
    "6Eskai",
    "IndiGo CarGo",
    "Tax exemption",
    "FAQ's",
  ],
  "QUICK LINKS": [
    "Tariff Sheet",
    "Developer Portal",
    "Offers",
    "Careers",
    "Advertise with us",
    "Sitemap",
    "Destination",
    "Blogs",
    "Terms and conditions",
    "Conditions of carriage",
    "Privacy policy",
    "Disclaimer",
    "International Travel Tips",
    "Web check-in advisory",
    "Purchase requirement",
    "Download app",
    "Flight status",
    "Codeshare Partners",
    "Domestic Partners",
    "Domestic Flights",
    "International Flights",
    "Passenger Charter",
  ],
  MEDIA: [
    "Press Release",
    "Our Awards",
    "Testimonials",
    "Hello 6E Magazine",
    "In-flight Entertainment",
    "Best Low Cost Airline-Asia",
    "Passenger Choice Awards",
    "Best Low Cost Airline-Central Asia",
  ],
};

function Footer() {
  return (
    <footer className="bg-[#1D5484] text-white mt-0">
      <div className="max-w-[1280px] mx-auto px-6 py-12">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-8 mb-10">
          {Object.entries(footerLinks).map(([cat, links]) => (
            <div key={cat}>
              <h4 className="text-white/60 font-semibold text-sm mb-4 tracking-wider">{cat}</h4>
              <ul className="space-y-2">
                {links.map((l) => (
                  <li key={l}>
                    <a href="#" className="text-white/90 text-sm hover:text-[#00AEE5] transition-colors">
                      {l}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        {/* App download + awards */}
        <div className="flex flex-col md:flex-row items-center justify-between gap-6 border-t border-white/10 pt-8">
          <div>
            <p className="text-white font-semibold text-lg mb-1">Where will you IndiGo today?</p>
            <p className="text-white/70 text-sm">Available in iOS / Android</p>
          </div>
          <div className="flex items-center gap-4">
            {["award-badge1.png", "award-badge2.png", "award-badge3.png"].map((b) => (
              <Image key={b} src={`${A}/${b}`} alt="award" width={52} height={50} />
            ))}
          </div>
          <Image src={`${A}/social-icons.svg`} alt="social" width={120} height={20} className="h-5 w-auto" />
        </div>

        {/* Bottom bar */}
        <div className="flex flex-col md:flex-row justify-between items-center gap-4 border-t border-white/10 pt-6 mt-8">
          <Image src={`${A}/footer-logo.svg`} alt="IndiGo" width={48} height={48} />
          <div className="flex flex-wrap gap-4 justify-center">
            {["Site map", "Privacy Policy", "Terms & conditions", "Cookie Policy", "Cyber security", "Disclaimer"].map(
              (l) => (
                <a key={l} href="#" className="text-white/60 text-xs hover:text-white transition-colors">
                  {l}
                </a>
              )
            )}
          </div>
          <div className="text-center md:text-right">
            <p className="text-white font-semibold text-sm">1800-9263-7733 / 1800-6358-7669</p>
            <p className="text-white/60 text-xs">Call us on our toll free number for any queries</p>
          </div>
        </div>
        <p className="text-white/50 text-xs text-center mt-6">
          Ⓒ Copyright 2024 IndiGo. All rights reserved.
        </p>
      </div>
    </footer>
  );
}

// ─── Page ────────────────────────────────────────────────────────────────────
export default function HomePage() {
  return (
    <div className="min-h-screen bg-white font-poppins">
      <TravelUpdateBar />
      <GlobalNav />
      <HeroSearch />
      <OffersSection />
      <BeyondFlights />
      <CommunitySlider />
      <OneClickAway />
      <SocialUpdates />
      <IndiaByIndiGo />
      <Footer />
    </div>
  );
}