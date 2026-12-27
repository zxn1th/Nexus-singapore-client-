"use client";

import { useState, useEffect, useMemo } from "react";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Bot,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  Layers,
  Maximize2,
  Minimize2,
  Network,
  Plug,
  RefreshCw,
  Route,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  X,
  Zap,
} from "lucide-react";
import { useNexus } from "@/lib/nexus/store";
import { NexusMark } from "./Primitives";
import type { Artifact, ExecutionTimelineEvent, ToolRouteItem } from "@/lib/nexus/types";
import {
  decidePendingAction,
  describeDecidedAction,
  executionAfterDecision,
  type ApprovalDecision,
} from "@/lib/nexus/pending-approval-client";

const APPROVAL_OUTCOME_VISIBLE_MS = 2000;

interface NexusBotExecutionPanelProps {
  onClose?: () => void;
}

export default function NexusBotExecutionPanel({ onClose }: NexusBotExecutionPanelProps) {
  const execution = useNexus((s) => s.execution);
  const workforce = useNexus((s) => s.workforce);
  const workspaces = useNexus((s) => s.workspaces);
  const workspaceId = useNexus((s) => s.workspaceId);

  const [activeTab, setActiveTab] = useState<"overview" | "approvals" | "timeline" | "routes" | "deliverables" | "audit">("overview");
  const [isExpanded, setIsExpanded] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [copiedId, setCopiedId] = useState(false);
  const [previewArtifact, setPreviewArtifact] = useState<Artifact | null>(null);
  const [approvalResolving, setApprovalResolving] = useState(false);
  const [approvalFeedback, setApprovalFeedback] = useState<string | null>(null);
  const [timelineFilter, setTimelineFilter] = useState<"all" | "tools" | "milestones">("all");

  // Listen for open-tab events from floating HUD tags
  useEffect(() => {
    const handler = (e: Event) => {
      const custom = e as CustomEvent<{ tab?: string }>;
      if (custom.detail?.tab) {
        setActiveTab(custom.detail.tab as any);
      }
    };
    window.addEventListener("nexus:open-tab", handler);
    return () => window.removeEventListener("nexus:open-tab", handler);
  }, []);

  // Auto-switch to approvals tab when approval is required
  useEffect(() => {
    if (execution?.pendingApproval || execution?.phase === "review") {
      setActiveTab("approvals");
    }
  }, [execution?.pendingApproval, execution?.phase]);

  // Active workspace metadata
  const currentWs = workspaces.find((w) => w.id === (execution?.workspaceId || workspaceId));
  const wsType = currentWs?.type || "PERSONAL";
  const wsName = currentWs?.name || "Personal Workspace";

  // Active specialist metadata
  const specialist = useMemo(() => {
    if (!execution?.agentIds || execution.agentIds.length === 0) return null;
    const rawId = execution.agentIds[0];
    return (
      workforce.find((a) => a.id === rawId || a.agentKey === rawId) || {
        displayName: execution.specialistName || "Nexus Specialist",
        name: execution.specialistName || "Specialist Agent",
        role: execution.specialistRole || "Autonomous Task Execution",
        visualSignature: "#00E5FF",
      }
    );
  }, [execution?.agentIds, execution?.specialistName, execution?.specialistRole, workforce]);

  // Live stopwatch timer driven by real start time
  useEffect(() => {
    if (!execution?.startedAt) return;
    const start = new Date(execution.startedAt).getTime();

    const isRunning = !["complete", "rejected"].includes(execution.phase);
    if (!isRunning) {
      setElapsedMs(Math.max(120, Date.now() - start));
      return;
    }

    const interval = setInterval(() => {
      setElapsedMs(Math.max(0, Date.now() - start));
    }, 100);

    return () => clearInterval(interval);
  }, [execution?.phase, execution?.startedAt]);

  const formattedTimer = useMemo(() => {
    const totalSeconds = Math.floor(elapsedMs / 1000);
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    const tenths = Math.floor((elapsedMs % 1000) / 100);
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}s`;
  }, [elapsedMs]);

  // Download artifact utility
  const handleDownloadArtifact = (artifact: Artifact) => {
    const blob = new Blob([artifact.content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = artifact.name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Decide the PendingAction this command queued (approve runs it once; reject marks it REJECTED).
  const handleResolveApproval = async (decision: ApprovalDecision) => {
    const pendingActionId = execution?.pendingApproval?.pendingActionId;
    if (!execution || !pendingActionId) return;
    setApprovalResolving(true);
    setApprovalFeedback(null);
    try {
      const action = await decidePendingAction({ workspaceId: execution.workspaceId, pendingActionId, decision });
      const outcome = describeDecidedAction(action);
      setApprovalFeedback(outcome.ok ? outcome.message : `Error: ${outcome.message}`);
      // Leave the outcome on screen briefly, then close the approval prompt.
      setTimeout(() => {
        useNexus.setState((s) => ({
          execution: s.execution ? executionAfterDecision(s.execution, decision, outcome.message) : null,
        }));
        setApprovalFeedback(null);
      }, APPROVAL_OUTCOME_VISIBLE_MS);
    } catch (e: any) {
      setApprovalFeedback(`Error: ${e.message}`);
    } finally {
      setApprovalResolving(false);
    }
  };

  // Filtered timeline events
  const filteredTimeline = useMemo(() => {
    if (!execution?.timeline) return [];
    if (timelineFilter === "tools") return execution.timeline.filter((e) => e.toolKey || e.connectorName);
    if (timelineFilter === "milestones") return execution.timeline.filter((e) => e.status === "SUCCEEDED" || e.status === "APPROVAL_REQUIRED");
    return execution.timeline;
  }, [execution?.timeline, timelineFilter]);

  if (!execution) {
    return (
      <div className="nexus-execution-panel empty" style={{ padding: "40px 20px", textAlign: "center" }}>
        <div className="nexus-pulse-emblem" style={{ margin: "0 auto 16px" }}>
          <NexusMark size={32} />
        </div>
        <h4 style={{ color: "#e8e7ef", fontSize: "15px", fontWeight: 600, letterSpacing: "-0.01em" }}>
          NexusBot Operational Runtime
        </h4>
        <p style={{ color: "var(--muted)", fontSize: "12px", maxWidth: "340px", margin: "8px auto 20px", lineHeight: 1.6 }}>
          Direct your workforce from Command Centre. Live agent routing, real tool invocations, approval gates, and verified deliverables stream here.
        </p>
      </div>
    );
  }

  const isBusy = !["complete", "rejected"].includes(execution.phase);
  const isFailed = execution.phase === "rejected";
  const isVerified = execution.status === "VERIFIED" || execution.verification?.verified;
  const isApprovalRequired = execution.phase === "review" || execution.status === "NEEDS_APPROVAL" || Boolean(execution.pendingApproval);

  // Build genuine stages reflecting real state
  const stages = [
    { key: "routing", label: "Goal Intake & Structured Router", status: execution.phase !== "routing" ? "COMPLETE" : "ACTIVE" },
    { key: "specialist", label: "Specialist & Permission Roster", status: ["executing", "returning", "complete"].includes(execution.phase) ? "COMPLETE" : execution.phase === "routing" ? "ACTIVE" : "PENDING" },
    { key: "tools", label: "Connector Gateway & Tool Invocations", status: ["returning", "complete"].includes(execution.phase) ? "COMPLETE" : execution.phase === "executing" ? "ACTIVE" : "PENDING" },
    { key: "verification", label: "Deterministic Verification", status: execution.phase === "complete" ? "COMPLETE" : execution.phase === "returning" ? "ACTIVE" : "PENDING" },
    { key: "deliverable", label: "Deliverable Finalization", status: execution.phase === "complete" ? "COMPLETE" : "PENDING" },
  ];

  return (
    <div
      className={`nexus-bot-execution-panel ${isExpanded ? "expanded" : ""} ${isBusy ? "is-running" : ""} ${isApprovalRequired ? "needs-approval" : ""}`}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "14px",
        color: "#e8e7ef",
        fontFamily: "var(--font-sans, system-ui, sans-serif)",
      }}
    >
      {/* =========================================================================
          A. ACTIVE TASK HEADER (Section 2.A of Client Spec)
          ========================================================================= */}
      <div
        style={{
          background: "linear-gradient(135deg, rgba(16, 22, 38, 0.95), rgba(10, 14, 24, 0.85))",
          border: isApprovalRequired
            ? "1px solid rgba(255, 179, 0, 0.45)"
            : isFailed
            ? "1px solid rgba(255, 82, 82, 0.4)"
            : isVerified
            ? "1px solid rgba(0, 229, 255, 0.4)"
            : "1px solid rgba(149, 133, 240, 0.25)",
          borderRadius: "14px",
          padding: "14px 16px",
          boxShadow: isApprovalRequired
            ? "0 0 20px rgba(255, 179, 0, 0.12)"
            : "0 4px 20px rgba(0, 0, 0, 0.4)",
          position: "relative",
          overflow: "hidden",
        }}
      >
        {/* Glow Accent Bar */}
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: "2px",
            background: isApprovalRequired
              ? "linear-gradient(90deg, #ffb300, #ff8f00)"
              : isFailed
              ? "linear-gradient(90deg, #ff5252, #d50000)"
              : isVerified
              ? "linear-gradient(90deg, #00E5FF, #69F0AE)"
              : "linear-gradient(90deg, #00E5FF, #9585f0)",
          }}
        />

        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <div
              style={{
                width: "32px",
                height: "32px",
                borderRadius: "8px",
                background: "rgba(0, 229, 255, 0.12)",
                border: "1px solid rgba(0, 229, 255, 0.3)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#00E5FF",
                flexShrink: 0,
              }}
            >
              <NexusMark size={18} />
            </div>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span style={{ fontSize: "11px", fontWeight: 700, letterSpacing: "0.06em", color: "#00E5FF", textTransform: "uppercase" }}>
                  NEXUSBOT RUNTIME
                </span>
                <span
                  style={{
                    fontSize: "9.5px",
                    padding: "2px 6px",
                    borderRadius: "4px",
                    background: isApprovalRequired
                      ? "rgba(255, 179, 0, 0.18)"
                      : isFailed
                      ? "rgba(255, 82, 82, 0.18)"
                      : isVerified
                      ? "rgba(105, 240, 174, 0.15)"
                      : "rgba(0, 229, 255, 0.15)",
                    color: isApprovalRequired
                      ? "#ffb300"
                      : isFailed
                      ? "#ff5252"
                      : isVerified
                      ? "#69F0AE"
                      : "#00E5FF",
                    border: "1px solid currentColor",
                    fontWeight: 600,
                  }}
                >
                  {isApprovalRequired ? "AWAITING APPROVAL" : isFailed ? "FAILED" : isVerified ? "VERIFIED DELIVERABLE" : isBusy ? "RUNNING" : "COMPLETED"}
                </span>
              </div>
              <h3 style={{ fontSize: "14px", fontWeight: 600, color: "#ffffff", margin: "4px 0 0", letterSpacing: "-0.01em" }}>
                {execution.label || execution.command}
              </h3>
            </div>
          </div>

          {/* Controls & Stopwatch */}
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "5px",
                padding: "3px 8px",
                borderRadius: "6px",
                background: "rgba(0, 0, 0, 0.4)",
                border: "1px solid rgba(255, 255, 255, 0.08)",
                fontSize: "11px",
                fontFamily: "monospace",
                color: "#00E5FF",
              }}
              title="Real elapsed execution time"
            >
              <Clock size={11} />
              <span>{formattedTimer}</span>
            </div>

            <button
              onClick={() => setIsExpanded(!isExpanded)}
              style={{
                width: "26px",
                height: "26px",
                borderRadius: "6px",
                background: "rgba(255, 255, 255, 0.04)",
                border: "1px solid rgba(255, 255, 255, 0.1)",
                color: "#9594a8",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
              }}
              title={isExpanded ? "Standard width" : "Expand panel"}
            >
              {isExpanded ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
            </button>

            {onClose && (
              <button
                onClick={onClose}
                style={{
                  width: "26px",
                  height: "26px",
                  borderRadius: "6px",
                  background: "rgba(255, 255, 255, 0.04)",
                  border: "1px solid rgba(255, 255, 255, 0.1)",
                  color: "#9594a8",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                }}
                title="Close panel"
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>

        {/* Header Metadata Chips */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "16px",
            marginTop: "10px",
            paddingTop: "10px",
            borderTop: "1px solid rgba(255, 255, 255, 0.06)",
            fontSize: "11px",
            color: "#9594a8",
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
            <span style={{ color: "#6a697d" }}>Run ID:</span>
            <code style={{ color: "#00E5FF", fontFamily: "monospace", fontSize: "10.5px" }}>
              {execution.id.slice(0, 12)}
            </code>
            <button
              onClick={() => {
                void navigator.clipboard.writeText(execution.id);
                setCopiedId(true);
                setTimeout(() => setCopiedId(false), 1500);
              }}
              style={{ background: "transparent", border: "none", color: "#6a697d", cursor: "pointer", padding: "1px 2px" }}
              title="Copy full execution ID"
            >
              {copiedId ? <Check size={10} style={{ color: "#69F0AE" }} /> : <Copy size={10} />}
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
            <span style={{ color: "#6a697d" }}>Workspace:</span>
            <span style={{ color: "#e8e7ef", fontWeight: 500 }}>{wsName}</span>
            <span style={{ fontSize: "9px", padding: "1px 5px", borderRadius: "3px", background: "rgba(255, 255, 255, 0.06)", color: "#a594fd" }}>
              {wsType}
            </span>
          </div>

          {specialist && (
            <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
              <span style={{ color: "#6a697d" }}>Specialist:</span>
              <span style={{ color: "#00E5FF", fontWeight: 500 }}>{specialist.displayName || specialist.name}</span>
            </div>
          )}
        </div>
      </div>

      {/* =========================================================================
          MULTIPLE DEDICATED TABS BAR
          ========================================================================= */}
      <div
        style={{
          display: "flex",
          gap: "4px",
          background: "rgba(10, 14, 24, 0.7)",
          padding: "3px",
          borderRadius: "8px",
          border: "1px solid rgba(255, 255, 255, 0.06)",
          overflowX: "auto",
        }}
      >
        <button
          onClick={() => setActiveTab("overview")}
          style={{
            flex: 1,
            padding: "6px 8px",
            borderRadius: "6px",
            fontSize: "11px",
            fontWeight: 500,
            border: "none",
            background: activeTab === "overview" ? "rgba(0, 229, 255, 0.15)" : "transparent",
            color: activeTab === "overview" ? "#00E5FF" : "#9594a8",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "4px",
            whiteSpace: "nowrap",
          }}
        >
          <Cpu size={12} />
          <span>Overview</span>
        </button>

        <button
          onClick={() => setActiveTab("approvals")}
          style={{
            flex: 1,
            padding: "6px 8px",
            borderRadius: "6px",
            fontSize: "11px",
            fontWeight: 500,
            border: "none",
            background: activeTab === "approvals" ? "rgba(255, 179, 0, 0.18)" : "transparent",
            color: activeTab === "approvals" ? "#ffb300" : isApprovalRequired ? "#ffb300" : "#9594a8",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "4px",
            whiteSpace: "nowrap",
          }}
        >
          <ShieldAlert size={12} />
          <span>Approvals {isApprovalRequired && <span style={{ width: "6px", height: "6px", borderRadius: "50%", background: "#ffb300" }} />}</span>
        </button>

        <button
          onClick={() => setActiveTab("timeline")}
          style={{
            flex: 1,
            padding: "6px 8px",
            borderRadius: "6px",
            fontSize: "11px",
            fontWeight: 500,
            border: "none",
            background: activeTab === "timeline" ? "rgba(149, 133, 240, 0.18)" : "transparent",
            color: activeTab === "timeline" ? "#c3b5ff" : "#9594a8",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "4px",
            whiteSpace: "nowrap",
          }}
        >
          <Activity size={12} />
          <span>Timeline</span>
        </button>

        <button
          onClick={() => setActiveTab("routes")}
          style={{
            flex: 1,
            padding: "6px 8px",
            borderRadius: "6px",
            fontSize: "11px",
            fontWeight: 500,
            border: "none",
            background: activeTab === "routes" ? "rgba(0, 229, 255, 0.15)" : "transparent",
            color: activeTab === "routes" ? "#00E5FF" : "#9594a8",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "4px",
            whiteSpace: "nowrap",
          }}
        >
          <Route size={12} />
          <span>Routes ({execution.toolRoutes?.length || 0})</span>
        </button>

        <button
          onClick={() => setActiveTab("deliverables")}
          style={{
            flex: 1,
            padding: "6px 8px",
            borderRadius: "6px",
            fontSize: "11px",
            fontWeight: 500,
            border: "none",
            background: activeTab === "deliverables" ? "rgba(105, 240, 174, 0.15)" : "transparent",
            color: activeTab === "deliverables" ? "#69F0AE" : "#9594a8",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "4px",
            whiteSpace: "nowrap",
          }}
        >
          <FileCheck2 size={12} />
          <span>Deliverables ({execution.artifacts?.length || 0})</span>
        </button>

        <button
          onClick={() => setActiveTab("audit")}
          style={{
            flex: 1,
            padding: "6px 8px",
            borderRadius: "6px",
            fontSize: "11px",
            fontWeight: 500,
            border: "none",
            background: activeTab === "audit" ? "rgba(255, 255, 255, 0.1)" : "transparent",
            color: activeTab === "audit" ? "#ffffff" : "#9594a8",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "4px",
            whiteSpace: "nowrap",
          }}
        >
          <ShieldCheck size={12} />
          <span>Audit</span>
        </button>
      </div>

      {/* =========================================================================
          TAB 1: OVERVIEW & LIVE STAGES
          ========================================================================= */}
      {activeTab === "overview" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {/* Active Specialist Card */}
          {specialist && (
            <div
              style={{
                background: "rgba(14, 18, 30, 0.8)",
                border: "1px solid rgba(0, 229, 255, 0.2)",
                borderRadius: "12px",
                padding: "14px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                <div
                  style={{
                    width: "36px",
                    height: "36px",
                    borderRadius: "50%",
                    background: "rgba(0, 229, 255, 0.15)",
                    border: "1px solid #00E5FF",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "#00E5FF",
                  }}
                >
                  <Bot size={18} />
                </div>
                <div>
                  <div style={{ fontSize: "13px", fontWeight: 600, color: "#ffffff" }}>
                    {specialist.displayName || specialist.name}
                  </div>
                  <div style={{ fontSize: "11px", color: "var(--muted)", marginTop: "2px" }}>
                    {specialist.role || "Operational Specialist"}
                  </div>
                </div>
              </div>

              <span
                style={{
                  fontSize: "10.5px",
                  padding: "3px 8px",
                  borderRadius: "999px",
                  background: isBusy ? "rgba(0, 229, 255, 0.15)" : "rgba(105, 240, 174, 0.15)",
                  color: isBusy ? "#00E5FF" : "#69F0AE",
                  border: isBusy ? "1px solid rgba(0, 229, 255, 0.3)" : "1px solid rgba(105, 240, 174, 0.3)",
                  fontWeight: 600,
                  display: "flex",
                  alignItems: "center",
                  gap: "4px",
                }}
              >
                <span
                  style={{
                    width: "6px",
                    height: "6px",
                    borderRadius: "50%",
                    background: "currentColor",
                    animation: isBusy ? "pulse 1.2s infinite" : "none",
                  }}
                />
                {isBusy ? "ACTIVE" : "STANDBY"}
              </span>
            </div>
          )}

          {/* Real Operational Stage Progression */}
          <div
            style={{
              background: "rgba(10, 14, 24, 0.85)",
              border: "1px solid rgba(255, 255, 255, 0.08)",
              borderRadius: "12px",
              padding: "16px",
            }}
          >
            <div style={{ fontSize: "11px", fontWeight: 700, letterSpacing: "0.06em", color: "#a594fd", textTransform: "uppercase", marginBottom: "12px" }}>
              GENUINE RUNTIME STAGES
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {stages.map((st, idx) => {
                const isComplete = st.status === "COMPLETE";
                const isActive = st.status === "ACTIVE";
                return (
                  <div
                    key={st.key}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "10px",
                      opacity: isComplete || isActive ? 1 : 0.4,
                    }}
                  >
                    <div
                      style={{
                        width: "22px",
                        height: "22px",
                        borderRadius: "50%",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: "11px",
                        fontWeight: 600,
                        background: isComplete
                          ? "rgba(105, 240, 174, 0.2)"
                          : isActive
                          ? "rgba(0, 229, 255, 0.25)"
                          : "rgba(255, 255, 255, 0.05)",
                        color: isComplete ? "#69F0AE" : isActive ? "#00E5FF" : "#6a697d",
                        border: isComplete
                          ? "1px solid #69F0AE"
                          : isActive
                          ? "1px solid #00E5FF"
                          : "1px solid rgba(255, 255, 255, 0.1)",
                        flexShrink: 0,
                      }}
                    >
                      {isComplete ? <Check size={12} /> : idx + 1}
                    </div>
                    <span style={{ fontSize: "12.5px", color: isActive ? "#ffffff" : isComplete ? "#c3b5ff" : "#858591", fontWeight: isActive ? 600 : 400 }}>
                      {st.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Primary Result Response Display */}
          {execution.result && (
            <div
              style={{
                background: "rgba(14, 18, 28, 0.8)",
                border: "1px solid rgba(0, 229, 255, 0.2)",
                borderRadius: "12px",
                padding: "16px",
                maxHeight: isExpanded ? "600px" : "320px",
                overflowY: "auto",
              }}
            >
              <div style={{ fontSize: "11px", fontWeight: 700, letterSpacing: "0.06em", color: "#00E5FF", textTransform: "uppercase", marginBottom: "8px" }}>
                SYNTHESIZED RESULT
              </div>
              <div
                style={{
                  fontSize: "13px",
                  lineHeight: "1.7",
                  color: "#e8e7ef",
                  whiteSpace: "pre-wrap",
                }}
              >
                {execution.result}
              </div>
            </div>
          )}
        </div>
      )}

      {/* =========================================================================
          TAB 2: APPROVALS & RISK GOVERNANCE
          ========================================================================= */}
      {activeTab === "approvals" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {isApprovalRequired && execution.pendingApproval ? (
            <div
              style={{
                background: "radial-gradient(ellipse at top, rgba(255, 179, 0, 0.15), rgba(16, 20, 32, 0.95))",
                border: "1.5px solid rgba(255, 179, 0, 0.5)",
                borderRadius: "12px",
                padding: "16px",
                boxShadow: "0 0 25px rgba(255, 179, 0, 0.15)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
                <ShieldAlert size={18} style={{ color: "#ffb300" }} />
                <span style={{ fontSize: "11px", fontWeight: 700, letterSpacing: "0.08em", color: "#ffb300", textTransform: "uppercase" }}>
                  NEXUS APPROVAL GATEWAY · {execution.pendingApproval.riskLevel}
                </span>
              </div>

              <h4 style={{ fontSize: "14px", fontWeight: 600, color: "#ffffff", margin: "0 0 6px" }}>
                {execution.pendingApproval.summary}
              </h4>

              {execution.pendingApproval.details?.itemizedBreakdown && (
                <div
                  style={{
                    background: "rgba(0, 0, 0, 0.4)",
                    border: "1px solid rgba(255, 255, 255, 0.08)",
                    borderRadius: "8px",
                    padding: "10px 12px",
                    margin: "10px 0",
                    fontSize: "12px",
                  }}
                >
                  {execution.pendingApproval.details.itemizedBreakdown.map((item: any, i: number) => (
                    <div key={i} style={{ display: "flex", justifyContent: "space-between", padding: "3px 0", color: "#c5c4d6" }}>
                      <span>{item.item}</span>
                      <span style={{ fontFamily: "monospace", color: "#ffffff" }}>SGD ${item.amountSgd?.toFixed(2)}</span>
                    </div>
                  ))}
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      paddingTop: "6px",
                      marginTop: "6px",
                      borderTop: "1px solid rgba(255, 255, 255, 0.1)",
                      fontWeight: 600,
                      color: "#ffb300",
                    }}
                  >
                    <span>TOTAL COMMITMENT:</span>
                    <span style={{ fontFamily: "monospace", fontSize: "13px" }}>
                      SGD ${execution.pendingApproval.details.totalAmountSgd?.toFixed(2)}
                    </span>
                  </div>
                  <div style={{ fontSize: "10.5px", color: "#858591", marginTop: "4px" }}>
                    Payment Source: {execution.pendingApproval.details.paymentMethodMasked || "Unavailable"}
                  </div>
                </div>
              )}

              {approvalFeedback && (
                <p style={{ fontSize: "12px", color: approvalFeedback.startsWith("Error") ? "#ff5252" : "#69F0AE", margin: "8px 0" }}>
                  {approvalFeedback}
                </p>
              )}

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "12px" }}>
                <button
                  onClick={() => handleResolveApproval("REJECT")}
                  disabled={approvalResolving || Boolean(approvalFeedback && !approvalFeedback.startsWith("Error"))}
                  style={{
                    padding: "7px 14px",
                    borderRadius: "6px",
                    background: "rgba(255, 82, 82, 0.15)",
                    border: "1px solid rgba(255, 82, 82, 0.35)",
                    color: "#ff5252",
                    fontSize: "12px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Reject Action
                </button>
                <button
                  onClick={() => handleResolveApproval("APPROVE")}
                  disabled={approvalResolving || Boolean(approvalFeedback && !approvalFeedback.startsWith("Error"))}
                  style={{
                    padding: "7px 16px",
                    borderRadius: "6px",
                    background: "linear-gradient(135deg, #ffb300, #ff8f00)",
                    border: "none",
                    color: "#000000",
                    fontSize: "12px",
                    fontWeight: 700,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: "6px",
                  }}
                >
                  <Check size={14} />
                  <span>{approvalResolving ? "Authorizing..." : "Approve & Execute"}</span>
                </button>
              </div>
            </div>
          ) : (
            <div
              style={{
                background: "rgba(10, 14, 24, 0.8)",
                border: "1px solid rgba(255, 255, 255, 0.08)",
                borderRadius: "12px",
                padding: "20px",
                textAlign: "center",
              }}
            >
              <ShieldCheck size={28} style={{ color: "#69F0AE", margin: "0 auto 8px" }} />
              <div style={{ fontSize: "13px", fontWeight: 600, color: "#ffffff" }}>
                Zero Pending Authorization Gates
              </div>
              <p style={{ fontSize: "11.5px", color: "#858591", marginTop: "4px", lineHeight: 1.5 }}>
                Current task operations comply with configured RBAC policies. Actions requiring explicit human confirmation will automatically suspend here.
              </p>
            </div>
          )}

          {/* Risk Level Policy Matrix */}
          <div
            style={{
              background: "rgba(10, 14, 24, 0.7)",
              border: "1px solid rgba(255, 255, 255, 0.06)",
              borderRadius: "12px",
              padding: "14px",
            }}
          >
            <div style={{ fontSize: "10.5px", fontWeight: 700, letterSpacing: "0.08em", color: "#a594fd", textTransform: "uppercase", marginBottom: "8px" }}>
              NEXUS GATEWAY RISK GOVERNANCE TIERS
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", fontSize: "11px" }}>
              <div style={{ padding: "8px", background: "rgba(255,255,255,0.03)", borderRadius: "6px", border: "1px solid rgba(255,255,255,0.05)" }}>
                <div style={{ color: "#69F0AE", fontWeight: 600 }}>Level 0 · Read</div>
                <div style={{ color: "#858591", fontSize: "10px", marginTop: "2px" }}>Flights, weather, search, documents (Auto)</div>
              </div>
              <div style={{ padding: "8px", background: "rgba(255,255,255,0.03)", borderRadius: "6px", border: "1px solid rgba(255,255,255,0.05)" }}>
                <div style={{ color: "#00E5FF", fontWeight: 600 }}>Level 1 · Low-Risk Write</div>
                <div style={{ color: "#858591", fontSize: "10px", marginTop: "2px" }}>Draft invoices, calendar events (Policy Guided)</div>
              </div>
              <div style={{ padding: "8px", background: "rgba(255,255,255,0.03)", borderRadius: "6px", border: "1px solid rgba(255,255,255,0.05)" }}>
                <div style={{ color: "#ffb300", fontWeight: 600 }}>Level 2 · External Comms</div>
                <div style={{ color: "#858591", fontSize: "10px", marginTop: "2px" }}>Send emails, messages, publish (Approval Default)</div>
              </div>
              <div style={{ padding: "8px", background: "rgba(255,255,255,0.03)", borderRadius: "6px", border: "1px solid rgba(255,255,255,0.05)" }}>
                <div style={{ color: "#ff5252", fontWeight: 600 }}>Level 3 · Financial</div>
                <div style={{ color: "#858591", fontSize: "10px", marginTop: "2px" }}>Purchases, bookings, disbursements (Mandatory Owner Approval)</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          TAB 3: TIMELINE & EVENT STREAM
          ========================================================================= */}
      {activeTab === "timeline" && (
        <div
          style={{
            background: "rgba(10, 14, 24, 0.85)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "16px",
            display: "flex",
            flexDirection: "column",
            gap: "12px",
            maxHeight: isExpanded ? "600px" : "420px",
            overflowY: "auto",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ fontSize: "11px", fontWeight: 700, letterSpacing: "0.06em", color: "#a594fd", textTransform: "uppercase" }}>
              LIVE EVENT SEQUENCE
            </div>
            <div style={{ display: "flex", gap: "4px" }}>
              {(["all", "tools", "milestones"] as const).map((filter) => (
                <button
                  key={filter}
                  onClick={() => setTimelineFilter(filter)}
                  style={{
                    padding: "2px 6px",
                    borderRadius: "4px",
                    fontSize: "9.5px",
                    textTransform: "capitalize",
                    border: "none",
                    background: timelineFilter === filter ? "rgba(149, 133, 240, 0.25)" : "transparent",
                    color: timelineFilter === filter ? "#c3b5ff" : "#6a697d",
                    cursor: "pointer",
                  }}
                >
                  {filter}
                </button>
              ))}
            </div>
          </div>

          {filteredTimeline.length > 0 ? (
            filteredTimeline.map((item, idx) => {
              const isSucc = item.status === "SUCCEEDED" || item.status === "COMPLETED";
              const isAppr = item.status === "APPROVAL_REQUIRED";
              return (
                <div
                  key={item.id || idx}
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: "10px",
                    position: "relative",
                    paddingBottom: idx === filteredTimeline.length - 1 ? "0" : "8px",
                  }}
                >
                  <div
                    style={{
                      width: "10px",
                      height: "10px",
                      borderRadius: "50%",
                      background: isSucc ? "#69F0AE" : isAppr ? "#ffb300" : "#00E5FF",
                      boxShadow: `0 0 8px ${isSucc ? "#69F0AE" : isAppr ? "#ffb300" : "#00E5FF"}`,
                      marginTop: "4px",
                      flexShrink: 0,
                    }}
                  />
                  <div style={{ flex: 1 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ fontSize: "11px", fontWeight: 600, color: "#ffffff" }}>{item.stage}</span>
                      <span style={{ fontSize: "10px", fontFamily: "monospace", color: "#858591" }}>
                        {item.timestamp ? new Date(item.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : ""}
                      </span>
                    </div>
                    <div style={{ fontSize: "12px", color: "#c5c4d6", marginTop: "2px" }}>{item.message}</div>
                    {item.toolKey && (
                      <div style={{ fontSize: "10.5px", fontFamily: "monospace", color: "#00E5FF", marginTop: "3px" }}>
                        Tool: {item.toolKey} {item.durationMs ? `(${item.durationMs}ms)` : ""}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          ) : (
            <div style={{ padding: "20px", textAlign: "center", color: "#858591", fontSize: "12px" }}>
              Initializing live runtime stream...
            </div>
          )}
        </div>
      )}

      {/* =========================================================================
          TAB 4: ACTUAL TOOL & INTEGRATION ROUTES
          ========================================================================= */}
      {activeTab === "routes" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          {execution.toolRoutes && execution.toolRoutes.length > 0 ? (
            execution.toolRoutes.map((route, i) => (
              <div
                key={i}
                style={{
                  background: "rgba(14, 18, 30, 0.85)",
                  border: "1px solid rgba(0, 229, 255, 0.2)",
                  borderRadius: "10px",
                  padding: "12px 14px",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "6px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <Plug size={13} style={{ color: "#00E5FF" }} />
                    <span style={{ fontSize: "12px", fontWeight: 600, color: "#ffffff" }}>{route.connectorName}</span>
                  </div>
                  <span
                    style={{
                      fontSize: "9.5px",
                      padding: "2px 6px",
                      borderRadius: "4px",
                      background: "rgba(0, 229, 255, 0.12)",
                      color: "#00E5FF",
                      fontFamily: "monospace",
                    }}
                  >
                    {route.durationMs ? `${route.durationMs}ms` : "Live"}
                  </span>
                </div>

                <div
                  style={{
                    background: "rgba(0, 0, 0, 0.35)",
                    border: "1px solid rgba(255, 255, 255, 0.06)",
                    borderRadius: "6px",
                    padding: "6px 8px",
                    fontSize: "10.5px",
                    fontFamily: "monospace",
                    color: "#a594fd",
                    margin: "6px 0",
                  }}
                >
                  {route.actionRoute}
                </div>

                {route.message && (
                  <div style={{ fontSize: "11.5px", color: "#c5c4d6", marginTop: "4px" }}>
                    {route.message}
                  </div>
                )}
              </div>
            ))
          ) : (
            <div
              style={{
                background: "rgba(10, 14, 24, 0.8)",
                border: "1px solid rgba(255, 255, 255, 0.08)",
                borderRadius: "12px",
                padding: "28px 16px",
                textAlign: "center",
                color: "#858591",
              }}
            >
              <Plug size={20} style={{ margin: "0 auto 8px", opacity: 0.5 }} />
              <div style={{ fontSize: "12px" }}>No external tool calls required for this task.</div>
            </div>
          )}
        </div>
      )}

      {/* =========================================================================
          TAB 5: OUTPUT AND DELIVERABLES
          ========================================================================= */}
      {activeTab === "deliverables" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          {execution.artifacts && execution.artifacts.length > 0 ? (
            execution.artifacts.map((art, idx) => {
              const isHtml = art.name.endsWith(".html");
              const isMarkdown = art.name.endsWith(".md");
              return (
                <div
                  key={idx}
                  style={{
                    background: "rgba(14, 20, 32, 0.85)",
                    border: "1px solid rgba(105, 240, 174, 0.3)",
                    borderRadius: "10px",
                    padding: "12px 14px",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <FileCheck2 size={16} style={{ color: "#69F0AE" }} />
                      <div>
                        <div style={{ fontSize: "13px", fontWeight: 600, color: "#ffffff" }}>{art.name}</div>
                        <div style={{ fontSize: "10.5px", color: "#9594a8", marginTop: "2px" }}>
                          {art.sizeBytes ? `${(art.sizeBytes / 1024).toFixed(1)} KB` : "Verified Asset"} · {isHtml ? "Presentation Deck" : isMarkdown ? "Analysis Report" : "Document"}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                      <button
                        onClick={() => setPreviewArtifact(previewArtifact?.name === art.name ? null : art)}
                        style={{
                          padding: "4px 8px",
                          borderRadius: "5px",
                          background: "rgba(255, 255, 255, 0.06)",
                          border: "1px solid rgba(255, 255, 255, 0.1)",
                          color: "#e8e7ef",
                          fontSize: "11px",
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          gap: "4px",
                        }}
                      >
                        <Eye size={12} />
                        <span>{previewArtifact?.name === art.name ? "Hide" : "Preview"}</span>
                      </button>

                      <button
                        onClick={() => handleDownloadArtifact(art)}
                        style={{
                          padding: "4px 10px",
                          borderRadius: "5px",
                          background: "rgba(105, 240, 174, 0.15)",
                          border: "1px solid rgba(105, 240, 174, 0.35)",
                          color: "#69F0AE",
                          fontSize: "11px",
                          fontWeight: 600,
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          gap: "4px",
                        }}
                      >
                        <Download size={12} />
                        <span>Download</span>
                      </button>
                    </div>
                  </div>

                  {previewArtifact?.name === art.name && (
                    <div
                      style={{
                        marginTop: "12px",
                        padding: "12px",
                        background: "rgba(6, 8, 14, 0.9)",
                        border: "1px solid rgba(255, 255, 255, 0.08)",
                        borderRadius: "8px",
                        fontSize: "11px",
                        lineHeight: 1.6,
                        maxHeight: "260px",
                        overflowY: "auto",
                        fontFamily: "monospace",
                        color: "#c5c4d6",
                        whiteSpace: "pre-wrap",
                      }}
                    >
                      {art.content}
                    </div>
                  )}
                </div>
              );
            })
          ) : (
            <div
              style={{
                background: "rgba(10, 14, 24, 0.8)",
                border: "1px solid rgba(255, 255, 255, 0.08)",
                borderRadius: "12px",
                padding: "28px 16px",
                textAlign: "center",
                color: "#858591",
              }}
            >
              <FileText size={20} style={{ margin: "0 auto 8px", opacity: 0.5 }} />
              <div style={{ fontSize: "12px" }}>No downloadable files generated for this conversational task.</div>
            </div>
          )}
        </div>
      )}

      {/* =========================================================================
          TAB 6: AUDIT, TELEMETRY & HEALTH
          ========================================================================= */}
      {activeTab === "audit" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <div
            style={{
              background: "rgba(10, 14, 24, 0.8)",
              border: "1px solid rgba(255, 255, 255, 0.08)",
              borderRadius: "12px",
              padding: "14px",
            }}
          >
            <div style={{ fontSize: "11px", fontWeight: 700, letterSpacing: "0.06em", color: "#69F0AE", textTransform: "uppercase", marginBottom: "8px" }}>
              RUNTIME SECURITY & AUDIT CERTIFICATE
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "6px", fontSize: "11px", color: "#c5c4d6" }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#858591" }}>Vault Cipher:</span>
                <span style={{ color: "#69F0AE", fontFamily: "monospace" }}>AES-256-GCM (vault:v1)</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#858591" }}>Scope Isolation:</span>
                <span style={{ color: "#00E5FF", fontWeight: 600 }}>{wsType} BOUNDED</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#858591" }}>Execution Hash:</span>
                <span style={{ fontFamily: "monospace", color: "#a594fd" }}>{execution.id.slice(0, 16)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#858591" }}>Measured Telemetry:</span>
                <span style={{ color: "#ffffff", fontFamily: "monospace" }}>{formattedTimer}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
