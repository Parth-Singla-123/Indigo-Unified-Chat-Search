"use client";

import { KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { Markdown } from "@copilotkit/react-ui";
import { useVoiceRecorder } from "@/hooks/useVoiceRecorder";
import { WaveformVisualizer } from "@/components/WaveformVisualizer";
import { useTTS } from "@/hooks/useTTS";
import {
  AssistantFacts,
  extractAssistantFacts,
  FlightChatContext,
  FlightResultsPayload,
  SuggestedChatOption,
  generateId,
  generateSessionId,
  mergeFacts,
  normalizeAssistantText,
  toFlightsQueryParams,
  toFlightsQueryParamsFromResults,
} from "@/lib/flightAssistant";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  suggestedOptions?: SuggestedChatOption[];
}

interface FlightsChatOverlayProps {
  open: boolean;
  context: FlightChatContext | null;
  defaultFacts?: AssistantFacts;
  onFlightsQueryUpdate?: (queryString: string, flightResults?: FlightResultsPayload | null) => void;
  onClose: () => void;
  onOpen: () => void;
}

function AssistantBubble({ message, isLoading, onOptionClick }: { message?: Message; isLoading?: boolean; onOptionClick?: (query: string) => void }) {
  const normalized = message ? normalizeAssistantText(message.content) : "";
  const facts = message ? extractAssistantFacts(message.content) : {};

  return (
    <div className="flex gap-2 items-start">
      <img
        src="/assets/chat/6E Skai Logo.png"
        alt="Skai"
        className="h-6 w-6 rounded-full flex-shrink-0 mt-0.5"
      />
      <div className="bg-white border border-[#E2EBF2] rounded-xl rounded-tl-none px-2.5 py-2 shadow-sm text-[#25304B] text-[10px] leading-relaxed space-y-1.5 w-full">
        {isLoading ? (
          <span className="text-[#9CA3AF] flex items-center gap-2">
            <span className="inline-flex gap-1">
              <span className="w-1.5 h-1.5 bg-[#000099] rounded-full animate-bounce [animation-delay:0ms]" />
              <span className="w-1.5 h-1.5 bg-[#000099] rounded-full animate-bounce [animation-delay:150ms]" />
              <span className="w-1.5 h-1.5 bg-[#000099] rounded-full animate-bounce [animation-delay:300ms]" />
            </span>
          </span>
        ) : message ? (
          <>
            {(facts.route || facts.date || facts.fare) && (
              <div className="flex flex-wrap gap-1.5">
                {facts.route && (
                  <span className="text-[10px] font-medium bg-[#F3F6FF] text-[#1F3B8A] px-1.5 py-0.5 rounded-full border border-[#D7E2FF]">
                    Route: {facts.route}
                  </span>
                )}
                {facts.date && (
                  <span className="text-[10px] font-medium bg-[#F2FBF7] text-[#166A4D] px-1.5 py-0.5 rounded-full border border-[#CBF0DE]">
                    Date: {facts.date}
                  </span>
                )}
                {facts.fare && (
                  <span className="text-[10px] font-medium bg-[#FFF8EE] text-[#8A4B00] px-1.5 py-0.5 rounded-full border border-[#FFE2BC]">
                    Fare: {facts.fare}
                  </span>
                )}
              </div>
            )}
            <Markdown content={normalized} />
            {Array.isArray(message.suggestedOptions) && message.suggestedOptions.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {message.suggestedOptions.slice(0, 4).map((opt, idx) => (
                  <button
                    key={`${message.id}-opt-${idx}`}
                    onClick={() => onOptionClick?.(opt.query)}
                    className="text-[10px] px-2 py-1 rounded-full border border-[#D7E2FF] bg-[#F3F6FF] text-[#1F3B8A] hover:bg-[#EAF1FF]"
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
      <div className="bg-[#000099] text-white rounded-xl rounded-br-none px-2.5 py-2 max-w-[94%] text-sm leading-relaxed">
        {content}
      </div>
    </div>
  );
}

function SoundToggleIcon({ muted }: { muted: boolean }) {
  if (muted) {
    return (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
        <line x1="22" y1="9" x2="16" y2="15" />
        <line x1="16" y1="9" x2="22" y2="15" />
      </svg>
    );
  }

  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </svg>
  );
}

function OverlayInput({ onSend, isLoading }: { onSend: (text: string) => void; isLoading: boolean }) {
  const [value, setValue] = useState("");
  const [, setTick] = useState(0);
  const [hasStartedRecording, setHasStartedRecording] = useState(false);

  const {
    state: voiceState,
    audioLevel,
    startRecording,
    stopRecording,
    error: voiceError,
    clearError,
  } = useVoiceRecorder({
    silenceThreshold: 0.02,
    silenceTimeout: 1500,
    onTranscript: (text) => onSend(text),
  });

  const isRecording = voiceState === "recording";
  const isProcessing = voiceState === "processing";
  const showProcessing = isProcessing && hasStartedRecording;
  const canSend = value.trim().length > 0 && !isLoading;
  const showMic = value.trim().length === 0 && !isLoading;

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

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  if (isRecording) {
    return (
      <div className="flex items-center gap-2 border-2 border-[#0078D4] rounded-xl bg-[#F0F9FF] px-2.5 py-1.5">
        <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
        <span className="text-[#4B5772] text-sm">Listening...</span>
        <WaveformVisualizer audioLevel={audioLevel} />
        <button onClick={stopRecording} className="ml-auto w-7 h-7 rounded-full bg-red-500 text-white text-xs">
          Stop
        </button>
      </div>
    );
  }

  if (showProcessing) {
    return (
      <div className="flex items-center border-2 border-[#E2EBF2] rounded-xl bg-[#F5F8FC] px-3 py-2">
        <span className="text-[#9CA3AF] text-sm">Processing…</span>
      </div>
    );
  }

  return (
    <div>
      {voiceError && <p className="text-red-500 text-sm mb-1">{voiceError}</p>}
      <div className="flex items-center gap-2 border-2 border-[#E2EBF2] focus-within:border-[#000099] rounded-xl bg-white px-2.5 py-1.5 transition-colors">
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Ask a follow-up question…"
          disabled={isLoading}
          className="flex-1 outline-none text-[#25304B] placeholder-[#7A85A0] text-sm bg-transparent"
        />
        {showMic ? (
          <button
            onClick={() => {
              clearError();
              setHasStartedRecording(true);
              startRecording();
            }}
            disabled={isLoading}
            className="text-[#6B7280] hover:text-[#000099] transition-colors disabled:opacity-40"
            title="Voice input"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" y1="19" x2="12" y2="23" />
              <line x1="8" y1="23" x2="16" y2="23" />
            </svg>
          </button>
        ) : (
          <button
            onClick={handleSend}
            disabled={!canSend}
            className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
              canSend ? "bg-[#000099] hover:bg-[#0000cc]" : "bg-[#E2EBF2]"
            }`}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={canSend ? "white" : "#9CA3AF"} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="22" y1="2" x2="11" y2="13" />
              <polygon points="22 2 15 22 11 13 2 9 22 2" />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}

export function FlightsChatOverlay({
  open,
  context,
  defaultFacts,
  onFlightsQueryUpdate,
  onClose,
  onOpen,
}: FlightsChatOverlayProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isMuted, setMuted] = useState(false);
  const sessionIdRef = useRef(generateSessionId());
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const playedKeyRef = useRef<string | null>(null);
  const seededContextKeyRef = useRef<string | null>(null);

  const { play, cancelAll } = useTTS();

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  useEffect(() => {
    if (!context) return;

    const contextKey = `${context.sessionId}:${context.createdAt}`;
    if (seededContextKeyRef.current === contextKey) {
      return;
    }
    seededContextKeyRef.current = contextKey;

    sessionIdRef.current = context.sessionId || generateSessionId();
    const seeded: Message[] = [
      { id: generateId(), role: "user", content: context.userMessage },
      {
        id: generateId(),
        role: "assistant",
        content: normalizeAssistantText(context.assistantMessage),
        suggestedOptions: Array.isArray(context.suggestedOptions) ? context.suggestedOptions : [],
      },
    ];
    setMessages(seeded);

    const playbackKey = contextKey;
    if (!isMuted && playedKeyRef.current !== playbackKey) {
      playedKeyRef.current = playbackKey;
      void play(seeded[1].content, seeded[1].id);
    }
  }, [context, isMuted, play]);

  useEffect(() => {
    if (open) return;
    cancelAll();
  }, [open, cancelAll]);

  const sendMessage = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || isLoading) return;

      const userMsg: Message = { id: generateId(), role: "user", content: trimmed };
      setMessages((prev) => [...prev, userMsg]);
      setIsLoading(true);

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            session_id: sessionIdRef.current,
            message: trimmed,
          }),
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
        const mergedFacts = mergeFacts(mergeFacts(assistantFacts, queryFacts), defaultFacts ?? {});
        const nextFlightsQuery = toFlightsQueryParams(mergedFacts, trimmed, reply);
        if (onFlightsQueryUpdate) {
          const rawFlightResults = data?.flight_results;
          const flightResults = rawFlightResults && typeof rawFlightResults === "object"
            ? (rawFlightResults as FlightResultsPayload)
            : null;

          const fallbackQuery = defaultFacts
            ? toFlightsQueryParams(defaultFacts, trimmed, reply)
            : null;

          const finalQuery = nextFlightsQuery || toFlightsQueryParamsFromResults(flightResults, trimmed) || fallbackQuery;
          if (finalQuery) {
            onFlightsQueryUpdate(finalQuery, flightResults);
          }
        }

        if (!isMuted) {
          void play(reply, assistantMsg.id);
        }
      } catch {
        setMessages((prev) => [
          ...prev,
          {
            id: generateId(),
            role: "assistant",
            content: "Couldn't connect to the assistant. Please try again.",
          },
        ]);
      } finally {
        setIsLoading(false);
      }
    },
    [defaultFacts, isLoading, isMuted, onFlightsQueryUpdate, play]
  );

  return (
    <>
      {!open && (
        <button
          onClick={onOpen}
          title="Open 6E Skai"
          className="fixed bottom-5 right-5 z-50 bg-transparent border-0 p-0 cursor-pointer drop-shadow-[0_4px_14px_rgba(0,0,153,0.28)]"
        >
          <img
            src="/assets/chat/6E Skai Logo.png"
            alt="Open Chat"
            className="h-14 w-14 rounded-full object-contain"
          />
        </button>
      )}

      <aside
        className={`hidden lg:block fixed top-0 right-0 z-[60] h-screen w-[340px] border-l border-[#E2EBF2] bg-[#F5F8FC] shadow-[0_10px_32px_rgba(0,0,153,0.14)] overflow-hidden transition-transform duration-300 ease-out ${
          open ? "translate-x-0" : "translate-x-full pointer-events-none"
        }`}
        aria-hidden={!open}
      >
        <div className="h-full flex flex-col">
          <div className="h-12 px-3 border-b border-[#E2EBF2] bg-white flex items-center justify-between">
            <div className="flex items-center gap-2">
              <img src="/assets/chat/6E Skai Logo.png" alt="Skai" className="h-6 w-6 rounded-full" />
              <span className="font-semibold text-[#25304B] text-sm">6E Skai</span>
              <span className="text-[11px] bg-[#EAF8FF] text-[#000099] px-2 py-0.5 rounded-full font-medium">AI</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setMuted((prev) => !prev)}
                className="text-[#6B7280] hover:text-[#000099] transition-colors p-1"
                title={isMuted ? "Unmute" : "Mute"}
              >
                <SoundToggleIcon muted={isMuted} />
              </button>
              <button
                onClick={onClose}
                className="text-[#6B7280] hover:text-[#000099] transition-colors p-1"
                title="Close sidebar"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-2.5 py-3 flex flex-col gap-2.5">
            {messages.map((msg) =>
              msg.role === "assistant" ? (
                <AssistantBubble key={msg.id} message={msg} onOptionClick={(q) => void sendMessage(q)} />
              ) : (
                <UserBubble key={msg.id} content={msg.content} />
              )
            )}
            {isLoading && <AssistantBubble isLoading />}
            <div ref={messagesEndRef} />
          </div>

          <div className="border-t border-[#E2EBF2] bg-[#F5F8FC] p-2.5">
            <OverlayInput onSend={sendMessage} isLoading={isLoading} />
            <p className="text-center text-[11px] text-[#9CA3AF] mt-1.5">Powered by IndiGo AI</p>
          </div>
        </div>
      </aside>

      {open && (
        <aside
          className="lg:hidden fixed top-0 right-0 z-[60] h-screen w-full sm:w-[340px] bg-[#F5F8FC] border-l border-[#E2EBF2] shadow-2xl"
          aria-hidden={false}
        >
          <div className="h-full flex flex-col">
            <div className="h-12 px-3 border-b border-[#E2EBF2] bg-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <img src="/assets/chat/6E Skai Logo.png" alt="Skai" className="h-6 w-6 rounded-full" />
                <span className="font-semibold text-[#25304B] text-sm">6E Skai</span>
                <span className="text-[11px] bg-[#EAF8FF] text-[#000099] px-2 py-0.5 rounded-full font-medium">AI</span>
              </div>
              <button
                onClick={onClose}
                className="text-[#6B7280] hover:text-[#000099] transition-colors p-1"
                title="Close sidebar"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-2.5 py-3 flex flex-col gap-2.5">
              {messages.map((msg) =>
                msg.role === "assistant" ? (
                  <AssistantBubble key={msg.id} message={msg} onOptionClick={(q) => void sendMessage(q)} />
                ) : (
                  <UserBubble key={msg.id} content={msg.content} />
                )
              )}
              {isLoading && <AssistantBubble isLoading />}
              <div ref={messagesEndRef} />
            </div>

            <div className="border-t border-[#E2EBF2] bg-[#F5F8FC] p-2.5">
              <OverlayInput onSend={sendMessage} isLoading={isLoading} />
            </div>
          </div>
        </aside>
      )}
    </>
  );
}
