"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useNexus } from "@/lib/nexus/store";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  Globe,
  Layers,
  Lock,
  Maximize2,
  Minimize2,
  Minus,
  Network,
  OctagonX,
  Play,
  Plug,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Wifi,
  X,
  Zap,
} from "lucide-react";
import { NexusMark } from "./Primitives";
import type { Artifact, ExecutionTimelineEvent, ToolRouteItem } from "@/lib/nexus/types";

/** Tool outputs can be tens of KB; the dispatch card only previews the start. */
const MAX_PAYLOAD_PREVIEW_CHARS = 4000;

interface WindowPos {
  x: number;
  y: number;
  w: number;
  h: number;
}

export default function NexusAgentWorkspaceWindow() {
  const execution = useNexus((s) => s.execution);
  const workforce = useNexus((s) => s.workforce);
  const workspaces = useNexus((s) => s.workspaces);
  const workspaceId = useNexus((s) => s.workspaceId);

  const agentWorkspaceOpen = useNexus((s) => (s as any).agentWorkspaceOpen ?? false);
  const setAgentWorkspaceOpen = useNexus((s) => (s as any).setAgentWorkspaceOpen);
  const agentWorkspaceMinimized = useNexus((s) => (s as any).agentWorkspaceMinimized ?? false);
  const setAgentWorkspaceMinimized = useNexus((s) => (s as any).setAgentWorkspaceMinimized);
  const setResultWindowOpen = useNexus((s) => (s as any).setResultWindowOpen);
  const cancelCurrentExecution = useNexus((s) => (s as any).cancelCurrentExecution);

  const [isMaximized, setIsMaximized] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [selectedAgentTab, setSelectedAgentTab] = useState<string | null>(null);

  // Window geometry
  const [bounds, setBounds] = useState<WindowPos>({
    x: 80,
    y: 110,
    w: 680,
    h: 530,
  });

  // Center on mount
  useEffect(() => {
    if (typeof window !== "undefined") {
      const defaultW = Math.min(720, window.innerWidth - 60);
      const defaultH = Math.min(540, window.innerHeight - 140);
      const defaultX = Math.max(30, Math.floor((window.innerWidth - defaultW) / 2));
      const defaultY = Math.max(90, Math.floor((window.innerHeight - defaultH) / 2 - 20));
      setBounds({ x: defaultX, y: defaultY, w: defaultW, h: defaultH });
    }
  }, []);

  // Dragging logic
  const dragRef = useRef<{ startX: number; startY: number; initialX: number; initialY: number } | null>(null);

  const handleDragPointerDown = (e: React.PointerEvent) => {
    if (isMaximized) return;
    const target = e.target as HTMLElement;
    if (target.closest("button") || target.closest("a") || target.closest("input")) return;

    e.preventDefault();
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initialX: bounds.x,
      initialY: bounds.y,
    };

    const handlePointerMove = (me: PointerEvent) => {
      if (!dragRef.current) return;
      const dx = me.clientX - dragRef.current.startX;
      const dy = me.clientY - dragRef.current.startY;
      const maxX = Math.max(10, window.innerWidth - bounds.w - 10);
      const maxY = Math.max(70, window.innerHeight - bounds.h - 20);

      setBounds((prev) => ({
        ...prev,
        x: Math.max(10, Math.min(maxX, dragRef.current!.initialX + dx)),
        y: Math.max(70, Math.min(maxY, dragRef.current!.initialY + dy)),
      }));
    };

    const handlePointerUp = () => {
      dragRef.current = null;
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
  };

  // Resizing logic
  const resizeRef = useRef<{ startX: number; startY: number; initialW: number; initialH: number } | null>(null);

  const handleResizePointerDown = (e: React.PointerEvent) => {
    if (isMaximized) return;
    e.preventDefault();
    e.stopPropagation();

    resizeRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initialW: bounds.w,
      initialH: bounds.h,
    };

    const handlePointerMove = (me: PointerEvent) => {
      if (!resizeRef.current) return;
      const dw = me.clientX - resizeRef.current.startX;
      const dh = me.clientY - resizeRef.current.startY;
      const minW = 500;
      const maxW = Math.min(1080, window.innerWidth - bounds.x - 20);
      const minH = 380;
      const maxH = Math.min(820, window.innerHeight - bounds.y - 20);

      setBounds((prev) => ({
        ...prev,
        w: Math.max(minW, Math.min(maxW, resizeRef.current!.initialW + dw)),
        h: Math.max(minH, Math.min(maxH, resizeRef.current!.initialH + dh)),
      }));
    };

    const handlePointerUp = () => {
      resizeRef.current = null;
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
  };

  // Live timer
  const [elapsedMs, setElapsedMs] = useState(0);
  useEffect(() => {
    if (!execution?.startedAt) return;
    const start = new Date(execution.startedAt).getTime();
    const isRunning = !["complete", "rejected"].includes(execution.phase);
    if (!isRunning) {
      setElapsedMs(Math.max(100, Date.now() - start));
      return;
    }
    const timer = setInterval(() => {
      setElapsedMs(Math.max(0, Date.now() - start));
    }, 100);
    return () => clearInterval(timer);
  }, [execution?.startedAt, execution?.phase]);

  const formattedTimer = useMemo(() => {
    const totalSec = Math.floor(elapsedMs / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    const tenths = Math.floor((elapsedMs % 1000) / 100);
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}.${tenths}s`;
  }, [elapsedMs]);

  // Resolve active specialist(s)
  const currentWs = workspaces.find((w) => w.id === (execution?.workspaceId || workspaceId));
  const wsName = currentWs?.name || "Personal Workspace";

  const resolvedAgents = useMemo(() => {
    if (!execution?.agentIds || execution.agentIds.length === 0) {
      return [
        {
          id: "nexus-core",
          key: "nexus-core",
          name: execution?.specialistName || "Nexus Core Router",
          role: execution?.specialistRole || "Autonomous Intent Resolution & Orchestration",
          category: "ORCHESTRATION",
          color: "#9585f0",
        },
      ];
    }
    return execution.agentIds.map((agentId) => {
      const dep = workforce.find((a) => a.id === agentId || a.agentKey === agentId);
      return {
        id: agentId,
        key: dep?.agentKey || agentId,
        name: dep?.displayName || dep?.name || execution?.specialistName || "Specialist Agent",
        role: dep?.role || execution?.specialistRole || "Specialist Execution",
        category: dep?.category || "SPECIALIST",
        color: "#00E5FF",
      };
    });
  }, [execution?.agentIds, execution?.specialistName, execution?.specialistRole, workforce]);

  const activeAgent = useMemo(() => {
    if (!selectedAgentTab) return resolvedAgents[0];
    return resolvedAgents.find((a) => a.id === selectedAgentTab || a.key === selectedAgentTab) || resolvedAgents[0];
  }, [resolvedAgents, selectedAgentTab]);

  // Terminal check
  const isTerminal = execution?.phase === "complete" || execution?.phase === "rejected" || execution?.status === "COMPLETED" || execution?.status === "FAILED";
  const isExecuting = !isTerminal && execution?.phase !== "idle";

  // If window is minimized, render the compact floating dock pill
  if (agentWorkspaceMinimized && execution) {
    return (
      <div
        className="nexus-floating-dock-pill"
        onClick={() => setAgentWorkspaceMinimized(false)}
        title="Restore Agent Floating Workspace"
      >
        <span className="dock-pulse-dot" />
        <NexusMark size={14} />
        <span className="dock-agent-title">
          {activeAgent?.name || "Specialist Workspace"}
        </span>
        <span className="dock-timer">{formattedTimer}</span>
        <Maximize2 size={13} style={{ opacity: 0.7 }} />
      </div>
    );
  }

  // If window is not open and not executing, don't render
  if (!agentWorkspaceOpen) return null;

  return (
    <div
      className={`nexus-floating-window ${isMaximized ? "is-maximized" : ""}`}
      style={
        isMaximized
          ? { position: "fixed", inset: "24px", zIndex: 9940, width: "calc(100vw - 48px)", height: "calc(100dvh - 48px)" }
          : {
              position: "fixed",
              left: `${bounds.x}px`,
              top: `${bounds.y}px`,
              width: `${bounds.w}px`,
              height: `${bounds.h}px`,
              zIndex: 9940,
            }
      }
    >
      {/* Sleek Header */}
      <header className="nexus-window-header" onPointerDown={handleDragPointerDown}>
        <div className="header-identity">
          <div className="specialist-avatar" style={{ borderColor: `${activeAgent?.color || "#9585f0"}44` }}>
            <NexusMark size={16} />
          </div>
          <div className="specialist-titles">
            <div className="specialist-name-row">
              <strong className="specialist-name">{activeAgent?.name}</strong>
              <span className={`status-chip ${execution?.status?.toLowerCase() || execution?.phase}`}>
                <span className="status-indicator-dot" />
                {execution?.status || (isExecuting ? "RUNNING" : "STANDBY")}
              </span>
            </div>
            <p className="specialist-role">{activeAgent?.role}</p>
          </div>
        </div>

        <div className="header-meta">
          <span className="workspace-badge" title="Executing Workspace">
            <Lock size={10} />
            {wsName}
          </span>
          <span className="stopwatch-badge" title="Execution Duration">
            <Activity size={10} />
            {formattedTimer}
          </span>
        </div>

        <div className="header-window-controls">
          <button
            className="win-btn"
            title="Minimize to Dock"
            onClick={() => setAgentWorkspaceMinimized(true)}
            aria-label="Minimize Window"
          >
            <Minus size={13} />
          </button>
          <button
            className="win-btn"
            title={isMaximized ? "Restore Window Size" : "Maximize Window"}
            onClick={() => setIsMaximized(!isMaximized)}
            aria-label="Maximize or Restore Window"
          >
            {isMaximized ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
          <button
            className="win-btn win-btn-close"
            title="Close Window (task continues in background)"
            onClick={() => setAgentWorkspaceOpen(false)}
            aria-label="Close Window"
          >
            <X size={13} />
          </button>
        </div>
      </header>

      {/* Multi-Agent Tabs (When Task mobilizes multiple specialists) */}
      {resolvedAgents.length > 1 && (
        <div className="nexus-agent-tabs-strip">
          <span className="agent-tabs-label">Active Team:</span>
          {resolvedAgents.map((ag) => {
            const isTabActive = (selectedAgentTab || resolvedAgents[0].id) === ag.id;
            return (
              <button
                key={ag.id}
                className={`agent-tab-item ${isTabActive ? "is-active" : ""}`}
                onClick={() => setSelectedAgentTab(ag.id)}
              >
                <Bot size={12} />
                <span>{ag.name}</span>
                <span className="tab-status-dot" />
              </button>
            );
          })}
        </div>
      )}

      {/* Main Body */}
      <div className="nexus-window-body">
        {/* Task Objective Card */}
        <div className="task-objective-card">
          <div className="task-objective-eyebrow">
            <Sparkles size={11} />
            <span>DIRECTIVE INTAKE</span>
          </div>
          <p className="task-objective-text">{execution?.command || "Awaiting task instruction..."}</p>
        </div>

        {/* Live Operation Status */}
        <div className="live-operation-banner">
          <div className="operation-icon-box">
            {isExecuting ? <RefreshCw size={15} className="spin-fast" /> : <CheckCircle2 size={15} />}
          </div>
          <div className="operation-text-box">
            <div className="operation-label-row">
              <span className="operation-eyebrow">CURRENT GENUINE OPERATION</span>
              {execution?.phase && <span className="phase-indicator">Phase: {execution.phase}</span>}
            </div>
            <strong className="operation-message">
              {execution?.label || "Processing workflow directive..."}
            </strong>
          </div>
        </div>

        {/* Human Authorization Gateway (when high-impact tool is suspended) */}
        {execution?.pendingApproval && (
          <div className="authorization-gateway-card">
            <div className="auth-card-header">
              <ShieldAlert size={16} className="auth-alert-icon" />
              <div>
                <strong>Human Authorization Required</strong>
                <p>This specialist action requires owner verification before execution.</p>
              </div>
            </div>
            <div className="auth-summary-box">
              <p><strong>Action:</strong> {execution.pendingApproval.summary}</p>
              <p><strong>Risk Level:</strong> {execution.pendingApproval.riskLevel}</p>
            </div>
            <div className="auth-actions-row">
              <button
                className="auth-btn approve-btn"
                onClick={() => useNexus.getState().decideApproval(true)}
              >
                <CheckCircle2 size={13} />
                Approve & Execute Action
              </button>
              <button
                className="auth-btn reject-btn"
                onClick={() => useNexus.getState().decideApproval(false)}
              >
                <OctagonX size={13} />
                Reject Action
              </button>
            </div>
          </div>
        )}

        {/* Real Tool Execution Routes */}
        {execution?.toolRoutes && execution.toolRoutes.length > 0 && (
          <div className="section-container">
            <div className="section-header">
              <Plug size={12} />
              <span>ACTIVE TOOL DISPATCH & RESULTS ({execution.toolRoutes.length})</span>
            </div>
            <div className="tool-routes-list">
              {execution.toolRoutes.map((route, idx) => (
                <div key={idx} className="tool-route-card">
                  <div className="tool-route-head">
                    <span className="tool-key-badge">{route.toolKey}</span>
                    <span className="connector-badge">{route.connectorName}</span>
                    {route.durationMs !== undefined && (
                      <span className="duration-pill">{route.durationMs}ms</span>
                    )}
                  </div>
                  {route.message && <p className="tool-route-desc">{route.message}</p>}
                  {route.data && (
                    <div className="tool-route-payload">
                      <pre>{JSON.stringify(route.data, null, 2).slice(0, MAX_PAYLOAD_PREVIEW_CHARS)}</pre>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Live Execution Timeline */}
        <div className="section-container">
          <div className="section-header">
            <Activity size={12} />
            <span>REAL BACKEND EVENT STREAM</span>
          </div>
          <div className="timeline-events-list">
            {execution?.timeline && execution.timeline.length > 0 ? (
              execution.timeline.map((event) => (
                <div key={event.id} className="timeline-event-row">
                  <span className="timeline-dot" />
                  <div className="timeline-event-body">
                    <div className="timeline-event-title-row">
                      <strong className="timeline-stage">{event.stage}</strong>
                      <span className="timeline-time">
                        {event.timestamp ? new Date(event.timestamp).toLocaleTimeString() : ""}
                      </span>
                    </div>
                    <p className="timeline-msg">{event.message}</p>
                  </div>
                </div>
              ))
            ) : (
              <div className="empty-timeline-notice">
                <RefreshCw size={13} className="spin-slow" />
                <span>Awaiting initial event dispatch from Nexus Core runtime...</span>
              </div>
            )}
          </div>
        </div>

        {/* Collapsible Safe Technical Diagnostics */}
        <div className="diagnostics-toggle-row">
          <button
            className="diagnostics-btn"
            onClick={() => setShowDiagnostics(!showDiagnostics)}
          >
            <ChevronRight
              size={12}
              style={{ transform: showDiagnostics ? "rotate(90deg)" : "none", transition: "transform 0.2s" }}
            />
            <span>{showDiagnostics ? "Hide Technical Diagnostics" : "Show Technical Diagnostics & Run Metadata"}</span>
          </button>
        </div>

        {showDiagnostics && (
          <div className="diagnostics-panel">
            <div className="diag-grid">
              <div><span>Run ID:</span><code>{execution?.runId || execution?.id || "N/A"}</code></div>
              <div><span>Workspace:</span><code>{execution?.workspaceId || workspaceId || "global"}</code></div>
              <div><span>Status:</span><code>{execution?.status || "RUNNING"}</code></div>
              <div><span>Phase:</span><code>{execution?.phase || "executing"}</code></div>
              <div><span>Active Edges:</span><code>{execution?.activeEdgeIds?.join(", ") || "none"}</code></div>
              <div><span>Handled Agents:</span><code>{execution?.agentIds?.join(", ") || "none"}</code></div>
            </div>
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <footer className="nexus-window-footer">
        <div className="footer-left">
          {isExecuting && (
            <button
              className="stop-execution-btn"
              onClick={() => {
                if (confirm("Are you sure you want to stop this specialist task execution?")) {
                  if (cancelCurrentExecution) cancelCurrentExecution();
                }
              }}
            >
              <OctagonX size={12} />
              Stop / Cancel Execution
            </button>
          )}
        </div>

        <div className="footer-right" style={{ display: "flex", gap: "8px" }}>
          <button
            className="open-result-btn"
            style={{ background: "rgba(0, 229, 255, 0.12)", color: "#00E5FF", borderColor: "rgba(0, 229, 255, 0.3)" }}
            onClick={() => {
              if (setResultWindowOpen) setResultWindowOpen(true);
            }}
            title="Open Sandbox Terminal, Files, and Live Preview"
          >
            <Terminal size={13} />
            Execution Lab
          </button>
          {execution?.result && (
            <button
              className="open-result-btn"
              onClick={() => {
                if (setResultWindowOpen) setResultWindowOpen(true);
              }}
            >
              <FileCheck2 size={13} />
              Open Result Window
            </button>
          )}
        </div>
      </footer>

      {/* Resize Handle */}
      {!isMaximized && (
        <div
          className="nexus-window-resize-handle"
          onPointerDown={handleResizePointerDown}
          title="Drag to resize window"
        />
      )}
    </div>
  );
}
