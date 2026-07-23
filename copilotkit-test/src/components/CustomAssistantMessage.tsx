"use client";

import { AssistantMessageProps, Markdown } from "@copilotkit/react-ui";
import Image from "next/image";
import { useEffect, useRef } from "react";
import { useTTSContext } from "@/lib/TTSContext";

function stripMarkdown(md: string): string {
  return md
    // Remove code blocks
    .replace(/```[\s\S]*?```/g, "")
    // Remove inline code
    .replace(/`([^`]*)`/g, "$1")
    // Remove images
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    // Remove links but keep text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    // Remove headings
    .replace(/^#{1,6}\s+/gm, "")
    // Remove bold/italic
    .replace(/\*\*\*(.+?)\*\*\*/g, "$1")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\*(.+?)\*/g, "$1")
    .replace(/___(.+?)___/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/_(.+?)_/g, "$1")
    // Remove strikethrough
    .replace(/~~(.+?)~~/g, "$1")
    // Remove blockquotes
    .replace(/^>\s+/gm, "")
    // Remove unordered list markers
    .replace(/^[\s]*[-*+]\s+/gm, "")
    // Remove ordered list markers
    .replace(/^[\s]*\d+\.\s+/gm, "")
    // Remove horizontal rules
    .replace(/^[-*_]{3,}\s*$/gm, "")
    // Remove HTML tags
    .replace(/<[^>]*>/g, "")
    // Collapse multiple newlines
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Splits accumulated text into complete sentence/clause chunks and a remainder.
 * A chunk boundary is: . ? ! : followed by whitespace, or a newline before a
 * list marker (- * + • or digit.).
 */
function extractCompleteChunks(text: string): { chunks: string[]; remainder: string } {
  // Find all sentence/clause boundary positions
  const boundaryRegex = /[.?!]\s+/g;
  let lastBoundaryEnd = 0;
  const splitPositions: number[] = [0];
  let match: RegExpExecArray | null;

  while ((match = boundaryRegex.exec(text)) !== null) {
    const end = match.index + match[0].length;
    splitPositions.push(end);
    lastBoundaryEnd = end;
  }

  if (splitPositions.length === 1) {
    // No complete sentence found yet
    return { chunks: [], remainder: text };
  }

  const chunks: string[] = [];
  for (let i = 0; i < splitPositions.length - 1; i++) {
    const chunk = text.slice(splitPositions[i], splitPositions[i + 1]).trim();
    if (chunk.length > 2) chunks.push(chunk);
  }

  return { chunks, remainder: text.slice(lastBoundaryEnd) };
}

export function CustomAssistantMessage(props: AssistantMessageProps) {
  const { message, isLoading, isGenerating, isCurrentMessage } = props;
  const { isMuted, play, playChunk, cancelAll, ttsState, currentMessageId, chatOpenCount } =
    useTTSContext();

  const textContent = message?.content ?? "";
  const generativeUI = message?.generativeUI?.();
  const generativeUIPosition = message?.generativeUIPosition ?? "after";
  const messageId = message?.id ?? "";

  // Show pulsing dot when loading (no content yet) OR when message exists but has no content/UI
  const showLoadingDot = (isLoading || (isCurrentMessage && !textContent && !generativeUI && isGenerating));

  const isMessageDone = !isLoading && !isGenerating && !!textContent;
  const isThisPlaying = currentMessageId === messageId && (ttsState === "playing" || ttsState === "loading");

  // ── Streaming TTS refs ──────────────────────────────────────────────────────
  // How many chars of textContent have already been processed into TTS chunks
  const lastProcessedLengthRef = useRef(0);
  // Partial text waiting for a sentence boundary
  const pendingBufferRef = useRef("");
  // Whether streaming was active for the current message
  const wasGeneratingRef = useRef(false);
  // Track which chatOpenCount value we've already auto-played for
  const hasAutoPlayedForOpenCountRef = useRef(0);

  // Reset per-message streaming state when the message changes
  useEffect(() => {
    lastProcessedLengthRef.current = 0;
    pendingBufferRef.current = "";
    wasGeneratingRef.current = false;
    // Mark as already handled for the current open count so we don't
    // auto-replay a freshly generated message on the SAME open session.
    hasAutoPlayedForOpenCountRef.current = chatOpenCount;
  }, [messageId]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Streaming TTS: fire chunks as tokens arrive ─────────────────────────────
  useEffect(() => {
    if (!isCurrentMessage || isMuted) return;

    if (isGenerating && textContent) {
      wasGeneratingRef.current = true;

      const newText = textContent.slice(lastProcessedLengthRef.current);
      lastProcessedLengthRef.current = textContent.length;
      if (!newText) return;

      pendingBufferRef.current += newText;

      const { chunks, remainder } = extractCompleteChunks(pendingBufferRef.current);
      pendingBufferRef.current = remainder;

      chunks.forEach((chunk) => {
        if (chunk.trim()) playChunk(stripMarkdown(chunk));
      });
    }
  }, [textContent, isGenerating, isCurrentMessage, isMuted, playChunk]);

  // ── Flush remaining buffer when generation finishes ─────────────────────────
  useEffect(() => {
    if (!isCurrentMessage || isMuted) return;
    if (!wasGeneratingRef.current || isGenerating) return;

    // Generation just ended — flush whatever remains in the buffer
    wasGeneratingRef.current = false;
    const remaining = pendingBufferRef.current.trim();
    pendingBufferRef.current = "";
    if (remaining) {
      playChunk(stripMarkdown(remaining));
    }
  }, [isGenerating, isCurrentMessage, isMuted, playChunk]);

  // ── Auto-play latest message when chatbot is opened/re-opened ───────────────
  useEffect(() => {
    if (chatOpenCount === 0) return; // Chat not yet opened
    if (!isCurrentMessage || isMuted || !textContent.trim()) return;
    if (isGenerating) return; // Streaming will handle generating messages
    if (hasAutoPlayedForOpenCountRef.current >= chatOpenCount) return; // Already played

    hasAutoPlayedForOpenCountRef.current = chatOpenCount;
    // Cancel any leftover streaming chunks then replay the full message
    cancelAll();
    play(stripMarkdown(textContent), messageId);
  }, [chatOpenCount, isCurrentMessage, isMuted, textContent, isGenerating, play, cancelAll, messageId]);

  const handleSpeakerClick = () => {
    if (isThisPlaying) {
      cancelAll();
    } else {
      cancelAll();
      play(stripMarkdown(textContent), messageId);
    }
  };

  return (
    <div
      className="copilotKitMessage copilotKitAssistantMessage"
      style={{ color: "#4B5772", wordBreak: "break-word", }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: "12px" }}>
        <Image
          src="/assets/chat/assistant-message-logo.svg"
          alt="Assistant"
          width={24}
          height={24}
          style={{ flexShrink: 0, marginTop: "2px" }}
        />
        <div style={{ flex: 1 }}>
          {showLoadingDot && <PulsingDot />}

          {generativeUI && generativeUIPosition === "before" && (
            <div>{generativeUI}</div>
          )}

          {textContent && <Markdown content={textContent} />}

          {generativeUI && generativeUIPosition === "after" && (
            <div>{generativeUI}</div>
          )}

          {isMessageDone && textContent && (
            <SpeakerButton
              isPlaying={isThisPlaying}
              onClick={handleSpeakerClick}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function SpeakerButton({
  isPlaying,
  onClick,
}: {
  isPlaying: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={isPlaying ? "Stop narration" : "Play narration"}
      title={isPlaying ? "Stop" : "Listen"}
      style={{
        marginTop: "6px",
        background: "none",
        border: "none",
        cursor: "pointer",
        padding: "4px",
        borderRadius: "4px",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        opacity: 0.7,
        transition: "opacity 0.2s",
      }}
      onMouseEnter={(e) => (e.currentTarget.style.opacity = "1")}
      onMouseLeave={(e) => (e.currentTarget.style.opacity = "0.7")}
    >
      {isPlaying ? <StopIcon /> : <SpeakerIcon />}
    </button>
  );
}

function SpeakerIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#4B5772" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="#4B5772" stroke="#4B5772" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="6" y="6" width="12" height="12" rx="2" />
    </svg>
  );
}

function PulsingDot() {
  return (
    <span
      style={{
        display: "inline-block",
        width: "8px",
        height: "8px",
        borderRadius: "50%",
        backgroundColor: "#000099",
        animation: "copilot-pulse 1.4s ease-in-out infinite",
      }}
    >
      <style>{`
        @keyframes copilot-pulse {
          0%, 100% { opacity: 0.3; transform: scale(0.8); }
          50% { opacity: 1; transform: scale(1.2); }
        }
      `}</style>
    </span>
  );
}
