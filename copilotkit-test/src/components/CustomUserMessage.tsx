"use client";

import { UserMessageProps } from "@copilotkit/react-ui";
import { DOCUMENT_CHECK_AUTO_MESSAGE } from "@/lib/autoMessages";

export function CustomUserMessage(props: UserMessageProps) {
  const { message } = props;
  const rawContent = message?.content ?? "";

  const textContent =
    typeof rawContent === "string"
      ? rawContent
      : rawContent
          .filter((part): part is { type: "text"; text: string } => part.type === "text")
          .map((part) => part.text)
          .join("");

  // Hide auto-sent hidden messages from the UI
  if (!textContent || textContent === DOCUMENT_CHECK_AUTO_MESSAGE) return null;

  return (
    <div
      className=""
      style={{ display: "flex", justifyContent: "flex-end" }}
    >
      <div
        style={{
          backgroundColor: "#EAF8FF",
          color: "#4B5772",
          borderRadius: "9999px",
          padding: "8px 18px",
          wordBreak: "break-word",
        }}
      >
        {textContent}
      </div>
    </div>
  );
}
