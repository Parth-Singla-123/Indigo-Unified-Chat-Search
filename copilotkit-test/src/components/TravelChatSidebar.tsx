"use client";

import { useState, useRef, useEffect, useCallback, KeyboardEvent } from "react";
import { useVoiceRecorder } from "@/hooks/useVoiceRecorder";
import { useTTSContext } from "@/lib/TTSContext";
import { WaveformVisualizer } from "@/components/WaveformVisualizer";
import { Markdown } from "@copilotkit/react-ui";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function generateSessionId(): string {
  return `session-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

// ─── Message bubbles ──────────────────────────────────────────────────────────

function AssistantBubble({ message, isLoading }: { message?: Message; isLoading?: boolean }) {
  return (
    <div style={{ display: "flex", gap: "10px", alignItems: "flex-start", padding: "4px 0" }}>
      <img
        src="/assets/chat/6E Skai Logo.png"
        alt="Skai"
        style={{ height: "28px", width: "28px", borderRadius: "50%", flexShrink: 0, marginTop: "2px" }}
      />
      <div
        style={{
          backgroundColor: "#F5F8FC",
          color: "#25304B",
          borderRadius: "0 12px 12px 12px",
          padding: "10px 14px",
          maxWidth: "85%",
          fontSize: "14px",
          lineHeight: "1.6",
          wordBreak: "break-word",
        }}
      >
        {isLoading ? (
          <span style={{ color: "#9CA3AF" }}>Thinking…</span>
        ) : message ? (
          <Markdown content={message.content} />
        ) : null}
      </div>
    </div>
  );
}

function UserBubble({ content }: { content: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "flex-end", padding: "4px 0" }}>
      <div
        style={{
          backgroundColor: "#EAF8FF",
          color: "#4B5772",
          borderRadius: "9999px",
          padding: "8px 18px",
          maxWidth: "80%",
          fontSize: "14px",
          wordBreak: "break-word",
        }}
      >
        {content}
      </div>
    </div>
  );
}

// ─── Input bar ────────────────────────────────────────────────────────────────

interface InputBarProps {
  onSend: (text: string) => void;
  isLoading: boolean;
}

function InputBar({ onSend, isLoading }: InputBarProps) {
  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const [, setTick] = useState(0);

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
    onTranscript: (text) => {
      onSend(text);
    },
  });

  const canSend = value.trim().length > 0 && !isLoading;
  const showMic = value.trim().length === 0 && voiceState === "idle";
  const isRecording = voiceState === "recording";
  const isProcessing = voiceState === "processing";

  useEffect(() => {
    if (!isRecording) return;
    const interval = setInterval(() => setTick((t) => t + 1), 100);
    return () => clearInterval(interval);
  }, [isRecording]);

  const handleSend = useCallback(() => {
    if (!canSend) return;
    onSend(value.trim());
    setValue("");
  }, [canSend, onSend, value]);

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  if (isRecording) {
    return (
      <div style={{ margin: "16px 16px 8px" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            border: "2px solid #0078D4",
            borderRadius: "9999px",
            backgroundColor: "#F0F9FF",
            padding: "6px 6px 6px 16px",
            gap: "8px",
          }}
        >
          <div
            style={{
              width: "8px",
              height: "8px",
              borderRadius: "50%",
              backgroundColor: "#EF4444",
              animation: "pulse 1.5s ease-in-out infinite",
              flexShrink: 0,
            }}
          />
          <span style={{ color: "#4B5772", fontSize: "14px", flexShrink: 0 }}>Listening...</span>
          <WaveformVisualizer audioLevel={audioLevel} />
          <button
            onClick={stopRecording}
            style={{
              width: "36px",
              height: "36px",
              borderRadius: "50%",
              background: "#EF4444",
              border: "none",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
              marginLeft: "auto",
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="white">
              <rect x="6" y="6" width="12" height="12" rx="2" />
            </svg>
          </button>
        </div>
      </div>
    );
  }

  if (isProcessing) {
    return (
      <div style={{ margin: "16px 16px 8px" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            border: "2px solid #E2EBF2",
            borderRadius: "9999px",
            backgroundColor: "#F5F8FC",
            padding: "10px 16px",
          }}
        >
          <span style={{ color: "#9CA3AF", fontSize: "14px" }}>Processing audio…</span>
        </div>
      </div>
    );
  }

  return (
    <div style={{ margin: "16px 16px 8px" }}>
      {voiceError && (
        <div style={{ color: "#EF4444", fontSize: "12px", marginBottom: "6px", paddingLeft: "4px" }}>
          {voiceError}
        </div>
      )}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          border: "2px solid #E2EBF2",
          borderRadius: "9999px",
          backgroundColor: "#fff",
          padding: "6px 6px 6px 16px",
          gap: "8px",
        }}
      >
        <input
          ref={inputRef}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Ask me about flights…"
          disabled={isLoading}
          style={{
            flex: 1,
            border: "none",
            outline: "none",
            fontSize: "14px",
            color: "#25304B",
            backgroundColor: "transparent",
          }}
        />
        {showMic ? (
          <button
            onClick={() => { clearError(); startRecording(); }}
            disabled={isLoading}
            style={{
              width: "36px",
              height: "36px",
              borderRadius: "50%",
              background: "none",
              border: "none",
              cursor: isLoading ? "not-allowed" : "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#6B7280",
              opacity: isLoading ? 0.4 : 0.8,
            }}
            title="Voice input"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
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
            style={{
              width: "36px",
              height: "36px",
              borderRadius: "50%",
              background: canSend ? "#000099" : "#E2EBF2",
              border: "none",
              cursor: canSend ? "pointer" : "not-allowed",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              transition: "background 0.2s",
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={canSend ? "white" : "#9CA3AF"} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="22" y1="2" x2="11" y2="13" />
              <polygon points="22 2 15 22 11 13 2 9 22 2" />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Header ───────────────────────────────────────────────────────────────────

interface SidebarHeaderProps {
  onClose: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
}

function SidebarHeader({ onClose, isMuted, onToggleMute }: SidebarHeaderProps) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "14px 16px",
        borderBottom: "1px solid #E2EBF2",
        background: "#fff",
        borderRadius: "12px 12px 0 0",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
        <img src="/assets/chat/6E Skai Logo.png" alt="Skai" style={{ height: "36px", width: "auto" }} />
        <span style={{ fontWeight: 600, fontSize: "16px", color: "#25304B" }}>6E Skai</span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
        <button
          onClick={onToggleMute}
          title={isMuted ? "Unmute" : "Mute"}
          style={{ background: "none", border: "none", cursor: "pointer", padding: "6px", opacity: isMuted ? 0.4 : 0.8, color: "#4B5772" }}
        >
          {isMuted ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
              <line x1="23" y1="9" x2="17" y2="15" /><line x1="17" y1="9" x2="23" y2="15" />
            </svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
              <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
              <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
            </svg>
          )}
        </button>
        <button
          onClick={onClose}
          title="Close"
          style={{ background: "none", border: "none", cursor: "pointer", padding: "6px", color: "#4B5772", opacity: 0.7 }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
            <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>
    </div>
  );
}

// ─── Fab button ───────────────────────────────────────────────────────────────

function ChatFab({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      title="Open Travel Assistant"
      style={{
        position: "fixed",
        bottom: "24px",
        right: "24px",
        zIndex: 1000,
        background: "none",
        border: "none",
        cursor: "pointer",
        padding: 0,
        filter: "drop-shadow(0 4px 12px rgba(0,0,153,0.25))",
      }}
    >
      <img
        src="/assets/chat/6E Skai Logo.png"
        alt="Open Chat"
        style={{ height: "60px", width: "60px", borderRadius: "50%", objectFit: "contain" }}
      />
    </button>
  );
}

// ─── Main sidebar ─────────────────────────────────────────────────────────────

const INITIAL_MESSAGE: Message = {
  id: "welcome",
  role: "assistant",
  content: "👋 Hi there! I'm **6E Skai**, your IndiGo travel assistant. Where would you like to fly today?",
};

export function TravelChatSidebar() {
  const [isOpen, setIsOpen] = useState(true);
  const [messages, setMessages] = useState<Message[]>([INITIAL_MESSAGE]);
  const [isLoading, setIsLoading] = useState(false);
  const sessionIdRef = useRef<string>(generateSessionId());
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const { isMuted, setMuted, play, cancelAll, setChatOpen } = useTTSContext();

  // Scroll to bottom whenever messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  // Notify TTS context when sidebar opens/closes
  useEffect(() => {
    setChatOpen(isOpen);
  }, [isOpen, setChatOpen]);

  const sendMessage = useCallback(async (text: string) => {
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
      const reply = data?.response ?? data?.error ?? "Sorry, something went wrong.";

      const assistantMsg: Message = { id: generateId(), role: "assistant", content: reply };
      setMessages((prev) => [...prev, assistantMsg]);

      if (!isMuted) {
        play(reply, assistantMsg.id);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        { id: generateId(), role: "assistant", content: "Sorry, I couldn't connect to the assistant. Please try again." },
      ]);
    } finally {
      setIsLoading(false);
    }
  }, [isLoading, isMuted, play]);

  if (!isOpen) {
    return <ChatFab onClick={() => setIsOpen(true)} />;
  }

  return (
    <>
      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.4; }
        }
        @keyframes slideIn {
          from { transform: translateX(100%); opacity: 0; }
          to { transform: translateX(0); opacity: 1; }
        }
      `}</style>

      <div
        style={{
          position: "fixed",
          bottom: "24px",
          right: "24px",
          width: "min(400px, calc(100vw - 48px))",
          height: "min(600px, calc(100vh - 100px))",
          background: "#fff",
          borderRadius: "12px",
          boxShadow: "0 8px 40px rgba(0,0,153,0.15), 0 2px 8px rgba(0,0,0,0.08)",
          zIndex: 1000,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          animation: "slideIn 0.25s ease-out",
        }}
      >
        {/* Header */}
        <SidebarHeader
          onClose={() => setIsOpen(false)}
          isMuted={isMuted}
          onToggleMute={() => setMuted(!isMuted)}
        />

        {/* Messages */}
        <div
          style={{
            flex: 1,
            overflowY: "auto",
            padding: "16px",
            display: "flex",
            flexDirection: "column",
            gap: "8px",
          }}
        >
          {messages.map((msg) =>
            msg.role === "assistant" ? (
              <AssistantBubble key={msg.id} message={msg} />
            ) : (
              <UserBubble key={msg.id} content={msg.content} />
            )
          )}
          {isLoading && <AssistantBubble isLoading />}
          <div ref={messagesEndRef} />
        </div>

        {/* Input */}
        <div style={{ borderTop: "1px solid #E2EBF2" }}>
          <InputBar onSend={sendMessage} isLoading={isLoading} />
          <p style={{ textAlign: "center", fontSize: "11px", color: "#9CA3AF", margin: "0 0 10px" }}>
            Powered by IndiGo AI
          </p>
        </div>
      </div>
    </>
  );
}
