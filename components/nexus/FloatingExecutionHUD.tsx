"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useNexus } from "@/lib/nexus/store";
import {
  Activity,
  Bot,
  Check,
  ChevronRight,
  Download,
  Eye,
  FileCheck2,
  FileText,
  GripHorizontal,
  Maximize2,
  Minimize2,
  Network,
  Plug,
  Route,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
} from "lucide-react";
import type { Artifact } from "@/lib/nexus/types";
import {
  decidePendingAction,
  describeDecidedAction,
  executionAfterDecision,
  type ApprovalDecision,
} from "@/lib/nexus/pending-approval-client";

const APPROVAL_OUTCOME_VISIBLE_MS = 2000;

interface Position {
  x: number;
  y: number;
}

export default function FloatingExecutionHUD() {
  const execution = useNexus((s) => s.execution);
  const workforce = useNexus((s) => s.workforce);

  const [isVisible, setIsVisible] = useState(true);
  const [minimized, setMinimized] = useState<Record<string, boolean>>({});
  const [approvalResolving, setApprovalResolving] = useState(false);
  const [approvalFeedback, setApprovalFeedback] = useState<string | null>(null);

  // Screen dimensions
  const [dimensions, setDimensions] = useState({ width: 1400, height: 900 });

  useEffect(() => {
    const updateSize = () => {
      setDimensions({
        width: typeof window !== "undefined" ? window.innerWidth : 1400,
        height: typeof window !== "undefined" ? window.innerHeight : 900,
      });
    };
    updateSize();
    window.addEventListener("resize", updateSize);
    return () => window.removeEventListener("resize", updateSize);
  }, []);

  // Compute the live screen coordinate of the REAL main 3D Nexus Core in the canvas
  const getRealNexusCorePosition = useCallback((): Position => {
    if (typeof document !== "undefined") {
      const coreLabel = document.querySelector(".core-label") as HTMLElement | null;
      if (coreLabel) {
        const rect = coreLabel.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          return {
            x: rect.left + rect.width / 2,
            y: rect.top - 20, // Sit directly on the 3D core sphere
          };
        }
      }
    }
    // Fallback to exact canvas center
    return {
      x: Math.round(dimensions.width / 2),
      y: Math.round(dimensions.height / 2 - 20),
    };
  }, [dimensions.width, dimensions.height]);

  // Tag positions
  const [positions, setPositions] = useState<{
    executing: Position;
    approval: Position;
    route: Position;
    deliverable: Position;
  }>({
    executing: { x: 70, y: 140 },
    approval: { x: 500, y: 110 },
    route: { x: 60, y: 460 },
    deliverable: { x: 480, y: 520 },
  });

  // Calculate default fan-out positions based on screen size
  useEffect(() => {
    setPositions({
      executing: { x: Math.max(30, Math.floor(dimensions.width * 0.08)), y: Math.max(110, Math.floor(dimensions.height * 0.16)) },
      approval: { x: Math.max(120, Math.floor(dimensions.width * 0.42)), y: Math.max(90, Math.floor(dimensions.height * 0.12)) },
      route: { x: Math.max(30, Math.floor(dimensions.width * 0.07)), y: Math.max(260, Math.floor(dimensions.height * 0.52)) },
      deliverable: { x: Math.max(180, Math.floor(dimensions.width * 0.42)), y: Math.max(300, Math.floor(dimensions.height * 0.58)) },
    });
  }, [dimensions.width, dimensions.height]);

  // Dragging state
  const dragRef = useRef<{
    activeKey: string | null;
    startX: number;
    startY: number;
    initialPos: Position;
  }>({
    activeKey: null,
    startX: 0,
    startY: 0,
    initialPos: { x: 0, y: 0 },
  });

  const handlePointerDown = (key: keyof typeof positions, e: React.PointerEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest("button") || target.closest("a") || target.closest("input")) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    dragRef.current = {
      activeKey: key,
      startX: e.clientX,
      startY: e.clientY,
      initialPos: { ...positions[key] },
    };

    const handlePointerMove = (moveEvent: PointerEvent) => {
      if (!dragRef.current.activeKey) return;
      const dx = moveEvent.clientX - dragRef.current.startX;
      const dy = moveEvent.clientY - dragRef.current.startY;

      const newX = Math.max(10, Math.min(dimensions.width - 260, dragRef.current.initialPos.x + dx));
      const newY = Math.max(70, Math.min(dimensions.height - 120, dragRef.current.initialPos.y + dy));

      setPositions((prev) => ({
        ...prev,
        [dragRef.current.activeKey!]: { x: newX, y: newY },
      }));
    };

    const handlePointerUp = () => {
      dragRef.current.activeKey = null;
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
  };

  // Live stopwatch timer driven by actual backend execution
  const [elapsedMs, setElapsedMs] = useState(0);
  useEffect(() => {
    if (!execution?.startedAt) return;
    const start = new Date(execution.startedAt).getTime();
    const isRunning = !["complete", "rejected"].includes(execution.phase);
    if (!isRunning) {
      setElapsedMs(Math.max(100, Date.now() - start));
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

  // REAL and WORKING state checks (Zero Mockups)
  const isExecuting = Boolean(
    execution && !["complete", "rejected"].includes(execution.phase)
  );
  const isRealApprovalRequired = Boolean(
    execution?.pendingApproval && execution.pendingApproval.pendingActionId
  );
  const hasRealToolRoutes = Boolean(
    execution?.toolRoutes && execution.toolRoutes.length > 0
  );
  const hasRealDeliverables = Boolean(
    execution?.artifacts && execution.artifacts.length > 0
  );

  // Active Specialist resolution
  const specialist = useMemo(() => {
    if (!execution?.agentIds || execution.agentIds.length === 0) return null;
    const rawId = execution.agentIds[0];
    return (
      workforce.find((a) => a.id === rawId || a.agentKey === rawId) || {
        displayName: execution.specialistName || "Nexus Specialist",
        name: execution.specialistName || "Specialist Agent",
        role: execution.specialistRole || "Autonomous Task Execution",
      }
    );
  }, [execution?.agentIds, execution?.specialistName, execution?.specialistRole, workforce]);

  // Open panel on a specific tab
  const openPanelTab = (targetTab: string) => {
    useNexus.setState({ panel: "result", liveWorkWindowOpen: true } as any);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("nexus:open-tab", { detail: { tab: targetTab } }));
    }
  };

  // Real artifact download
  const handleDownload = (artifact: Artifact) => {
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

  // Decide the PendingAction this command queued. Approve runs it once on the server;
  // Cancel marks it REJECTED so it cannot be approved later from Approvals.
  const handleResolveApproval = async (decision: ApprovalDecision) => {
    const pendingActionId = execution?.pendingApproval?.pendingActionId;
    if (!execution || !pendingActionId) return;
    setApprovalResolving(true);
    setApprovalFeedback(null);
    try {
      const action = await decidePendingAction({ workspaceId: execution.workspaceId, pendingActionId, decision });
      const outcome = describeDecidedAction(action);
      setApprovalFeedback(outcome.ok ? outcome.message : `Error: ${outcome.message}`);
      // Leave the outcome on screen briefly, then close the approval tag.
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

  const toggleMinimize = (key: string) => {
    setMinimized((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Bézier curve connecting the real main 3D Nexus Core to a Tag
  const computeCurve = useCallback((pCore: Position, pTag: Position, tagWidth = 140, tagHeight = 40) => {
    const x1 = pCore.x;
    const y1 = pCore.y;
    const x2 = pTag.x + tagWidth / 2;
    const y2 = pTag.y + tagHeight / 2;

    const dx = x2 - x1;
    const dy = y2 - y1;
    const cx1 = x1 + dx * 0.45;
    const cy1 = y1 + dy * 0.1;
    const cx2 = x1 + dx * 0.55;
    const cy2 = y1 + dy * 0.9;

    return `M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}`;
  }, []);

  const corePos = getRealNexusCorePosition();

  // Active items
  const activeToolRoute = execution?.toolRoutes?.[execution.toolRoutes.length - 1];
  const latestArtifact = execution?.artifacts?.[execution.artifacts.length - 1];

  // Don't render overlay if HUD is toggled off
  if (!isVisible) {
    return (
      <button
        onClick={() => setIsVisible(true)}
        style={{
          position: "fixed",
          bottom: "28px",
          right: "28px",
          zIndex: 45,
          background: "linear-gradient(135deg, rgba(0, 229, 255, 0.2), rgba(149, 133, 240, 0.25))",
          border: "1px solid rgba(0, 229, 255, 0.4)",
          borderRadius: "999px",
          padding: "8px 14px",
          color: "#00E5FF",
          fontSize: "11px",
          fontWeight: 600,
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          gap: "6px",
          backdropFilter: "blur(12px)",
          boxShadow: "0 0 20px rgba(0, 229, 255, 0.2)",
        }}
        title="Show Spatial Neural Links"
      >
        <Network size={14} />
        <span>Spatial Neural Links</span>
      </button>
    );
  }

  const anyTagActive = isExecuting || isRealApprovalRequired || hasRealToolRoutes || hasRealDeliverables;

  return (
    <div
      className="spatial-floating-hud-root"
      style={{
        position: "fixed",
        inset: 0,
        pointerEvents: "none",
        zIndex: 25,
        overflow: "hidden",
      }}
    >
      {/* =========================================================================
          ANIMATED SVG NEURAL CONNECTION LINES (CONNECTED DIRECTLY TO MAIN 3D NEXUS)
          ========================================================================= */}
      {anyTagActive && (
        <svg
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            overflow: "visible",
            pointerEvents: "none",
          }}
        >
          <defs>
            <linearGradient id="executingLineGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#9585f0" stopOpacity="0.85" />
              <stop offset="50%" stopColor="#00E5FF" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#69F0AE" stopOpacity="0.85" />
            </linearGradient>

            <linearGradient id="approvalLineGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#ffb300" stopOpacity="0.9" />
              <stop offset="50%" stopColor="#ff8f00" stopOpacity="1" />
              <stop offset="100%" stopColor="#ffd54f" stopOpacity="0.9" />
            </linearGradient>

            <linearGradient id="routeLineGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#9585f0" stopOpacity="0.8" />
              <stop offset="100%" stopColor="#c3b5ff" stopOpacity="0.95" />
            </linearGradient>

            <linearGradient id="deliverableLineGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#00E5FF" stopOpacity="0.8" />
              <stop offset="100%" stopColor="#69F0AE" stopOpacity="0.95" />
            </linearGradient>

            <filter id="hudGlowCyan" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="3.5" result="blur" />
              <feComposite in="SourceGraphic" in2="blur" operator="over" />
            </filter>
            <filter id="hudGlowAmber" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="4.5" result="blur" />
              <feComposite in="SourceGraphic" in2="blur" operator="over" />
            </filter>
          </defs>

          {/* 1. Animated Line from Main Nexus to Real EXECUTING Tag */}
          {isExecuting && (
            <g>
              <path
                d={computeCurve(corePos, positions.executing, 280, 70)}
                fill="none"
                stroke="url(#executingLineGrad)"
                strokeWidth="2.2"
                strokeDasharray="8 6"
                filter="url(#hudGlowCyan)"
                style={{
                  animation: "nexus-flow-dash 1.8s linear infinite",
                }}
              />
              <circle r="3.5" fill="#00E5FF" filter="url(#hudGlowCyan)">
                <animateMotion
                  path={computeCurve(corePos, positions.executing, 280, 70)}
                  dur="2.4s"
                  repeatCount="indefinite"
                />
              </circle>
            </g>
          )}

          {/* 2. Animated Line from Main Nexus to Real APPROVAL Tag */}
          {isRealApprovalRequired && (
            <g>
              <path
                d={computeCurve(corePos, positions.approval, 300, 90)}
                fill="none"
                stroke="url(#approvalLineGrad)"
                strokeWidth="2.8"
                strokeDasharray="9 5"
                filter="url(#hudGlowAmber)"
                style={{
                  animation: "nexus-flow-dash 1.4s linear infinite",
                }}
              />
              <circle r="4.5" fill="#ffb300" filter="url(#hudGlowAmber)">
                <animateMotion
                  path={computeCurve(corePos, positions.approval, 300, 90)}
                  dur="1.6s"
                  repeatCount="indefinite"
                />
              </circle>
            </g>
          )}

          {/* 3. Animated Line from Main Nexus to Real TOOL ROUTE Tag */}
          {hasRealToolRoutes && (
            <g>
              <path
                d={computeCurve(corePos, positions.route, 260, 65)}
                fill="none"
                stroke="url(#routeLineGrad)"
                strokeWidth="1.8"
                strokeDasharray="6 4"
                style={{
                  animation: "nexus-flow-dash 2s linear infinite",
                }}
              />
              <circle r="3" fill="#c3b5ff">
                <animateMotion
                  path={computeCurve(corePos, positions.route, 260, 65)}
                  dur="2.8s"
                  repeatCount="indefinite"
                />
              </circle>
            </g>
          )}

          {/* 4. Animated Line from Main Nexus to Real DELIVERABLE Tag */}
          {hasRealDeliverables && (
            <g>
              <path
                d={computeCurve(corePos, positions.deliverable, 270, 70)}
                fill="none"
                stroke="url(#deliverableLineGrad)"
                strokeWidth="2.2"
                strokeDasharray="7 5"
                filter="url(#hudGlowCyan)"
                style={{
                  animation: "nexus-flow-dash 2.2s linear infinite",
                }}
              />
              <circle r="3.5" fill="#69F0AE" filter="url(#hudGlowCyan)">
                <animateMotion
                  path={computeCurve(corePos, positions.deliverable, 270, 70)}
                  dur="2.2s"
                  repeatCount="indefinite"
                />
              </circle>
            </g>
          )}
        </svg>
      )}

      {/* =========================================================================
          REAL EXECUTING TAG (Only visible during real active agent work)
          ========================================================================= */}
      {isExecuting && (
        <div
          onPointerDown={(e) => handlePointerDown("executing", e)}
          style={{
            position: "absolute",
            left: `${positions.executing.x}px`,
            top: `${positions.executing.y}px`,
            width: minimized["executing"] ? "160px" : "290px",
            pointerEvents: "auto",
            userSelect: "none",
            background: "linear-gradient(135deg, rgba(12, 17, 30, 0.94), rgba(8, 11, 20, 0.92))",
            border: "1px solid rgba(0, 229, 255, 0.4)",
            borderRadius: "12px",
            padding: "10px 12px",
            boxShadow: "0 8px 32px rgba(0, 0, 0, 0.55), 0 0 20px rgba(0, 229, 255, 0.15)",
            backdropFilter: "blur(18px)",
            cursor: "grab",
            zIndex: 32,
            transition: "width 0.2s ease",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "6px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <GripHorizontal size={12} style={{ color: "#6a697d", cursor: "grab" }} />
              <span
                style={{
                  fontSize: "9px",
                  fontWeight: 700,
                  letterSpacing: "0.1em",
                  color: "#00E5FF",
                  textTransform: "uppercase",
                  display: "flex",
                  alignItems: "center",
                  gap: "4px",
                }}
              >
                <span
                  style={{
                    width: "5px",
                    height: "5px",
                    borderRadius: "50%",
                    background: "#00E5FF",
                    boxShadow: "0 0 6px #00E5FF",
                  }}
                />
                NEXUSBOT · {execution?.status || "RUNNING"}
              </span>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
              <span
                style={{
                  fontFamily: "monospace",
                  fontSize: "10px",
                  color: "#00E5FF",
                  background: "rgba(0, 229, 255, 0.1)",
                  padding: "1px 5px",
                  borderRadius: "4px",
                  border: "1px solid rgba(0, 229, 255, 0.25)",
                }}
              >
                {formattedTimer}
              </span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  toggleMinimize("executing");
                }}
                style={{ background: "none", border: "none", color: "#858591", cursor: "pointer", padding: "2px" }}
              >
                {minimized["executing"] ? <Maximize2 size={11} /> : <Minimize2 size={11} />}
              </button>
            </div>
          </div>

          {!minimized["executing"] && (
            <>
              <div style={{ fontSize: "12px", fontWeight: 600, color: "#ffffff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", margin: "2px 0 6px" }}>
                {execution?.label || execution?.command}
              </div>

              {specialist && (
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "11px", color: "#9594a8" }}>
                  <span style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                    <Bot size={12} style={{ color: "#a594fd" }} />
                    <strong style={{ color: "#e8e7ef", fontWeight: 500 }}>
                      {specialist.displayName || specialist.name}
                    </strong>
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      openPanelTab("overview");
                    }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "3px",
                      background: "rgba(0, 229, 255, 0.12)",
                      border: "1px solid rgba(0, 229, 255, 0.3)",
                      borderRadius: "5px",
                      padding: "2px 7px",
                      color: "#00E5FF",
                      fontSize: "10px",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    <span>View HUD</span>
                    <ChevronRight size={10} />
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* =========================================================================
          REAL APPROVAL REQUIRED TAG (Only visible when server-side ticket exists)
          ========================================================================= */}
      {isRealApprovalRequired && (
        <div
          onPointerDown={(e) => handlePointerDown("approval", e)}
          style={{
            position: "absolute",
            left: `${positions.approval.x}px`,
            top: `${positions.approval.y}px`,
            width: minimized["approval"] ? "180px" : "320px",
            pointerEvents: "auto",
            userSelect: "none",
            background: "radial-gradient(ellipse at top, rgba(32, 24, 10, 0.96), rgba(16, 14, 10, 0.94))",
            border: "1.5px solid #ffb300",
            borderRadius: "14px",
            padding: "12px 14px",
            boxShadow: "0 10px 40px rgba(0, 0, 0, 0.65), 0 0 25px rgba(255, 179, 0, 0.25)",
            backdropFilter: "blur(20px)",
            cursor: "grab",
            zIndex: 35,
            transition: "width 0.2s ease",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "6px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <GripHorizontal size={12} style={{ color: "#9b896c", cursor: "grab" }} />
              <ShieldAlert size={14} style={{ color: "#ffb300" }} />
              <span
                style={{
                  fontSize: "9.5px",
                  fontWeight: 800,
                  letterSpacing: "0.1em",
                  color: "#ffb300",
                  textTransform: "uppercase",
                }}
              >
                APPROVAL REQUIRED · {execution?.pendingApproval?.riskLevel || "GATEWAY"}
              </span>
            </div>

            <button
              onClick={(e) => {
                e.stopPropagation();
                toggleMinimize("approval");
              }}
              style={{ background: "none", border: "none", color: "#bda06c", cursor: "pointer", padding: "2px" }}
            >
              {minimized["approval"] ? <Maximize2 size={11} /> : <Minimize2 size={11} />}
            </button>
          </div>

          {!minimized["approval"] && (
            <>
              <div style={{ fontSize: "12px", fontWeight: 600, color: "#ffffff", margin: "4px 0 6px", lineHeight: 1.4 }}>
                {execution?.pendingApproval?.summary || "Action requires human authorization"}
              </div>

              {execution?.pendingApproval?.details?.totalAmountSgd && (
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    background: "rgba(0, 0, 0, 0.45)",
                    border: "1px solid rgba(255, 179, 0, 0.25)",
                    borderRadius: "6px",
                    padding: "6px 10px",
                    margin: "6px 0 10px",
                    fontSize: "11px",
                  }}
                >
                  <span style={{ color: "#d2c7b5" }}>
                    {execution.pendingApproval.details.recipient || "Financial Disbursement"}
                  </span>
                  <span style={{ fontFamily: "monospace", fontSize: "13px", fontWeight: 700, color: "#ffb300" }}>
                    SGD ${execution.pendingApproval.details.totalAmountSgd.toFixed(2)}
                  </span>
                </div>
              )}

              {approvalFeedback && (
                <div style={{ fontSize: "11px", color: approvalFeedback.includes("Error") ? "#ff5252" : "#69F0AE", margin: "4px 0 8px" }}>
                  {approvalFeedback}
                </div>
              )}

              <div style={{ display: "flex", gap: "8px", marginTop: "8px" }}>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleResolveApproval("REJECT");
                  }}
                  disabled={approvalResolving || Boolean(approvalFeedback && !approvalFeedback.startsWith("Error"))}
                  style={{
                    flex: 1,
                    padding: "6px 10px",
                    borderRadius: "6px",
                    background: "rgba(255, 82, 82, 0.15)",
                    border: "1px solid rgba(255, 82, 82, 0.35)",
                    color: "#ff5252",
                    fontSize: "11px",
                    fontWeight: 600,
                    cursor: "pointer",
                    textAlign: "center",
                  }}
                >
                  Cancel
                </button>

                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleResolveApproval("APPROVE");
                  }}
                  disabled={approvalResolving || Boolean(approvalFeedback && !approvalFeedback.startsWith("Error"))}
                  style={{
                    flex: 1.4,
                    padding: "6px 12px",
                    borderRadius: "6px",
                    background: "linear-gradient(135deg, #ffb300, #ff8f00)",
                    border: "none",
                    color: "#000000",
                    fontSize: "11px",
                    fontWeight: 700,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "4px",
                    boxShadow: "0 0 12px rgba(255, 179, 0, 0.3)",
                  }}
                >
                  <Check size={12} />
                  <span>{approvalResolving ? "Resolving..." : "Authorize"}</span>
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* =========================================================================
          REAL TOOL ROUTE TAG (Only visible when actual tools execute)
          ========================================================================= */}
      {hasRealToolRoutes && (
        <div
          onPointerDown={(e) => handlePointerDown("route", e)}
          style={{
            position: "absolute",
            left: `${positions.route.x}px`,
            top: `${positions.route.y}px`,
            width: minimized["route"] ? "160px" : "270px",
            pointerEvents: "auto",
            userSelect: "none",
            background: "linear-gradient(135deg, rgba(16, 14, 28, 0.94), rgba(10, 9, 20, 0.92))",
            border: "1px solid rgba(149, 133, 240, 0.4)",
            borderRadius: "12px",
            padding: "10px 12px",
            boxShadow: "0 8px 30px rgba(0, 0, 0, 0.55), 0 0 20px rgba(149, 133, 240, 0.15)",
            backdropFilter: "blur(18px)",
            cursor: "grab",
            zIndex: 31,
            transition: "width 0.2s ease",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "5px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <GripHorizontal size={12} style={{ color: "#6a697d", cursor: "grab" }} />
              <Route size={13} style={{ color: "#a594fd" }} />
              <span
                style={{
                  fontSize: "9px",
                  fontWeight: 700,
                  letterSpacing: "0.08em",
                  color: "#c3b5ff",
                  textTransform: "uppercase",
                }}
              >
                GATEWAY TOOL ROUTE
              </span>
            </div>

            <button
              onClick={(e) => {
                e.stopPropagation();
                toggleMinimize("route");
              }}
              style={{ background: "none", border: "none", color: "#858591", cursor: "pointer", padding: "2px" }}
            >
              {minimized["route"] ? <Maximize2 size={11} /> : <Minimize2 size={11} />}
            </button>
          </div>

          {!minimized["route"] && (
            <>
              <div
                style={{
                  fontSize: "10.5px",
                  color: "#a494ba",
                  background: "rgba(0, 0, 0, 0.4)",
                  padding: "5px 8px",
                  borderRadius: "5px",
                  border: "1px solid rgba(255, 255, 255, 0.06)",
                  margin: "4px 0",
                  fontFamily: "monospace",
                }}
              >
                {activeToolRoute?.actionRoute || "NexusBot → Specialist → Gateway"}
              </div>

              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "11px", marginTop: "6px" }}>
                <span style={{ color: "#69F0AE", fontWeight: 500 }}>
                  {activeToolRoute?.toolKey || "live_invocation"}
                </span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    openPanelTab("routes");
                  }}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "2px",
                    background: "none",
                    border: "none",
                    color: "#a594fd",
                    fontSize: "10px",
                    cursor: "pointer",
                  }}
                >
                  <span>Details</span>
                  <ChevronRight size={10} />
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* =========================================================================
          REAL DELIVERABLE TAG (Only visible when actual artifacts are generated)
          ========================================================================= */}
      {hasRealDeliverables && latestArtifact && (
        <div
          onPointerDown={(e) => handlePointerDown("deliverable", e)}
          style={{
            position: "absolute",
            left: `${positions.deliverable.x}px`,
            top: `${positions.deliverable.y}px`,
            width: minimized["deliverable"] ? "160px" : "280px",
            pointerEvents: "auto",
            userSelect: "none",
            background: "linear-gradient(135deg, rgba(10, 24, 20, 0.94), rgba(8, 16, 14, 0.92))",
            border: "1px solid rgba(105, 240, 174, 0.4)",
            borderRadius: "12px",
            padding: "10px 12px",
            boxShadow: "0 8px 30px rgba(0, 0, 0, 0.55), 0 0 20px rgba(105, 240, 174, 0.15)",
            backdropFilter: "blur(18px)",
            cursor: "grab",
            zIndex: 33,
            transition: "width 0.2s ease",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "5px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <GripHorizontal size={12} style={{ color: "#6a697d", cursor: "grab" }} />
              <FileText size={13} style={{ color: "#69F0AE" }} />
              <span
                style={{
                  fontSize: "9px",
                  fontWeight: 700,
                  letterSpacing: "0.08em",
                  color: "#69F0AE",
                  textTransform: "uppercase",
                }}
              >
                VERIFIED DELIVERABLE
              </span>
            </div>

            <button
              onClick={(e) => {
                e.stopPropagation();
                toggleMinimize("deliverable");
              }}
              style={{ background: "none", border: "none", color: "#858591", cursor: "pointer", padding: "2px" }}
            >
              {minimized["deliverable"] ? <Maximize2 size={11} /> : <Minimize2 size={11} />}
            </button>
          </div>

          {!minimized["deliverable"] && (
            <>
              <div style={{ fontSize: "12px", fontWeight: 600, color: "#ffffff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", margin: "3px 0 6px" }}>
                {latestArtifact.name}
              </div>

              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: "6px" }}>
                <span style={{ fontSize: "10px", color: "#92bba8" }}>
                  {latestArtifact.sizeBytes ? `${(latestArtifact.sizeBytes / 1024).toFixed(1)} KB` : "Verified Asset"}
                </span>

                <div style={{ display: "flex", gap: "5px" }}>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      openPanelTab("deliverables");
                    }}
                    style={{
                      padding: "3px 7px",
                      borderRadius: "5px",
                      background: "rgba(255, 255, 255, 0.08)",
                      border: "none",
                      color: "#e8e7ef",
                      fontSize: "10px",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      gap: "3px",
                    }}
                  >
                    <Eye size={10} />
                    <span>View</span>
                  </button>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDownload(latestArtifact);
                    }}
                    style={{
                      padding: "3px 8px",
                      borderRadius: "5px",
                      background: "rgba(105, 240, 174, 0.2)",
                      border: "1px solid rgba(105, 240, 174, 0.4)",
                      color: "#69F0AE",
                      fontSize: "10px",
                      fontWeight: 600,
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      gap: "3px",
                    }}
                  >
                    <Download size={10} />
                    <span>Get</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* =========================================================================
          QUIET STANDBY HUD INDICATOR (Bottom-left subtle status)
          ========================================================================= */}
      <div
        style={{
          position: "absolute",
          bottom: "32px",
          left: "38px",
          pointerEvents: "auto",
          display: "flex",
          alignItems: "center",
          gap: "8px",
          fontSize: "10px",
          color: "#858591",
          background: "rgba(10, 12, 18, 0.8)",
          border: "1px solid rgba(255, 255, 255, 0.08)",
          borderRadius: "999px",
          padding: "4px 12px",
          backdropFilter: "blur(12px)",
          zIndex: 35,
        }}
      >
        <span style={{ display: "flex", alignItems: "center", gap: "5px", color: isExecuting ? "#00E5FF" : "#a594fd" }}>
          <span
            style={{
              width: "6px",
              height: "6px",
              borderRadius: "50%",
              background: isExecuting ? "#00E5FF" : "#69F0AE",
              boxShadow: isExecuting ? "0 0 8px #00E5FF" : "0 0 6px #69F0AE",
            }}
          />
          <strong style={{ fontWeight: 600 }}>
            {isExecuting ? "NEXUSBOT EXECUTING" : "NEXUS RUNTIME ACTIVE"}
          </strong>
        </span>
        <span style={{ color: "rgba(255, 255, 255, 0.2)" }}>·</span>
        <span>{workforce.length} Specialist{workforce.length === 1 ? "" : "s"} Deployed</span>
        {anyTagActive && (
          <>
            <span style={{ color: "rgba(255, 255, 255, 0.2)" }}>·</span>
            <button
              onClick={() => {
                setPositions({
                  executing: { x: Math.floor(dimensions.width * 0.08), y: Math.floor(dimensions.height * 0.16) },
                  approval: { x: Math.floor(dimensions.width * 0.42), y: Math.floor(dimensions.height * 0.12) },
                  route: { x: Math.floor(dimensions.width * 0.07), y: Math.floor(dimensions.height * 0.52) },
                  deliverable: { x: Math.floor(dimensions.width * 0.42), y: Math.floor(dimensions.height * 0.58) },
                });
              }}
              style={{ background: "none", border: "none", color: "#9594a8", cursor: "pointer", padding: "1px 4px", fontSize: "10px" }}
            >
              Reset Tags
            </button>
          </>
        )}
      </div>
    </div>
  );
}
