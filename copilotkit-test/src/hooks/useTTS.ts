"use client";

import { useState, useRef, useCallback } from "react";

export type TTSState = "idle" | "loading" | "playing";

interface UseTTSReturn {
  state: TTSState;
  play: (text: string, messageId: string) => Promise<void>;
  playChunk: (text: string) => void;
  cancelAll: () => void;
  stop: () => void;
  currentMessageId: string | null;
}

interface PrefetchedChunk {
  text: string;
  /** null = fetch deferred (concurrency cap reached at enqueue time) */
  audioPromise: Promise<string | null> | null;
}

/** Max simultaneous TTS fetches — keeps pipeline full without hitting rate limits */
const MAX_CONCURRENT_FETCHES = 3;

// In-memory cache: messageId -> base64 audio (for full-message replays only)
const audioCache = new Map<string, string>();

async function fetchTTSAudio(text: string): Promise<string | null> {
  try {
    const response = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (!response.ok) return null;
    const data = await response.json();
    return data.audio ?? null;
  } catch {
    return null;
  }
}

export function useTTS(): UseTTSReturn {
  const [state, setState] = useState<TTSState>("idle");
  const [currentMessageId, setCurrentMessageId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  // Prefetch queue: each chunk carries its already-started audio fetch promise
  const chunkQueueRef = useRef<PrefetchedChunk[]>([]);
  const isProcessingRef = useRef(false);
  // Tracks concurrent in-flight TTS requests to enforce the cap
  const activeFetchCountRef = useRef(0);
  // Incremented on cancelAll() so stale prefetch results are discarded
  const genRef = useRef(0);

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
  }, []);

  // Clears queue + stops current playback immediately
  const cancelAll = useCallback(() => {
    genRef.current++;
    chunkQueueRef.current = [];
    isProcessingRef.current = false;
    stopAudio();
    setState("idle");
    setCurrentMessageId(null);
  }, [stopAudio]);

  // Kept for backward compat
  const stop = cancelAll;

  // Start a TTS fetch and track concurrency
  const startFetch = useCallback((text: string): Promise<string | null> => {
    activeFetchCountRef.current++;
    return fetchTTSAudio(text).finally(() => {
      activeFetchCountRef.current = Math.max(0, activeFetchCountRef.current - 1);
    });
  }, []);

  // Internal: dequeue and play the next prefetched chunk
  const processChunkQueue = useCallback(async () => {
    if (isProcessingRef.current || chunkQueueRef.current.length === 0) return;

    isProcessingRef.current = true;
    const gen = genRef.current;
    setState("loading");

    const item = chunkQueueRef.current.shift()!;
    // If the fetch was deferred at enqueue time, start it now
    const promise = item.audioPromise ?? startFetch(item.text);
    const base64Audio = await promise;

    // Guard: cancelAll() was called while we were awaiting
    if (genRef.current !== gen) return;

    if (!base64Audio) {
      isProcessingRef.current = false;
      if (chunkQueueRef.current.length > 0) {
        processChunkQueue();
      } else {
        setState("idle");
      }
      return;
    }

    const audio = new Audio(`data:audio/wav;base64,${base64Audio}`);
    audioRef.current = audio;

    audio.onplay = () => setState("playing");
    audio.onended = () => {
      if (genRef.current !== gen) return;
      audioRef.current = null;
      isProcessingRef.current = false;
      if (chunkQueueRef.current.length > 0) {
        processChunkQueue();
      } else {
        setState("idle");
      }
    };
    audio.onerror = () => {
      if (genRef.current !== gen) return;
      audioRef.current = null;
      isProcessingRef.current = false;
      if (chunkQueueRef.current.length > 0) {
        processChunkQueue();
      } else {
        setState("idle");
      }
    };

    try {
      await audio.play();
    } catch {
      if (genRef.current !== gen) return;
      audioRef.current = null;
      isProcessingRef.current = false;
      if (chunkQueueRef.current.length > 0) {
        processChunkQueue();
      } else {
        setState("idle");
      }
    }
  }, [startFetch]); // eslint-disable-line react-hooks/exhaustive-deps

  // Enqueue a streaming chunk — immediately starts the TTS fetch if under cap
  const playChunk = useCallback(
    (text: string) => {
      if (!text.trim()) return;
      // Eagerly prefetch if under concurrency cap; otherwise defer until dequeue
      const audioPromise =
        activeFetchCountRef.current < MAX_CONCURRENT_FETCHES ? startFetch(text) : null;
      chunkQueueRef.current.push({ text, audioPromise });
      if (!isProcessingRef.current) {
        processChunkQueue();
      }
    },
    [startFetch, processChunkQueue]
  );

  // Play a full message (with cache). Cancels any in-progress streaming first.
  const play = useCallback(
    async (text: string, messageId: string) => {
      // Toggle off if already playing this exact full message
      if (currentMessageId === messageId && (state === "playing" || state === "loading")) {
        cancelAll();
        return;
      }

      cancelAll();
      setCurrentMessageId(messageId);

      let base64Audio = audioCache.get(messageId);

      if (!base64Audio) {
        setState("loading");
        base64Audio = (await fetchTTSAudio(text)) ?? undefined;

        if (!base64Audio) {
          setState("idle");
          setCurrentMessageId(null);
          return;
        }
        audioCache.set(messageId, base64Audio);
      }

      const audio = new Audio(`data:audio/wav;base64,${base64Audio}`);
      audioRef.current = audio;

      const cleanup = () => {
        setState("idle");
        setCurrentMessageId(null);
        audioRef.current = null;
      };

      const waitUntilFinished = new Promise<void>((resolve) => {
        audio.onplay = () => setState("playing");
        audio.onended = () => {
          cleanup();
          resolve();
        };
        audio.onerror = () => {
          cleanup();
          resolve();
        };
      });

      try {
        await audio.play();
        await waitUntilFinished;
      } catch {
        cleanup();
      }
    },
    [cancelAll, currentMessageId, state]
  );

  return { state, play, playChunk, cancelAll, stop, currentMessageId };
}
