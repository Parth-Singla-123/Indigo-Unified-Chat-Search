"use client";

import { useState, useRef, useCallback, useEffect } from "react";

export type VoiceRecorderState = "idle" | "recording" | "processing";

interface UseVoiceRecorderOptions {
  silenceThreshold?: number; // 0-1 scale, below this = silence
  silenceTimeout?: number; // ms of silence before auto-stop
  onTranscript?: (text: string) => void;
  onError?: (message: string) => void;
}

interface UseVoiceRecorderReturn {
  state: VoiceRecorderState;
  audioLevel: number; // 0-1
  startRecording: () => Promise<void>;
  stopRecording: () => void;
  error: string | null;
  clearError: () => void;
}

export function useVoiceRecorder(
  options: UseVoiceRecorderOptions = {}
): UseVoiceRecorderReturn {
  const {
    silenceThreshold = 0.02,
    silenceTimeout = 1000,
    onTranscript,
    onError,
  } = options;

  const [state, setState] = useState<VoiceRecorderState>("idle");
  const [audioLevel, setAudioLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const silenceStartRef = useRef<number | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const isStoppingRef = useRef(false);

  const clearError = useCallback(() => setError(null), []);

  // Auto-dismiss errors after 3 seconds
  useEffect(() => {
    if (error) {
      const timer = setTimeout(() => setError(null), 3000);
      return () => clearTimeout(timer);
    }
  }, [error]);

  const cleanup = useCallback(() => {
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }
    analyserRef.current = null;
    mediaRecorderRef.current = null;
    silenceStartRef.current = null;
    setAudioLevel(0);
  }, []);

  const sendAudioForTranscription = useCallback(
    async (audioBlob: Blob) => {
      setState("processing");

      try {
        const formData = new FormData();
        formData.append("audio", audioBlob, "recording.webm");

        const response = await fetch("/api/stt", {
          method: "POST",
          body: formData,
        });

        const data = await response.json();

        if (!response.ok) {
          const errorMsg = data.error || "Transcription failed";
          setError(errorMsg);
          onError?.(errorMsg);
          setState("idle");
          return;
        }

        onTranscript?.(data.transcript);
        setState("idle");
      } catch (err) {
        const errorMsg = "Transcription failed. Please try again.";
        setError(errorMsg);
        onError?.(errorMsg);
        setState("idle");
      }
    },
    [onTranscript, onError]
  );

  const stopRecording = useCallback(() => {
    if (isStoppingRef.current) return;
    isStoppingRef.current = true;

    const mediaRecorder = mediaRecorderRef.current;
    if (mediaRecorder && mediaRecorder.state === "recording") {
      mediaRecorder.stop();
    } else {
      cleanup();
      setState("idle");
      isStoppingRef.current = false;
    }
  }, [cleanup]);

  const monitorAudioLevel = useCallback(() => {
    const analyser = analyserRef.current;
    if (!analyser) return;

    const dataArray = new Uint8Array(analyser.fftSize);

    const checkLevel = () => {
      if (state !== "recording" && !mediaRecorderRef.current) return;

      analyser.getByteTimeDomainData(dataArray);

      // Calculate RMS level
      let sum = 0;
      for (let i = 0; i < dataArray.length; i++) {
        const normalized = (dataArray[i] - 128) / 128;
        sum += normalized * normalized;
      }
      const rms = Math.sqrt(sum / dataArray.length);
      const level = Math.min(1, rms * 3); // Amplify for better visualization

      setAudioLevel(level);

      // Silence detection uses raw rms (not amplified) so ambient noise doesn't block auto-stop
      if (rms < silenceThreshold) {
        if (silenceStartRef.current === null) {
          silenceStartRef.current = Date.now();
        } else if (Date.now() - silenceStartRef.current >= silenceTimeout) {
          // Auto-stop after silence timeout
          stopRecording();
          return;
        }
      } else {
        silenceStartRef.current = null;
      }

      animationFrameRef.current = requestAnimationFrame(checkLevel);
    };

    checkLevel();
  }, [state, silenceThreshold, silenceTimeout, stopRecording]);

  const startRecording = useCallback(async () => {
    setError(null);
    isStoppingRef.current = false;
    audioChunksRef.current = [];

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          sampleRate: 16000,
        },
      });
      streamRef.current = stream;

      // Set up AudioContext for level monitoring
      const audioContext = new AudioContext();
      audioContextRef.current = audioContext;

      const source = audioContext.createMediaStreamSource(stream);
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analyserRef.current = analyser;

      // Set up MediaRecorder
      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : "audio/webm";

      const mediaRecorder = new MediaRecorder(stream, { mimeType });
      mediaRecorderRef.current = mediaRecorder;

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = () => {
        // Use plain "audio/webm" without codec params — Sarvam rejects "audio/webm;codecs=opus"
        const audioBlob = new Blob(audioChunksRef.current, {
          type: "audio/webm",
        });
        cleanup();

        // Only transcribe if we have meaningful audio (>0.5s worth)
        if (audioBlob.size > 1000) {
          sendAudioForTranscription(audioBlob);
        } else {
          setError("Recording too short. Please try again.");
          setState("idle");
        }
        isStoppingRef.current = false;
      };

      mediaRecorder.start(100); // Collect chunks every 100ms
      setState("recording");

      // Start monitoring audio levels
      monitorAudioLevel();
    } catch (err: unknown) {
      cleanup();
      const errorObj = err as Error;
      if (
        errorObj.name === "NotAllowedError" ||
        errorObj.name === "PermissionDeniedError"
      ) {
        const msg =
          "Microphone access denied. Please allow microphone in browser settings.";
        setError(msg);
        onError?.(msg);
      } else {
        const msg = "Failed to access microphone. Please try again.";
        setError(msg);
        onError?.(msg);
      }
      setState("idle");
    }
  }, [cleanup, monitorAudioLevel, sendAudioForTranscription, onError]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      cleanup();
    };
  }, [cleanup]);

  return {
    state,
    audioLevel,
    startRecording,
    stopRecording,
    error,
    clearError,
  };
}
