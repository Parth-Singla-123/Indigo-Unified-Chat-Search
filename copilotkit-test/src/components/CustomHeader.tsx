"use client";

import { useChatContext } from "@copilotkit/react-ui";
import { useTTSContext } from "@/lib/TTSContext";

export function CustomHeader() {
  const { setOpen, icons, labels } = useChatContext();
  const { isMuted, setMuted } = useTTSContext();

  return (
    <div className="copilotKitHeader">
      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
        <img
          src="/assets/chat/6E Skai Logo.png"
          alt="Logo"
          style={{ height: "36px", width: "auto" }}
        />
        <span>{labels.title}</span>
      </div>
      <div className="copilotKitHeaderControls" style={{ display: "flex", alignItems: "center", gap: "4px" }}>
        <button
          onClick={() => setMuted(!isMuted)}
          aria-label={isMuted ? "Unmute auto-narration" : "Mute auto-narration"}
          title={isMuted ? "Unmute" : "Mute"}
          style={{
            background: "none",
            border: "none",
            cursor: "pointer",
            padding: "6px",
            borderRadius: "4px",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            opacity: isMuted ? 0.5 : 0.85,
            transition: "opacity 0.2s",
          }}
        >
          {isMuted ? <MutedIcon /> : <UnmutedIcon />}
        </button>
        <button
          onClick={() => setOpen(false)}
          aria-label="Close"
          className="copilotKitHeaderCloseButton"
        >
          {icons.headerCloseIcon}
        </button>
      </div>
    </div>
  );
}

function UnmutedIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </svg>
  );
}

function MutedIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <line x1="23" y1="9" x2="17" y2="15" />
      <line x1="17" y1="9" x2="23" y2="15" />
    </svg>
  );
}
