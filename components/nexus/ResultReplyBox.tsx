"use client";

import { useEffect, useRef, useState } from "react";
import { CornerDownLeft } from "lucide-react";
import { useNexus } from "@/lib/nexus/store";

const MAX_REPLY = 2000;

/**
 * "Reply to NEXUS" under an answer. The reply runs as the next message in the same conversation,
 * so NEXUS knows what it just asked ("Which flat type?" -> "4-room").
 */
export default function ResultReplyBox({ answer }: { answer: string }) {
  const runCommand = useNexus((s) => s.runCommand);
  const execution = useNexus((s) => s.execution);
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const busy = Boolean(execution && !["idle", "complete", "rejected"].includes(execution.phase));
  // When NEXUS ends with a question, put the cursor straight in the reply box.
  const asksQuestion = /\?\s*$/.test(String(answer || "").trim());

  useEffect(() => {
    if (asksQuestion) inputRef.current?.focus();
  }, [asksQuestion, answer]);

  const send = () => {
    const reply = text.trim().slice(0, MAX_REPLY);
    if (!reply || busy) return;
    setText("");
    void runCommand(reply);
  };

  return (
    <form
      className="result-reply-box"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <input
        ref={inputRef}
        value={text}
        maxLength={MAX_REPLY}
        onChange={(e) => setText(e.target.value)}
        placeholder={asksQuestion ? "Answer NEXUS here..." : "Reply to NEXUS..."}
        aria-label="Reply to NEXUS"
      />
      <button type="submit" disabled={!text.trim() || busy} aria-label="Send reply">
        <CornerDownLeft size={14} />
        Reply
      </button>
    </form>
  );
}
