"use client";

import { InputProps } from "@copilotkit/react-ui";
import { useState, useRef, useEffect, KeyboardEvent } from "react";
import { useVoiceRecorder } from "@/hooks/useVoiceRecorder";
import { WaveformVisualizer } from "@/components/WaveformVisualizer";

export function CustomInput(props: InputProps) {
  const { inProgress, onSend } = props;
  const [value, setValue] = useState("");
  const [isFocused, setIsFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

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

  const canSend = value.trim().length > 0 && !inProgress;
  const showMic = value.trim().length === 0 && voiceState === "idle";
  const isRecording = voiceState === "recording";
  const isProcessing = voiceState === "processing";

  const handleSend = () => {
    if (!canSend) return;
    onSend(value.trim());
    setValue("");
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleMicClick = () => {
    if (inProgress) return;
    clearError();
    startRecording();
  };

  const handleStopClick = () => {
    stopRecording();
  };

  // Force re-render for waveform animation
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!isRecording) return;
    const interval = setInterval(() => setTick((t) => t + 1), 100);
    return () => clearInterval(interval);
  }, [isRecording]);

  // Reset focus state when returning to idle from recording/processing
  useEffect(() => {
    if (voiceState === "idle") {
      setIsFocused(false);
    }
  }, [voiceState]);

  // Recording state UI
  if (isRecording) {
    return (
      <div style={{ position: "relative" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            border: "2px solid #0078D4",
            borderRadius: "9999px",
            backgroundColor: "#F0F9FF",
            padding: "6px 6px 6px 16px",
            margin: "16px 24px",
            gap: "8px",
          }}
        >
          {/* Recording indicator */}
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
          <span style={{ color: "#4B5772", fontSize: "14px", flexShrink: 0 }}>
            Listening...
          </span>

          {/* Waveform */}
          <div style={{ flex: 1, display: "flex", justifyContent: "center" }}>
            <WaveformVisualizer audioLevel={audioLevel} />
          </div>

          {/* Stop button */}
          <button
            onClick={handleStopClick}
            aria-label="Stop recording"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: "32px",
              height: "32px",
              borderRadius: "50%",
              border: "none",
              backgroundColor: "#EF4444",
              cursor: "pointer",
              flexShrink: 0,
            }}
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 12 12"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M2 2L10 10M10 2L2 10"
                stroke="#FFFFFF"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        {/* Pulse animation keyframes */}
        <style>{`
          @keyframes pulse {
            0%, 100% { opacity: 1; }
            50% { opacity: 0.4; }
          }
        `}</style>
      </div>
    );
  }

  // Processing state UI
  if (isProcessing) {
    return (
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          border: "2px solid #D1EFFF",
          borderRadius: "9999px",
          backgroundColor: "#F0F9FF",
          padding: "6px 16px",
          margin: "16px 24px",
          gap: "8px",
          height: "44px",
        }}
      >
        {/* Spinner */}
        <div
          style={{
            width: "16px",
            height: "16px",
            borderLeft: "2px solid #D1EFFF",
            borderRight: "2px solid #D1EFFF",
            borderBottom: "2px solid #D1EFFF",
            borderTop: "2px solid #0078D4",
            borderRadius: "50%",
            animation: "spin 0.8s linear infinite",
          }}
        />
        <span style={{ color: "#4B5772", fontSize: "14px" }}>
          Transcribing...
        </span>
        <style>{`
          @keyframes spin {
            to { transform: rotate(360deg); }
          }
        `}</style>
      </div>
    );
  }

  // Default idle state UI
  return (
    <div style={{ position: "relative" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          border: `2px solid ${isFocused ? "#9CD9FF" : "#D1EFFF"}`,
          borderRadius: "9999px",
          backgroundColor: "#FFFFFF",
          padding: "6px 6px 6px 16px",
          margin: "16px 24px",
          gap: "8px",
          transition: "border-color 0.2s",
          outline: "none",
        }}
      >
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          placeholder="Type a message..."
          disabled={inProgress}
          style={{
            flex: 1,
            border: "none",
            outline: "none",
            backgroundColor: "transparent",
            color: "#4B5772",
          }}
        />

        {showMic ? (
          // Mic button (shown when input is empty)
          <button
            onClick={handleMicClick}
            disabled={inProgress}
            aria-label="Start voice recording"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: "32px",
              height: "32px",
              borderRadius: "50%",
              border: "none",
              backgroundColor: inProgress ? "#E0E0E0" : "#0078D4",
              cursor: inProgress ? "not-allowed" : "pointer",
              transition: "background-color 0.2s",
              flexShrink: 0,
            }}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M8 1C6.895 1 6 1.895 6 3V8C6 9.105 6.895 10 8 10C9.105 10 10 9.105 10 8V3C10 1.895 9.105 1 8 1Z"
                fill="#FFFFFF"
              />
              <path
                d="M4 7V8C4 10.21 5.79 12 8 12C10.21 12 12 10.21 12 8V7"
                stroke="#FFFFFF"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
              <path
                d="M8 12V14M6 14H10"
                stroke="#FFFFFF"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </button>
        ) : (
          // Send button (shown when input has text)
          <button
            onClick={handleSend}
            disabled={!canSend}
            aria-label="Send message"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: "32px",
              height: "32px",
              borderRadius: "50%",
              border: "none",
              backgroundColor: canSend ? "#0078D4" : "#E0E0E0",
              cursor: canSend ? "pointer" : "not-allowed",
              transition: "background-color 0.2s",
              flexShrink: 0,
            }}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M3 8H13M13 8L9 4M13 8L9 12"
                stroke="#FFFFFF"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        )}
      </div>

      {/* Error toast */}
      {voiceError && (
        <div
          style={{
            position: "absolute",
            bottom: "100%",
            left: "24px",
            right: "24px",
            marginBottom: "4px",
            padding: "8px 12px",
            backgroundColor: "#FEF2F2",
            border: "1px solid #FECACA",
            borderRadius: "8px",
            color: "#DC2626",
            fontSize: "12px",
            display: "flex",
            alignItems: "center",
            gap: "6px",
          }}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 14 14"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <circle cx="7" cy="7" r="6" stroke="#DC2626" strokeWidth="1.5" />
            <path
              d="M7 4V7.5M7 9.5V10"
              stroke="#DC2626"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
          {voiceError}
        </div>
      )}
    </div>
  );
}
