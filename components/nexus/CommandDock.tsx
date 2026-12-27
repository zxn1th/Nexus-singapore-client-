"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, Check, Pause } from "lucide-react";
import { useNexus } from "@/lib/nexus/store";
import { NexusMark } from "./Primitives";

export default function CommandDock() {
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);
  const [submitted, setSubmitted] = useState("");
  const [showResult, setShowResult] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const execution = useNexus((s) => s.execution);
  const workspaceId = useNexus((s) => s.workspaceId);
  const run = useNexus((s) => s.runCommand);
  const open = useNexus((s) => s.openPanel);
  const realWorkspaces = useNexus((s) => s.workspaces);
  const realWorkforce = useNexus((s) => s.workforce);

  const busy = !!execution && !["complete", "idle", "rejected"].includes(execution.phase);
  const workspace = realWorkspaces.find((w) => w.id === workspaceId);
  const isPersonal = workspace && workspace.type === "PERSONAL";

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (
        event.key === "/" &&
        !(event.target instanceof HTMLInputElement) &&
        !(event.target instanceof HTMLTextAreaElement)
      ) {
        event.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  // "Try it" links elsewhere in NEXUS open this page with ?ask=<question>. The question is typed
  // into the box for the user to read and send; it is never sent automatically.
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      const ask = (url.searchParams.get("ask") || "").trim().slice(0, 300);
      if (!ask) return;
      setText(ask);
      setFocused(true);
      input.current?.focus();
      url.searchParams.delete("ask");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    } catch {
      // A malformed URL just means no pre-filled question.
    }
  }, []);

  useEffect(() => {
    if (!submitted) return;
    const timer = setTimeout(() => setSubmitted(""), 900);
    return () => clearTimeout(timer);
  }, [submitted]);

  useEffect(() => {
    if (!execution || !["complete", "rejected"].includes(execution.phase)) return;
    setShowResult(true);
    const timer = setTimeout(() => setShowResult(false), 9000);
    return () => clearTimeout(timer);
  }, [execution?.phase]);

  const BUSINESS_WORKFLOWS = [
    { label: "Research my competitors", command: "Research our key competitors, analyze their positioning, and identify our top differentiation opportunities." },
    { label: "Create a marketing campaign", command: "Create a complete marketing campaign including viral hook formulations, content pillars, and launch timeline." },
    { label: "Produce a video", command: "Script a high-retention video concept with a 3-second hook window, timed beat sheet, and caption package." },
    { label: "Manage my business tasks", command: "Analyze active workspace deliverables, prioritize operational action items, and create a structured roadmap." },
  ];

  const suggestions = BUSINESS_WORKFLOWS;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!text.trim() || busy) return;
    const command = text.trim();
    setSubmitted(command);
    setText("");
    setFocused(false);
    void run(command);
  };

  const contextLabel = workspace ? workspace.name : "NEXUS · GLOBAL";

  return (
    <section className={`command-region ${busy ? "is-executing" : ""} ${focused ? "is-focused" : ""}`} aria-label="Direct your workforce">
      {submitted && <span className="command-echo" aria-hidden="true">{submitted}</span>}
      {focused && !text && !busy && (
        <div className="command-suggestions" onMouseDown={(e) => e.preventDefault()}>
          <div style={{ padding: "6px 12px", fontSize: "11px", fontWeight: 600, color: "var(--muted)", borderBottom: "1px solid rgba(255,255,255,0.06)", letterSpacing: "0.05em" }}>
            WHAT WOULD YOU LIKE NEXUS TO ACCOMPLISH?
          </div>
          {suggestions.map((s) => (
            <button
              key={s.label}
              onClick={() => {
                setText(s.command);
                input.current?.focus();
              }}
            >
              {s.label}
              <span>↗</span>
            </button>
          ))}
        </div>
      )}
      {busy && execution ? (
        <button
          className={`execution-surface ${execution.phase === "review" ? "review" : ""}`}
          aria-live="polite"
          onClick={() => open(execution.phase === "review" ? "approvals" : "result")}
        >
          <span className="execution-glyph">
            {execution.phase === "review" ? <Pause size={16} /> : <NexusMark size={23} />}
          </span>
          <span>
            <strong>{execution.phase === "review" ? "AWAITING YOUR DECISION" : execution.label.toUpperCase()}</strong>
            <small>
              {execution.agentIds.length > 0
                ? execution.agentIds
                    .map((id) => realWorkforce.find((a) => a.id === id || a.agentKey === id)?.name || id)
                    .join(" + ")
                : "NEXUS Core"}
            </small>
          </span>
          <span className="execution-open">↗</span>
        </button>
      ) : (
        <>
          {showResult && execution && (
            <button className="settled-execution" onClick={() => open("result")}>
              <Check size={12} />
              {execution.phase === "rejected" ? "Instruction halted" : "Work completed"}
              <span>View result ↗</span>
            </button>
          )}
          <form className="command-line" onSubmit={handleSubmit}>
            <NexusMark size={22} />
            <label htmlFor="nexus-command" className="sr-only">
              Your instruction to NEXUS
            </label>
            <input
              id="nexus-command"
              ref={input}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder="Ask NEXUS anything… (e.g. summarise a file or plan a workflow)"
              maxLength={600}
              autoComplete="off"
              disabled={busy}
            />
            <button className="submit-command" type="submit" disabled={!text.trim() || busy} aria-label="Send instruction">
              <ArrowUp size={15} />
            </button>
          </form>
        </>
      )}
      <div className="command-caption">
        <span>{contextLabel}</span>
        <span>
          Singapore Standard · Asia/Singapore
          {!busy && (
            <>
              {" "}· <kbd>/</kbd>
            </>
          )}
        </span>
      </div>
    </section>
  );
}
