"use client";

/** Maps internal tool/action names to user-facing display labels. */
export const TOOL_LABELS: Record<string, string> = {
  // documentCheck agent – backend tools
  document_validation_workflow: "Validating travel requirements",
  document_update_workflow: "Updating your travel documents",
  get_document_details: "Fetching your travel documents",
  // pdp agent – frontend actions
  fill_passenger_details: "Filling passenger details",
  fill_contact_details: "Filling contact information",
  accept_terms_and_conditions: "Accepting terms & conditions",
};

const FALLBACK_LABELS = [
  "Thinking...",
  "Processing your request...",
  "One moment...",
  "Working on it...",
];

/** Deterministic fallback so the same unknown tool always gets the same label. */
function getFallbackLabel(toolName: string): string {
  let hash = 0;
  for (let i = 0; i < toolName.length; i++) {
    hash = (hash * 31 + toolName.charCodeAt(i)) & 0xffff;
  }
  return FALLBACK_LABELS[hash % FALLBACK_LABELS.length];
}

export function getToolLabel(toolName: string): string {
  return TOOL_LABELS[toolName] ?? getFallbackLabel(toolName);
}

type ToolCallStatus = "inProgress" | "executing" | "complete";

export function ToolCallIndicator({
  toolName,
  status,
}: {
  toolName: string;
  status: ToolCallStatus;
}) {
  if (!status) return null;

  const label = getToolLabel(toolName);
  const isDone = status === "complete";

  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "8px",
        padding: "6px 12px",
        borderRadius: "20px",
        background: isDone ? "#f0faf4" : "#f0f4ff",
        border: `1px solid ${isDone ? "rgba(86,191,124,0.35)" : "rgba(0,0,153,0.2)"}`,
        fontSize: "13px",
        color: "#4B5772",
        marginTop: "4px",
      }}
    >
      {isDone ? <CheckIcon /> : <SpinnerIcon />}
      <span>{label}</span>
    </div>
  );
}

function SpinnerIcon() {
  return (
    <>
      <style>{`
        @keyframes toolcall-spin {
          from { transform: rotate(0deg); }
          to   { transform: rotate(360deg); }
        }
      `}</style>
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        style={{ animation: "toolcall-spin 0.9s linear infinite", flexShrink: 0 }}
      >
        <circle cx="12" cy="12" r="9" stroke="#000099" strokeWidth="2.5" strokeOpacity="0.25" />
        <path d="M12 3a9 9 0 0 1 9 9" stroke="#000099" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
    </>
  );
}

function CheckIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="#56bf7c"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flexShrink: 0 }}
    >
      <path d="M20 6L9 17l-5-5" />
    </svg>
  );
}
