"use client";

import { errorMessage } from "@/lib/error-message";
import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  Terminal as TerminalIcon,
  Play,
  Square,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Copy,
  Check,
} from "lucide-react";
import type { SandboxProcessState, WorkspaceFileInfo } from "@/lib/nexus/execution-lab/types";

interface ExecutionTerminalTabProps {
  workspaceId: string;
  runId: string;
  initialCommand?: string;
}

export default function ExecutionTerminalTab({
  workspaceId,
  runId,
  initialCommand,
}: ExecutionTerminalTabProps) {
  const [command, setCommand] = useState(initialCommand || "");
  const [activeProcess, setActiveProcess] = useState<SandboxProcessState | null>(null);
  const [history, setHistory] = useState<SandboxProcessState[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const pollRef = useRef<NodeJS.Timeout | null>(null);
  const terminalEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Auto-scroll terminal on new history
  const scrollToBottom = () => {
    terminalEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [history, isRunning]);

  // Pick up a file selected elsewhere in the execution window.
  const [lastInitialCommand, setLastInitialCommand] = useState(initialCommand);
  if (initialCommand !== lastInitialCommand) {
    setLastInitialCommand(initialCommand);
    if (initialCommand) setCommand(initialCommand);
  }
  useEffect(() => {
    if (initialCommand) inputRef.current?.focus();
  }, [initialCommand]);

  // Poll active process state
  const pollStatus = async (procId: string) => {
    try {
      const res = await fetch(
        `/api/workspaces/${workspaceId}/execution-lab/terminal/status?runId=${runId}&processId=${procId}`
      );
      if (!res.ok) return;
      const data: { process: SandboxProcessState } = await res.json();
      if (data.process) {
        setActiveProcess(data.process);
        setHistory((prev) => {
          const idx = prev.findIndex((p) => p.processId === data.process.processId);
          if (idx >= 0) {
            const next = [...prev];
            next[idx] = data.process;
            return next;
          }
          return [...prev, data.process];
        });

        if (
          data.process.status === "SUCCEEDED" ||
          data.process.status === "COMPLETED" ||
          data.process.status === "FAILED" ||
          data.process.status === "TIMED_OUT" ||
          data.process.status === "CANCELLED"
        ) {
          setIsRunning(false);
          if (pollRef.current) {
            clearInterval(pollRef.current);
            pollRef.current = null;
          }
        }
      }
    } catch (e) {
      console.error("Poll status error:", e);
    }
  };

  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  const handleRunCommand = async (cmdToRun: string) => {
    if (!cmdToRun.trim() || isRunning) return;

    setError(null);
    setIsRunning(true);
    setCommand("");

    try {
      const res = await fetch(`/api/workspaces/${workspaceId}/execution-lab/terminal/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          runId,
          command: cmdToRun.trim(),
        }),
      });

      const data: { process?: SandboxProcessState; error?: string } = await res.json();
      if (!res.ok || !data.process) {
        setError(data.error || "Failed to start command execution.");
        setIsRunning(false);
        return;
      }

      const proc: SandboxProcessState = data.process;
      setActiveProcess(proc);
      setHistory((prev) => [...prev, proc]);

      if (proc.status === "RUNNING") {
        pollRef.current = setInterval(() => {
          pollStatus(proc.processId);
        }, 800);
      } else {
        setIsRunning(false);
      }
    } catch (err) {
      setError(errorMessage(err, "Network error launching command."));
      setIsRunning(false);
    }
  };

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    handleRunCommand(command);
  };

  const handleCancel = async () => {
    if (!activeProcess?.processId) return;
    try {
      const res = await fetch(`/api/workspaces/${workspaceId}/execution-lab/terminal/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          runId,
          processId: activeProcess.processId,
        }),
      });
      const data: { process?: SandboxProcessState; error?: string } = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to stop the command.");
      if (data.process) {
        setActiveProcess(data.process);
      }
      setIsRunning(false);
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    } catch (e) {
      console.error("Failed to cancel process:", e);
    }
  };

  const handleCopy = (procId: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(procId);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const [workspaceFiles, setWorkspaceFiles] = useState<string[]>([]);

  useEffect(() => {
    fetch(`/api/workspaces/${workspaceId}/execution-lab/files?runId=${runId}`)
      .then(async res => res.ok ? await res.json() as { files?: WorkspaceFileInfo[] } : {})
      .then(d => {
        if (d.files && Array.isArray(d.files)) {
          setWorkspaceFiles(d.files.map((f) => f.name));
        }
      })
      .catch(() => {});
  }, [workspaceId, runId]);

  const quickCommands = useMemo(() => {
    const list: Array<{ label: string; cmd: string }> = [];

    const pyFiles = workspaceFiles.filter((f) => f.endsWith(".py"));
    if (pyFiles.length > 0) {
      pyFiles.slice(0, 2).forEach((f) => {
        list.push({ label: `Run ${f}`, cmd: `python ${f}` });
      });
    } else {
      list.push({ label: "Run Calculator", cmd: "python calculator.py" });
    }

    const jsFiles = workspaceFiles.filter((f) => f.endsWith(".js"));
    if (jsFiles.length > 0) {
      jsFiles.slice(0, 2).forEach((f) => {
        list.push({ label: `Run ${f}`, cmd: `node ${f}` });
      });
    }

    list.push({ label: "Python Test", cmd: "python -c \"print('Hello from NEXUS Python sandbox!')\"" });
    list.push({ label: "List Files", cmd: "ls -la" });
    list.push({ label: "Python Version", cmd: "python --version" });
    list.push({ label: "Node Version", cmd: "node -v" });

    return list;
  }, [workspaceFiles]);

  return (
    <div className="lab-terminal-container">
      {/* Terminal Toolbar */}
      <div className="lab-terminal-toolbar">
        <div className="lab-terminal-title">
          <TerminalIcon size={14} style={{ color: "#00E5FF" }} />
          <span>Sandbox Shell Terminal</span>
          <span className="lab-terminal-badge">
            Workspace: {workspaceId.slice(0, 10)}
          </span>
          <span className="lab-terminal-badge" style={{ color: "#a594fd" }}>
            Run #{runId.slice(0, 8)}
          </span>
        </div>

        <div className="lab-terminal-actions">
          {isRunning && (
            <button
              onClick={handleCancel}
              className="lab-terminal-btn danger"
              title="Terminate running command"
            >
              <Square size={11} style={{ fill: "currentColor" }} />
              <span>Cancel Process</span>
            </button>
          )}

          {history.length > 0 && (
            <button
              onClick={() => {
                setHistory([]);
                setActiveProcess(null);
              }}
              className="lab-terminal-btn"
              title="Clear terminal history"
            >
              <Trash2 size={11} />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      {/* Terminal Output Scroll Area */}
      <div className="lab-terminal-output">
        {history.length === 0 && (
          <div className="lab-terminal-empty">
            <p style={{ color: "#94a3b8", fontSize: "13px", fontWeight: 500, marginBottom: "8px" }}>
              ⚡ Isolated Execution Sandbox Ready
            </p>
            <p>
              Execute Python scripts, Node.js programs, or filesystem inspection commands safely in this workspace.
              <br />
              Click any quick action below or type a command to begin.
            </p>
          </div>
        )}

        {history.map((item) => {
          const isSuccess = item.status === "SUCCEEDED" || item.status === "COMPLETED";
          const isFailed = item.status === "FAILED" || item.status === "TIMED_OUT";
          const isProcRunning = item.status === "RUNNING";

          return (
            <div key={item.processId} className="lab-terminal-card">
              {/* Command Header */}
              <div className="lab-terminal-card-head">
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <span className="lab-terminal-prompt-sym">nexus@sandbox:~$</span>
                  <span className="lab-terminal-cmd-txt">{item.command}</span>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {isProcRunning && (
                    <span className="lab-status-pill lab-status-running">
                      <RefreshCw size={10} style={{ animation: "spin 1s linear infinite" }} />
                      RUNNING
                    </span>
                  )}
                  {isSuccess && (
                    <span className="lab-status-pill lab-status-success">
                      <CheckCircle2 size={10} />
                      EXIT: 0
                    </span>
                  )}
                  {isFailed && (
                    <span className="lab-status-pill lab-status-failed">
                      <AlertTriangle size={10} />
                      {item.status} {item.exitCode !== null ? `(${item.exitCode})` : ""}
                    </span>
                  )}
                  {item.status === "CANCELLED" && (
                    <span className="lab-status-pill lab-status-cancelled">
                      CANCELLED
                    </span>
                  )}

                  <button
                    onClick={() => handleCopy(item.processId, item.stdout + (item.stderr ? `\n${item.stderr}` : ""))}
                    className="lab-terminal-btn"
                    style={{ padding: "2px 6px" }}
                    title="Copy command output"
                  >
                    {copiedId === item.processId ? (
                      <Check size={11} style={{ color: "#69F0AE" }} />
                    ) : (
                      <Copy size={11} />
                    )}
                  </button>
                </div>
              </div>

              {/* Stdout / Stderr Stream */}
              <div className="lab-terminal-stream">
                {item.stdout && <div className="lab-stream-stdout">{item.stdout}</div>}
                {item.stderr && <div className="lab-stream-stderr">{item.stderr}</div>}
                {!item.stdout && !item.stderr && isProcRunning && (
                  <div style={{ color: "#64748b", fontStyle: "italic" }}>
                    Executing in isolated sandbox environment...
                  </div>
                )}
                {!item.stdout && !item.stderr && !isProcRunning && (
                  <div style={{ color: "#64748b", fontStyle: "italic" }}>
                    (Command exited without producing standard output)
                  </div>
                )}
                {(item.isTruncated || item.truncated) && (
                  <div
                    style={{
                      marginTop: "6px",
                      fontSize: "10px",
                      color: "#fbbf24",
                      background: "rgba(251, 191, 36, 0.1)",
                      border: "1px solid rgba(251, 191, 36, 0.25)",
                      padding: "4px 8px",
                      borderRadius: "4px",
                    }}
                  >
                    [OUTPUT BOUNDED: Output exceeded buffer limit and was truncated]
                  </div>
                )}
              </div>
            </div>
          );
        })}
        <div ref={terminalEndRef} />
      </div>

      {/* Error Message */}
      {error && (
        <div
          style={{
            padding: "8px 14px",
            background: "rgba(239, 68, 68, 0.12)",
            borderTop: "1px solid rgba(239, 68, 68, 0.25)",
            color: "#fca5a5",
            fontSize: "11px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <span>{error}</span>
          <button
            onClick={() => setError(null)}
            style={{ color: "#f87171", cursor: "pointer", background: "none", border: "none" }}
          >
            ✕
          </button>
        </div>
      )}

      {/* Quick Command Chips */}
      <div className="lab-terminal-chips-row">
        <span style={{ fontSize: "10px", color: "#64748b", textTransform: "uppercase", letterSpacing: "0.06em", marginRight: "4px" }}>
          Quick:
        </span>
        {quickCommands.map((q: { label: string; cmd: string }, idx: number) => (
          <button
            key={idx}
            className="lab-chip-btn"
            onClick={() => handleRunCommand(q.cmd)}
            disabled={isRunning}
            title={`Run: ${q.cmd}`}
          >
            <Play size={9} style={{ color: "#00E5FF" }} />
            <span>{q.label}</span>
          </button>
        ))}
      </div>

      {/* Command Input Prompt */}
      <form onSubmit={handleSubmit} className="lab-terminal-input-bar">
        <span className="lab-terminal-prompt-sym">nexus@sandbox:~$</span>
        <input
          ref={inputRef}
          type="text"
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          placeholder={
            isRunning
              ? "Command currently executing in sandbox..."
              : "Enter command (e.g. python calculator.py, ls, or node script.js)"
          }
          disabled={isRunning}
          className="lab-terminal-input-field"
          autoFocus
        />
        <button
          type="submit"
          disabled={isRunning || !command.trim()}
          className="lab-terminal-run-submit"
        >
          {isRunning ? (
            <RefreshCw size={12} style={{ animation: "spin 1s linear infinite" }} />
          ) : (
            <Play size={12} />
          )}
          <span>Run</span>
        </button>
      </form>
    </div>
  );
}
