"use client";

import { createContext, useContext, useState, useCallback, useEffect, useRef, ReactNode } from "react";
import { useTTS, TTSState } from "@/hooks/useTTS";

interface TTSContextValue {
  isMuted: boolean;
  setMuted: (muted: boolean) => void;
  ttsState: TTSState;
  play: (text: string, messageId: string) => Promise<void>;
  playChunk: (text: string) => void;
  cancelAll: () => void;
  stop: () => void;
  currentMessageId: string | null;
  /** Incremented every time the chatbot is opened. 0 = not yet opened. */
  chatOpenCount: number;
  setChatOpen: (open: boolean) => void;
}

const defaultValue: TTSContextValue = {
  isMuted: false,
  setMuted: () => {},
  ttsState: "idle",
  play: async () => {},
  playChunk: () => {},
  cancelAll: () => {},
  stop: () => {},
  currentMessageId: null,
  chatOpenCount: 0,
  setChatOpen: () => {},
};

const TTSContext = createContext<TTSContextValue>(defaultValue);

export function TTSProvider({ children }: { children: ReactNode }) {
  const [isMuted, setMuted] = useState(false);
  const [chatOpenCount, setChatOpenCount] = useState(0);
  const { state: ttsState, play, playChunk, cancelAll, stop, currentMessageId } = useTTS();

  // Auto-mute after the first TTS message finishes playing.
  // Tracks whether TTS has ever gone active so we can detect the first idle transition.
  const wasActiveRef = useRef(false);
  const hasAutoMutedRef = useRef(false);

  useEffect(() => {
    if (hasAutoMutedRef.current) return;
    if (ttsState === "playing" || ttsState === "loading") {
      wasActiveRef.current = true;
    } else if (wasActiveRef.current && ttsState === "idle") {
      hasAutoMutedRef.current = true;
      setMuted(true);
    }
  }, [ttsState]);

  const setChatOpen = useCallback(
    (open: boolean) => {
      if (!open) {
        cancelAll();
      } else {
        setChatOpenCount((prev) => prev + 1);
      }
    },
    [cancelAll]
  );

  return (
    <TTSContext.Provider
      value={{
        isMuted,
        setMuted,
        ttsState,
        play,
        playChunk,
        cancelAll,
        stop,
        currentMessageId,
        chatOpenCount,
        setChatOpen,
      }}
    >
      {children}
    </TTSContext.Provider>
  );
}

export function useTTSContext(): TTSContextValue {
  return useContext(TTSContext);
}
