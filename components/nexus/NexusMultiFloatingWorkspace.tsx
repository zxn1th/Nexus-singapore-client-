"use client";

import { errorMessage } from "@/lib/error-message";
import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useExecutionElapsed } from "./use-execution-elapsed";
import { useNexus } from "@/lib/nexus/store";
import {
  Activity,
  Bot,
  Check,
  Download,
  Eye,
  FileCheck2,
  Globe,
  GripHorizontal,
  Maximize2,
  Minimize2,
  Network,
  Plug,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  StopCircle,
  Terminal,
  Wrench,
  X,
} from "lucide-react";
import type { Artifact, ToolRouteItem } from "@/lib/nexus/types";
import { buildConnectorChips, hasSucceededToolCall, toolRouteStatus, type ConnectorChip } from "@/lib/nexus/tool-routes";
import { decidePendingAction, describeDecidedAction, decisionUpdate } from "@/lib/nexus/pending-approval-client";

const APPROVAL_OUTCOME_VISIBLE_MS = 2000;

const MAX_CONNECTOR_CHIPS = 10;

function connectorChipIcon(chip: ConnectorChip) {
  if (chip.isBuiltIn) return <Terminal size={11} />;
  if (/browser|wikipedia|web/i.test(chip.key)) return <Globe size={11} />;
  return <Plug size={11} />;
}

function ToolStatusBadge({ route }: { route: ToolRouteItem }) {
  const status = toolRouteStatus(route);
  if (status === "failed") {
    return (
      <span className="tool-stream-ok failed">
        <X size={11} /> FAILED
      </span>
    );
  }
  if (status === "running") {
    return (
      <span className="tool-stream-ok running">
        <RefreshCw size={11} className="tool-stream-spin" /> RUNNING
      </span>
    );
  }
  return (
    <span className="tool-stream-ok">
      <Check size={11} /> SUCCESS
    </span>
  );
}

interface Position {
  x: number;
  y: number;
}

interface PanelSize {
  width: number;
  height: number;
}

export default function NexusMultiFloatingWorkspace() {
  const execution = useNexus((s) => s.execution);
  const workforce = useNexus((s) => s.workforce);
  const cancelExecution = useNexus((s) => s.cancelCurrentExecution);

  // The lazy chunk can load after the command has already finished.
  const [panelVisibility, setPanelVisibility] = useState(() => {
    const running = execution?.phase !== "complete" && execution?.phase !== "rejected";
    return { executing: running, tools: running, workspace: running, agents: running, approval: running };
  });

  // Minimized state per panel
  const [minimized, setMinimized] = useState<Record<string, boolean>>({
    executing: false,
    tools: false,
    workspace: false,
    agents: false,
    approval: false,
  });

  // Selected agent index for multi-agent squad
  const [activeAgentTab, setActiveAgentTab] = useState(0);

  // Active preview artifact
  const [previewArtifact, setPreviewArtifact] = useState<Artifact | null>(null);

  // Approval feedback
  const [approvalResolving, setApprovalResolving] = useState(false);
  const [approvalFeedback, setApprovalFeedback] = useState<string | null>(null);

  // Animated closing state when task completes
  const [closingAnim, setClosingAnim] = useState(false);
  const prevPhaseRef = useRef<string | null>(null);
  const resultWindowOpen = useNexus((s) => s.resultWindowOpen ?? false);

  const executionId = execution?.id;
  const currentPhase = execution?.phase;

  // Task lifecycle animation: auto-open mini windows on start; auto-close mini windows on finish & open result tab
  useEffect(() => {
    if (!executionId || !currentPhase) return;
    const prevPhase = prevPhaseRef.current;
    prevPhaseRef.current = currentPhase;

    // 1. Task begins running -> automatically open all working mini windows with entrance animation
    if (
      currentPhase &&
      ["plan", "routing", "executing", "review"].includes(currentPhase) &&
      prevPhase !== currentPhase &&
      prevPhase !== "executing" &&
      prevPhase !== "routing" &&
      prevPhase !== "plan"
    ) {
      setPanelVisibility({
        executing: true,
        tools: true,
        workspace: true,
        agents: true,
        approval: true,
      });
      setClosingAnim(false);
      // While running, focus on the operational workforce windows
      useNexus.setState({ resultWindowOpen: false });
    }

    // 2. Task completes -> smoothly animate closed all mini windows, and keep the Result & AI Response tab open!
    if (
      (currentPhase === "complete" || currentPhase === "rejected") &&
      prevPhase !== "complete" &&
      prevPhase !== "rejected" &&
      prevPhase !== null
    ) {
      setClosingAnim(true);
      // The command stream already presents its results. Closing these panels must not reopen them.
      const state = useNexus.getState();
      const needsResultWindow = !state.resultWindowOpen && state.lastCompletedResult?.id !== executionId;
      const timer = setTimeout(() => {
        setPanelVisibility({
          executing: false,
          tools: false,
          workspace: false,
          agents: false,
          approval: false,
        });
        setClosingAnim(false);
        const current = useNexus.getState();
        if (needsResultWindow && current.execution?.id === executionId) {
          useNexus.setState({ resultWindowOpen: true });
        }
      }, 360);

      return () => clearTimeout(timer);
    }
  }, [executionId, currentPhase]);

  // Z-index management to bring clicked windows to front
  const [zIndices, setZIndices] = useState<Record<string, number>>({
    executing: 32,
    tools: 31,
    workspace: 33,
    agents: 30,
    approval: 35,
  });

  const bringToFront = (key: string) => {
    setZIndices((prev) => {
      const highest = Math.max(...Object.values(prev), 30);
      return { ...prev, [key]: highest + 1 };
    });
  };

  // Viewport dimensions
  const [dimensions, setDimensions] = useState({ width: 1400, height: 900 });

  useEffect(() => {
    const updateSize = () => {
      if (typeof window !== "undefined") {
        setDimensions({
          width: window.innerWidth,
          height: window.innerHeight,
        });
      }
    };
    updateSize();
    window.addEventListener("resize", updateSize);
    return () => window.removeEventListener("resize", updateSize);
  }, []);

  // Panel Positions
  const viewport = `${dimensions.width}x${dimensions.height}`;
  const [positionOverrides, setPositionOverrides] = useState<{ viewport: string; values: Record<string, Position> } | null>(null);
  const w = dimensions.width;
  const h = dimensions.height;
  const defaultPositions = {
    executing: {
      x: Math.max(30, Math.floor(w * 0.035)),
      y: Math.max(90, Math.floor(h * 0.12)),
    },
    tools: {
      x: Math.max(30, Math.floor(w * 0.035)),
      y: Math.max(420, Math.floor(h * 0.52)),
    },
    workspace: {
      x: Math.max(500, Math.floor(w - 480)),
      y: Math.max(420, Math.floor(h * 0.52)),
    },
    agents: {
      x: Math.max(500, Math.floor(w - 450)),
      y: Math.max(90, Math.floor(h * 0.12)),
    },
    approval: {
      x: Math.max(100, Math.floor(w * 0.38)),
      y: Math.max(90, Math.floor(h * 0.11)),
    },
  };
  const positions: Record<string, Position> = positionOverrides?.viewport === viewport
    ? { ...defaultPositions, ...positionOverrides.values }
    : defaultPositions;

  // Panel Dimensions
  const [sizes, setSizes] = useState<Record<string, PanelSize>>({
    executing: { width: 380, height: 320 },
    tools: { width: 390, height: 320 },
    workspace: { width: 440, height: 360 },
    agents: { width: 390, height: 320 },
    approval: { width: 380, height: 230 },
  });

  // Dragging logic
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

  const handlePointerDown = (key: string, e: React.PointerEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest("button") || target.closest("a") || target.closest("input") || target.closest(".no-drag")) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();
    bringToFront(key);

    dragRef.current = {
      activeKey: key,
      startX: e.clientX,
      startY: e.clientY,
      initialPos: { ...positions[key] },
    };

    const handlePointerMove = (moveEvent: PointerEvent) => {
      if (!dragRef.current.activeKey) return;
      const k = dragRef.current.activeKey;
      const dx = moveEvent.clientX - dragRef.current.startX;
      const dy = moveEvent.clientY - dragRef.current.startY;

      const pWidth = sizes[k]?.width || 360;
      const newX = Math.max(10, Math.min(dimensions.width - pWidth - 10, dragRef.current.initialPos.x + dx));
      const newY = Math.max(65, Math.min(dimensions.height - 100, dragRef.current.initialPos.y + dy));

      setPositionOverrides(previous => ({
        viewport,
        values: {
          ...(previous?.viewport === viewport ? previous.values : {}),
          [k]: { x: newX, y: newY },
        },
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

  // Corner Resizing Logic
  const handleResizePointerDown = (key: string, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    bringToFront(key);

    const startX = e.clientX;
    const startY = e.clientY;
    const initialWidth = sizes[key]?.width || 380;
    const initialHeight = sizes[key]?.height || 320;

    const handleResizeMove = (moveEvent: PointerEvent) => {
      const dw = moveEvent.clientX - startX;
      const dh = moveEvent.clientY - startY;

      const newWidth = Math.max(300, Math.min(680, initialWidth + dw));
      const newHeight = Math.max(200, Math.min(600, initialHeight + dh));

      setSizes((prev) => ({
        ...prev,
        [key]: { width: newWidth, height: newHeight },
      }));
    };

    const handleResizeUp = () => {
      window.removeEventListener("pointermove", handleResizeMove);
      window.removeEventListener("pointerup", handleResizeUp);
    };

    window.addEventListener("pointermove", handleResizeMove);
    window.addEventListener("pointerup", handleResizeUp);
  };

  // Compute live screen coordinates of the real 3D NEXUS Core & Co-Cores
  const getCorePositions = useCallback(() => {
    let coreX = Math.round(dimensions.width / 2);
    let coreY = Math.round(dimensions.height / 2 - 20);

    if (typeof document !== "undefined") {
      const coreLabel = document.querySelector(".core-label") as HTMLElement | null;
      if (coreLabel) {
        const rect = coreLabel.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          coreX = rect.left + rect.width / 2;
          coreY = rect.top - 20;
        }
      }
    }

    return {
      core: { x: coreX, y: coreY },
      cognitive: { x: coreX - 160, y: coreY - 110 },
      action: { x: coreX + 160, y: coreY - 90 },
      router: { x: coreX + 170, y: coreY + 110 },
      synthesis: { x: coreX - 150, y: coreY + 110 },
    };
  }, [dimensions.width, dimensions.height]);

  // Dynamic Bézier curve connecting Core to Panel Anchor
  const computeNeuralCurve = useCallback(
    (pCore: Position, pPanel: Position, panelKey: string, pWidth: number, pHeight: number) => {
      const x1 = pCore.x;
      const y1 = pCore.y;

      // Anchor point dynamically determined by whether panel is left or right of core
      let x2: number;
      let y2: number;

      if (pPanel.x + pWidth / 2 < x1) {
        // Panel is to the left of the core -> anchor to its right-middle edge
        x2 = pPanel.x + pWidth;
        y2 = pPanel.y + Math.min(45, pHeight / 2);
      } else {
        // Panel is to the right of the core -> anchor to its left-middle edge
        x2 = pPanel.x;
        y2 = pPanel.y + Math.min(45, pHeight / 2);
      }

      const dx = x2 - x1;
      const dy = y2 - y1;
      const cx1 = x1 + dx * 0.42;
      const cy1 = y1 + dy * 0.08;
      const cx2 = x1 + dx * 0.58;
      const cy2 = y1 + dy * 0.92;

      return `M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}`;
    },
    []
  );

  const elapsedMs = useExecutionElapsed(execution);

  const formattedTimer = useMemo(() => {
    const totalSeconds = Math.floor(elapsedMs / 1000);
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    const tenths = Math.floor((elapsedMs % 1000) / 100);
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}s`;
  }, [elapsedMs]);

  // Real backend execution status flags
  const isExecuting = Boolean(execution && !["complete", "rejected", "review"].includes(execution.phase));
  const isRealApprovalRequired = Boolean(execution?.pendingApproval && execution.pendingApproval.pendingActionId);
  const hasSucceededToolRoute = hasSucceededToolCall(execution?.toolRoutes);
  const connectorChips = buildConnectorChips(execution?.availableConnectors, execution?.toolRoutes);
  const hiddenConnectorChips = connectorChips.slice(MAX_CONNECTOR_CHIPS);

  // Computed stages completion progress
  const completedStagesCount = useMemo(() => {
    let count = 1;
    if (execution?.agentIds && execution.agentIds.length > 0) count++;
    if (hasSucceededToolRoute) count++;
    if (execution?.verification?.verified) count++;
    if (execution?.phase === "complete") count++;
    return count;
  }, [execution?.agentIds, hasSucceededToolRoute, execution?.verification?.verified, execution?.phase]);

  const stagePercentage = Math.round((completedStagesCount / 5) * 100);

  // Resolve mobilized specialists
  const mobilizedSpecialists = useMemo(() => {
    if (!execution?.agentIds || execution.agentIds.length === 0) {
      return [
        {
          id: "nexus-specialist",
          name: execution?.specialistName || "Nexus Core Specialist",
          displayName: execution?.specialistName || "Nexus Specialist",
          role: execution?.specialistRole || "Intelligent Operations & Coordination",
          category: "Operations",
          capabilities: ["operational_task", "data_analysis", "synthesis"],
        },
      ];
    }
    return execution.agentIds.map((id) => {
      const found = workforce.find((w) => w.id === id || w.agentKey === id);
      return (
        found || {
          id,
          name: execution?.specialistName || "Specialist Agent",
          displayName: execution?.specialistName || "Nexus Specialist",
          role: execution?.specialistRole || "Autonomous Specialist Execution",
          category: "Intelligence",
          capabilities: ["specialist_reasoning"],
        }
      );
    });
  }, [execution, workforce]);

  // Active specialist in tabs
  const currentSpecialist = mobilizedSpecialists[activeAgentTab] || mobilizedSpecialists[0];

  // Decide the PendingAction this command queued (approve runs it once; reject marks it REJECTED).
  const handleResolveApproval = async (approved: boolean) => {
    const pendingActionId = execution?.pendingApproval?.pendingActionId;
    if (!execution || !pendingActionId) return;
    const decision = approved ? "APPROVE" : "REJECT";
    setApprovalResolving(true);
    setApprovalFeedback(null);
    try {
      const action = await decidePendingAction({ workspaceId: execution.workspaceId, pendingActionId, decision });
      const outcome = describeDecidedAction(action);
      setApprovalFeedback(outcome.message);
      // Leave the outcome on screen briefly, then close the approval panel.
      setTimeout(() => {
        useNexus.setState(s => decisionUpdate(s.execution, action));
        setApprovalFeedback(null);
      }, APPROVAL_OUTCOME_VISIBLE_MS);
    } catch (err) {
      setApprovalFeedback(`Error: ${errorMessage(err)}`);
    } finally {
      setApprovalResolving(false);
    }
  };

  // Deliverable Blob Download Helper
  const handleDownloadDeliverable = (artifact: Artifact) => {
    const mimeMap: Record<string, string> = {
      md: "text/markdown",
      html: "text/html",
      csv: "text/csv",
      json: "application/json",
      txt: "text/plain",
    };
    const ext = artifact.name.split(".").pop()?.toLowerCase() || "txt";
    const mime = mimeMap[ext] || "text/plain";
    const blob = new Blob([artifact.content], { type: `${mime};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = artifact.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const coreCoords = getCorePositions();

  // If there is no active execution and no result to show, keep background clean
  if (!execution) {
    return null;
  }

  return (
    <div
      className="nexus-multi-workspace-root"
      style={{
        position: "fixed",
        inset: 0,
        pointerEvents: "none",
        zIndex: 26,
        overflow: "hidden",
      }}
    >
      {/* =========================================================================
          ANIMATED SVG NEURAL CONNECTION LINES TO EACH FLOATING WINDOW
          ========================================================================= */}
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
          <linearGradient id="neuralExecGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#9585f0" stopOpacity="0.9" />
            <stop offset="50%" stopColor="#00e5ff" stopOpacity="1" />
            <stop offset="100%" stopColor="#69f0ae" stopOpacity="0.9" />
          </linearGradient>

          <linearGradient id="neuralToolsGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#00e5ff" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#69f0ae" stopOpacity="1" />
          </linearGradient>

          <linearGradient id="neuralWorkspaceGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#e040fb" stopOpacity="0.85" />
            <stop offset="50%" stopColor="#9585f0" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#00e5ff" stopOpacity="0.9" />
          </linearGradient>

          <linearGradient id="neuralAgentsGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#9585f0" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#c3b5ff" stopOpacity="1" />
          </linearGradient>

          <linearGradient id="neuralApprovalGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ffb300" stopOpacity="0.9" />
            <stop offset="50%" stopColor="#ff8f00" stopOpacity="1" />
            <stop offset="100%" stopColor="#ffd54f" stopOpacity="0.95" />
          </linearGradient>

          <filter id="multiGlowCyan" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3.2" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>

          <filter id="multiGlowAmber" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
        </defs>

        {/* 1. Line to EXECUTING ORCHESTRATOR PANEL */}
        {panelVisibility.executing && (
          <g>
            <path
              d={computeNeuralCurve(
                coreCoords.core,
                positions.executing,
                "executing",
                sizes.executing.width,
                sizes.executing.height
              )}
              fill="none"
              stroke="url(#neuralExecGrad)"
              strokeWidth="2.2"
              strokeDasharray="8 6"
              filter="url(#multiGlowCyan)"
              style={{ animation: "nexus-flow-dash 1.8s linear infinite" }}
            />
            <circle r="3.5" fill="#00e5ff" filter="url(#multiGlowCyan)">
              <animateMotion
                path={computeNeuralCurve(
                  coreCoords.core,
                  positions.executing,
                  "executing",
                  sizes.executing.width,
                  sizes.executing.height
                )}
                dur="2.2s"
                repeatCount="indefinite"
              />
            </circle>
          </g>
        )}

        {/* 2. Line to ACTIVE TOOLS & CONNECTORS PANEL */}
        {panelVisibility.tools && (
          <g>
            <path
              d={computeNeuralCurve(
                coreCoords.action,
                positions.tools,
                "tools",
                sizes.tools.width,
                sizes.tools.height
              )}
              fill="none"
              stroke="url(#neuralToolsGrad)"
              strokeWidth="2"
              strokeDasharray="7 5"
              filter="url(#multiGlowCyan)"
              style={{ animation: "nexus-flow-dash 2s linear infinite" }}
            />
            <circle r="3" fill="#69f0ae" filter="url(#multiGlowCyan)">
              <animateMotion
                path={computeNeuralCurve(
                  coreCoords.action,
                  positions.tools,
                  "tools",
                  sizes.tools.width,
                  sizes.tools.height
                )}
                dur="2.5s"
                repeatCount="indefinite"
              />
            </circle>
          </g>
        )}

        {/* 3. Line to LIVE WORKSPACE & DELIVERABLES PANEL */}
        {panelVisibility.workspace && (
          <g>
            <path
              d={computeNeuralCurve(
                coreCoords.synthesis,
                positions.workspace,
                "workspace",
                sizes.workspace.width,
                sizes.workspace.height
              )}
              fill="none"
              stroke="url(#neuralWorkspaceGrad)"
              strokeWidth="2.2"
              strokeDasharray="8 5"
              filter="url(#multiGlowCyan)"
              style={{ animation: "nexus-flow-dash 1.9s linear infinite" }}
            />
            <circle r="3.5" fill="#e040fb" filter="url(#multiGlowCyan)">
              <animateMotion
                path={computeNeuralCurve(
                  coreCoords.synthesis,
                  positions.workspace,
                  "workspace",
                  sizes.workspace.width,
                  sizes.workspace.height
                )}
                dur="2.4s"
                repeatCount="indefinite"
              />
            </circle>
          </g>
        )}

        {/* 4. Line to SPECIALIST AGENTS SQUAD PANEL */}
        {panelVisibility.agents && (
          <g>
            <path
              d={computeNeuralCurve(
                coreCoords.router,
                positions.agents,
                "agents",
                sizes.agents.width,
                sizes.agents.height
              )}
              fill="none"
              stroke="url(#neuralAgentsGrad)"
              strokeWidth="2.2"
              strokeDasharray="7 5"
              filter="url(#multiGlowCyan)"
              style={{ animation: "nexus-flow-dash 2.2s linear infinite" }}
            />
            <circle r="3.5" fill="#9585f0" filter="url(#multiGlowCyan)">
              <animateMotion
                path={computeNeuralCurve(
                  coreCoords.router,
                  positions.agents,
                  "agents",
                  sizes.agents.width,
                  sizes.agents.height
                )}
                dur="2.6s"
                repeatCount="indefinite"
              />
            </circle>
          </g>
        )}

        {/* 5. Line to APPROVAL REQUIRED PANEL */}
        {isRealApprovalRequired && panelVisibility.approval && (
          <g>
            <path
              d={computeNeuralCurve(
                coreCoords.core,
                positions.approval,
                "approval",
                sizes.approval.width,
                sizes.approval.height
              )}
              fill="none"
              stroke="url(#neuralApprovalGrad)"
              strokeWidth="2.8"
              strokeDasharray="9 5"
              filter="url(#multiGlowAmber)"
              style={{ animation: "nexus-flow-dash 1.4s linear infinite" }}
            />
            <circle r="4.5" fill="#ffb300" filter="url(#multiGlowAmber)">
              <animateMotion
                path={computeNeuralCurve(
                  coreCoords.core,
                  positions.approval,
                  "approval",
                  sizes.approval.width,
                  sizes.approval.height
                )}
                dur="1.7s"
                repeatCount="indefinite"
              />
            </circle>
          </g>
        )}
      </svg>

      {/* =========================================================================
          PANEL 1: ORCHESTRATION & RUNTIME LIFECYCLE
          ========================================================================= */}
      {panelVisibility.executing && (
        <div
          onPointerDown={(e) => handlePointerDown("executing", e)}
          className={`nexus-floating-modular-panel panel-orchestrator ${closingAnim ? "panel-closing" : ""}`}
          style={{
            position: "absolute",
            left: `${positions.executing.x}px`,
            top: `${positions.executing.y}px`,
            width: `${sizes.executing.width}px`,
            maxHeight: minimized.executing ? "46px" : `${sizes.executing.height}px`,
            zIndex: zIndices.executing,
            pointerEvents: "auto",
            display: "flex",
            flexDirection: "column",
          }}
        >
          {/* Header */}
          <div className="modular-panel-header">
            <div className="modular-panel-title">
              <GripHorizontal size={14} className="panel-grip" />
              <span className="live-status-dot cyan-pulse" />
              <span className="panel-category-tag">ORCHESTRATOR</span>
              <span className="panel-status-chip">{execution.status || "RUNNING"}</span>
              <div className="panel-eq-meter">
                <span className="panel-eq-bar" />
                <span className="panel-eq-bar" />
                <span className="panel-eq-bar" />
                <span className="panel-eq-bar" />
              </div>
            </div>

            <div className="modular-header-actions">
              <span className="panel-timer-chip">{formattedTimer}</span>
              <button
                className="panel-control-btn"
                title={minimized.executing ? "Expand" : "Minimize"}
                onClick={(e) => {
                  e.stopPropagation();
                  setMinimized((p) => ({ ...p, executing: !p.executing }));
                }}
              >
                {minimized.executing ? <Maximize2 size={12} /> : <Minimize2 size={12} />}
              </button>
              <button
                className="panel-control-btn close-btn"
                title="Close Panel"
                onClick={(e) => {
                  e.stopPropagation();
                  setPanelVisibility((p) => ({ ...p, executing: false }));
                }}
              >
                <X size={12} />
              </button>
            </div>
          </div>

          {/* Body */}
          {!minimized.executing && (
            <div className="modular-panel-body no-drag">
              {/* Directive Goal */}
              <div className="directive-summary-card">
                <div className="directive-label-row">
                  <span className="directive-label">DIRECTIVE INTAKE</span>
                  <span className="directive-pill">AUTONOMOUS</span>
                </div>
                <span className="directive-text">{execution.command}</span>
              </div>

              {/* Progress Track */}
              <div className="runtime-progress-wrap">
                <div className="runtime-progress-info">
                  <span>LIFECYCLE STAGES ({completedStagesCount}/5)</span>
                  <span className="runtime-progress-pct">{stagePercentage}%</span>
                </div>
                <div className="runtime-progress-track">
                  <div className="runtime-progress-fill" style={{ width: `${stagePercentage}%` }} />
                </div>
              </div>

              {/* 5 Real Execution Stages */}
              <div className="runtime-stages-list">
                <div className="stage-item completed">
                  <span className="stage-check"><Check size={11} /></span>
                  <span>Goal Intake & Structured Router</span>
                </div>
                <div className={`stage-item ${execution.agentIds?.length ? "completed" : "active"}`}>
                  <span className="stage-check"><Check size={11} /></span>
                  <span>Specialist & Permission Roster</span>
                </div>
                <div className={`stage-item ${hasSucceededToolRoute ? "completed" : isExecuting ? "active" : ""}`}>
                  <span className="stage-check"><Check size={11} /></span>
                  <span>Connector Gateway & Tool Invocations</span>
                </div>
                <div className={`stage-item ${execution.verification?.verified ? "completed" : "pending"}`}>
                  <span className="stage-check"><Check size={11} /></span>
                  <span>Deterministic Verification</span>
                </div>
                <div className={`stage-item ${execution.phase === "complete" ? "completed" : "pending"}`}>
                  <span className="stage-check"><Check size={11} /></span>
                  <span>Deliverable Finalization</span>
                </div>
              </div>

              {/* Action Footer */}
              <div className="modular-panel-footer">
                {isExecuting && (
                  <button
                    className="panel-cancel-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (cancelExecution) cancelExecution();
                    }}
                  >
                    <StopCircle size={12} />
                    <span>Stop Execution</span>
                  </button>
                )}
                <button
                  className="panel-primary-btn"
                  onClick={() => useNexus.setState({ resultWindowOpen: true })}
                >
                  <Sparkles size={12} />
                  <span>Consolidated Result</span>
                </button>
              </div>
            </div>
          )}

          {/* Corner Resize Handle */}
          {!minimized.executing && (
            <div
              className="modular-resize-handle"
              onPointerDown={(e) => handleResizePointerDown("executing", e)}
            />
          )}
        </div>
      )}

      {/* =========================================================================
          PANEL 2: ACTIVE TOOLS & CONNECTOR GATEWAYS
          ========================================================================= */}
      {panelVisibility.tools && (
        <div
          onPointerDown={(e) => handlePointerDown("tools", e)}
          className={`nexus-floating-modular-panel panel-tools ${closingAnim ? "panel-closing" : ""}`}
          style={{
            position: "absolute",
            left: `${positions.tools.x}px`,
            top: `${positions.tools.y}px`,
            width: `${sizes.tools.width}px`,
            maxHeight: minimized.tools ? "46px" : `${sizes.tools.height}px`,
            zIndex: zIndices.tools,
            pointerEvents: "auto",
            display: "flex",
            flexDirection: "column",
          }}
        >
          {/* Header */}
          <div className="modular-panel-header">
            <div className="modular-panel-title">
              <GripHorizontal size={14} className="panel-grip" />
              <Plug size={13} style={{ color: "#69f0ae" }} />
              <span className="panel-category-tag" style={{ color: "#69f0ae" }}>TOOLS & GATEWAYS</span>
              <span className="panel-count-badge">{execution.toolRoutes?.length || 0}</span>
              <div className="panel-eq-meter">
                <span className="panel-eq-bar" style={{ background: "#69f0ae" }} />
                <span className="panel-eq-bar" style={{ background: "#69f0ae" }} />
                <span className="panel-eq-bar" style={{ background: "#69f0ae" }} />
                <span className="panel-eq-bar" style={{ background: "#69f0ae" }} />
              </div>
            </div>

            <div className="modular-header-actions">
              <button
                className="panel-control-btn"
                title={minimized.tools ? "Expand" : "Minimize"}
                onClick={(e) => {
                  e.stopPropagation();
                  setMinimized((p) => ({ ...p, tools: !p.tools }));
                }}
              >
                {minimized.tools ? <Maximize2 size={12} /> : <Minimize2 size={12} />}
              </button>
              <button
                className="panel-control-btn close-btn"
                title="Close Panel"
                onClick={(e) => {
                  e.stopPropagation();
                  setPanelVisibility((p) => ({ ...p, tools: false }));
                }}
              >
                <X size={12} />
              </button>
            </div>
          </div>

          {/* Body */}
          {!minimized.tools && (
            <div className="modular-panel-body no-drag">
              {/* Connectors available to / used by this run's agents */}
              {connectorChips.length > 0 && (
                <div className="active-connectors-chips">
                  {connectorChips.slice(0, MAX_CONNECTOR_CHIPS).map((chip) => (
                    <span
                      key={chip.key}
                      className={`connector-chip${chip.state === "idle" ? "" : " active"}${chip.state === "failed" ? " failed" : ""}`}
                      title={
                        chip.calls > 0
                          ? `${chip.name}: ${chip.calls} call${chip.calls === 1 ? "" : "s"} in this run`
                          : `${chip.name}: available, not called yet`
                      }
                    >
                      <span className="connector-led" />
                      {connectorChipIcon(chip)} {chip.name}
                      {chip.calls > 0 && <span className="connector-chip-count">×{chip.calls}</span>}
                    </span>
                  ))}
                  {hiddenConnectorChips.length > 0 && (
                    <span className="connector-chip" title={hiddenConnectorChips.map((c) => c.name).join(", ")}>
                      +{hiddenConnectorChips.length} more
                    </span>
                  )}
                </div>
              )}

              {/* Tool Execution Items */}
              <div className="tool-execution-stream">
                {execution.toolRoutes && execution.toolRoutes.length > 0 ? (
                  execution.toolRoutes.map((route: ToolRouteItem, idx: number) => (
                    <div
                      key={route.toolCallId || idx}
                      className={`tool-stream-card${toolRouteStatus(route) === "failed" ? " failed" : ""}`}
                    >
                      <div className="tool-stream-header">
                        <span className="tool-stream-name">
                          <Wrench size={11} />
                          {route.toolKey}
                        </span>
                        {route.durationMs !== undefined && (
                          <span className="tool-stream-latency">{route.durationMs}ms</span>
                        )}
                        <ToolStatusBadge route={route} />
                      </div>
                      <div className="tool-stream-action">{route.actionRoute}</div>
                      {route.message && (
                        <div className="tool-stream-msg">{route.message}</div>
                      )}
                    </div>
                  ))
                ) : (
                  <div className="gateway-radar-container">
                    <div className="gateway-radar-pulse">
                      <Plug size={16} style={{ color: "#69f0ae" }} />
                    </div>
                    <div className="gateway-radar-title">
                      {isExecuting ? "NO TOOL CALLS YET" : "NO TOOL CALLS IN THIS RUN"}
                    </div>
                    <div className="gateway-radar-sub">
                      {isExecuting
                        ? connectorChips.length > 0
                          ? `Waiting for the specialist to call a tool · ${connectorChips.length} connector${connectorChips.length === 1 ? "" : "s"} available`
                          : "Waiting for the specialist to call a tool"
                        : execution.phase === "rejected"
                          ? "The run ended before any tool was called"
                          : "The specialist answered without calling any tools"}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Corner Resize Handle */}
          {!minimized.tools && (
            <div
              className="modular-resize-handle"
              onPointerDown={(e) => handleResizePointerDown("tools", e)}
            />
          )}
        </div>
      )}

      {/* =========================================================================
          PANEL 3: LIVE WORKSPACE & OUTPUT DELIVERABLES
          ========================================================================= */}
      {panelVisibility.workspace && (
        <div
          onPointerDown={(e) => handlePointerDown("workspace", e)}
          className={`nexus-floating-modular-panel panel-workspace ${closingAnim ? "panel-closing" : ""}`}
          style={{
            position: "absolute",
            left: `${positions.workspace.x}px`,
            top: `${positions.workspace.y}px`,
            width: `${sizes.workspace.width}px`,
            maxHeight: minimized.workspace ? "46px" : `${sizes.workspace.height}px`,
            zIndex: zIndices.workspace,
            pointerEvents: "auto",
            display: "flex",
            flexDirection: "column",
          }}
        >
          {/* Header */}
          <div className="modular-panel-header">
            <div className="modular-panel-title">
              <GripHorizontal size={14} className="panel-grip" />
              <Activity size={13} style={{ color: "#e040fb" }} />
              <span className="panel-category-tag" style={{ color: "#e040fb" }}>LIVE WORKSPACE</span>
              <span className="panel-count-badge">
                {execution.artifacts?.length || 0} Artifacts
              </span>
              <div className="panel-eq-meter">
                <span className="panel-eq-bar" style={{ background: "#e040fb" }} />
                <span className="panel-eq-bar" style={{ background: "#e040fb" }} />
                <span className="panel-eq-bar" style={{ background: "#e040fb" }} />
                <span className="panel-eq-bar" style={{ background: "#e040fb" }} />
              </div>
            </div>

            <div className="modular-header-actions">
              <button
                className="panel-control-btn"
                title={minimized.workspace ? "Expand" : "Minimize"}
                onClick={(e) => {
                  e.stopPropagation();
                  setMinimized((p) => ({ ...p, workspace: !p.workspace }));
                }}
              >
                {minimized.workspace ? <Maximize2 size={12} /> : <Minimize2 size={12} />}
              </button>
              <button
                className="panel-control-btn close-btn"
                title="Close Panel"
                onClick={(e) => {
                  e.stopPropagation();
                  setPanelVisibility((p) => ({ ...p, workspace: false }));
                }}
              >
                <X size={12} />
              </button>
            </div>
          </div>

          {/* Body */}
          {!minimized.workspace && (
            <div className="modular-panel-body no-drag">
              {/* Deliverable Artifacts */}
              {execution.artifacts && execution.artifacts.length > 0 ? (
                <div className="workspace-artifacts-container">
                  <div className="section-mini-heading">
                    <Sparkles size={11} /> GENERATED DELIVERABLES
                  </div>
                  <div className="artifacts-cards-grid">
                    {execution.artifacts.map((art: Artifact, idx: number) => (
                      <div key={idx} className="modular-artifact-card">
                        <div className="modular-art-left">
                          <FileCheck2 size={18} className="art-file-icon" />
                          <div>
                            <span className="art-filename">{art.name}</span>
                            <span className="art-size">
                              {art.content.length > 1024
                                ? `${(art.content.length / 1024).toFixed(1)} KB`
                                : `${art.content.length} B`}{" "}
                              · Verified
                            </span>
                          </div>
                        </div>

                        <div className="modular-art-actions">
                          <button
                            className="art-action-btn"
                            title="Preview Content"
                            onClick={() => setPreviewArtifact(art)}
                          >
                            <Eye size={12} />
                          </button>
                          <button
                            className="art-action-btn download-highlight"
                            title="Download Deliverable"
                            onClick={() => handleDownloadDeliverable(art)}
                          >
                            <Download size={12} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="workspace-live-stream-box">
                  <div className="live-stream-terminal-bar">
                    <span>NEXUS-FEED://live-synthesis-stream</span>
                    <span>TTY1 · ACTIVE</span>
                  </div>
                  <div className="live-stream-text">
                    <span className="terminal-prompt">&gt;</span>
                    {execution.result ? (
                      execution.result.slice(0, 360) + (execution.result.length > 360 ? "..." : "")
                    ) : (
                      <>
                        Synthesizing operational output and assembling artifacts...
                        <span className="streaming-cursor">▌</span>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Preview Drawer */}
              {previewArtifact && (
                <div className="artifact-inline-preview">
                  <div className="preview-top">
                    <span>{previewArtifact.name}</span>
                    <button onClick={() => setPreviewArtifact(null)}>
                      <X size={12} />
                    </button>
                  </div>
                  <pre className="preview-content">{previewArtifact.content.slice(0, 800)}</pre>
                </div>
              )}
            </div>
          )}

          {/* Corner Resize Handle */}
          {!minimized.workspace && (
            <div
              className="modular-resize-handle"
              onPointerDown={(e) => handleResizePointerDown("workspace", e)}
            />
          )}
        </div>
      )}

      {/* =========================================================================
          PANEL 4: SPECIALIST SQUAD & AGENTS
          ========================================================================= */}
      {panelVisibility.agents && (
        <div
          onPointerDown={(e) => handlePointerDown("agents", e)}
          className={`nexus-floating-modular-panel panel-agents ${closingAnim ? "panel-closing" : ""}`}
          style={{
            position: "absolute",
            left: `${positions.agents.x}px`,
            top: `${positions.agents.y}px`,
            width: `${sizes.agents.width}px`,
            maxHeight: minimized.agents ? "46px" : `${sizes.agents.height}px`,
            zIndex: zIndices.agents,
            pointerEvents: "auto",
            display: "flex",
            flexDirection: "column",
          }}
        >
          {/* Header */}
          <div className="modular-panel-header">
            <div className="modular-panel-title">
              <GripHorizontal size={14} className="panel-grip" />
              <Bot size={14} style={{ color: "#9585f0" }} />
              <span className="panel-category-tag" style={{ color: "#9585f0" }}>SPECIALIST SQUAD</span>
              <span className="panel-count-badge">{mobilizedSpecialists.length}</span>
              <div className="panel-eq-meter">
                <span className="panel-eq-bar" style={{ background: "#9585f0" }} />
                <span className="panel-eq-bar" style={{ background: "#9585f0" }} />
                <span className="panel-eq-bar" style={{ background: "#9585f0" }} />
                <span className="panel-eq-bar" style={{ background: "#9585f0" }} />
              </div>
            </div>

            <div className="modular-header-actions">
              <button
                className="panel-control-btn"
                title={minimized.agents ? "Expand" : "Minimize"}
                onClick={(e) => {
                  e.stopPropagation();
                  setMinimized((p) => ({ ...p, agents: !p.agents }));
                }}
              >
                {minimized.agents ? <Maximize2 size={12} /> : <Minimize2 size={12} />}
              </button>
              <button
                className="panel-control-btn close-btn"
                title="Close Panel"
                onClick={(e) => {
                  e.stopPropagation();
                  setPanelVisibility((p) => ({ ...p, agents: false }));
                }}
              >
                <X size={12} />
              </button>
            </div>
          </div>

          {/* Body */}
          {!minimized.agents && (
            <div className="modular-panel-body no-drag">
              {/* Multi-Agent Tabs */}
              {mobilizedSpecialists.length > 1 && (
                <div className="specialist-squad-tabs">
                  {mobilizedSpecialists.map((sp, idx) => (
                    <button
                      key={idx}
                      className={`squad-tab-btn ${activeAgentTab === idx ? "active" : ""}`}
                      onClick={() => setActiveAgentTab(idx)}
                    >
                      <span className="squad-tab-dot" />
                      <span>{sp.displayName || sp.name}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Specialist Profile Card */}
              <div className="specialist-profile-card">
                <div className="profile-top-row">
                  <div className="specialist-avatar-ring">
                    <Bot size={18} style={{ color: "#c3b5ff" }} />
                  </div>
                  <div>
                    <h4 className="specialist-display-name">
                      {currentSpecialist.displayName || currentSpecialist.name}
                    </h4>
                    <p className="specialist-role-desc">{currentSpecialist.role}</p>
                  </div>
                </div>

                {/* Neural Waveform Audio Meter */}
                <div className="specialist-waveform-row">
                  <span className="waveform-label">
                    <Network size={11} style={{ color: "#a594fd" }} />
                    Neural Stream Active
                  </span>
                  <div className="waveform-bars">
                    <span className="waveform-bar" />
                    <span className="waveform-bar" />
                    <span className="waveform-bar" />
                    <span className="waveform-bar" />
                    <span className="waveform-bar" />
                  </div>
                </div>

                <div className="specialist-action-box">
                  <span className="action-box-label">CURRENT OPERATION</span>
                  <p className="action-box-text">
                    {isExecuting
                      ? `Mobilized for task execution. Dispatching verified tools and synthesizing operational requirements.`
                      : `Execution complete. All deliverables verified deterministically.`}
                  </p>
                </div>

                {/* Capabilities */}
                <div className="specialist-caps-row">
                  {currentSpecialist.capabilities?.map((cap: string, cidx: number) => (
                    <span key={cidx} className="cap-tag-pill">
                      {cap.replace(/_/g, " ")}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Corner Resize Handle */}
          {!minimized.agents && (
            <div
              className="modular-resize-handle"
              onPointerDown={(e) => handleResizePointerDown("agents", e)}
            />
          )}
        </div>
      )}

      {/* =========================================================================
          PANEL 5: HUMAN APPROVAL REQUIRED (As in Screenshot 1!)
          ========================================================================= */}
      {isRealApprovalRequired && panelVisibility.approval && (
        <div
          onPointerDown={(e) => handlePointerDown("approval", e)}
          className={`nexus-floating-modular-panel approval-panel-glow ${closingAnim ? "panel-closing" : ""}`}
          style={{
            position: "absolute",
            left: `${positions.approval.x}px`,
            top: `${positions.approval.y}px`,
            width: `${sizes.approval.width}px`,
            zIndex: zIndices.approval,
            pointerEvents: "auto",
            display: "flex",
            flexDirection: "column",
          }}
        >
          {/* Header */}
          <div className="modular-panel-header approval-header">
            <div className="modular-panel-title">
              <GripHorizontal size={14} className="panel-grip" />
              <ShieldAlert size={14} style={{ color: "#ffb300" }} />
              <span className="approval-badge-text">APPROVAL REQUIRED</span>
            </div>

            <div className="modular-header-actions">
              <button
                className="panel-control-btn close-btn"
                title="Dismiss"
                onClick={(e) => {
                  e.stopPropagation();
                  setPanelVisibility((p) => ({ ...p, approval: false }));
                }}
              >
                <X size={12} />
              </button>
            </div>
          </div>

          {/* Body */}
          <div className="modular-panel-body no-drag">
            <div className="approval-subject">
              {execution.pendingApproval?.summary || "Action waiting for your approval"}
            </div>

            {/* Only what the queued action actually carries; no sample recipient or amount. */}
            <div className="approval-target-card">
              <span className="approval-target-name">
                {execution.pendingApproval?.details?.recipient || execution.pendingApproval?.details?.connectorName || "Connector action"}
              </span>
              {typeof execution.pendingApproval?.details?.amount === "number" && (
                <span className="approval-target-amount">
                  {`SGD $${execution.pendingApproval.details.amount.toLocaleString()}`}
                </span>
              )}
            </div>

            {approvalFeedback && (
              <div className="approval-feedback-banner">{approvalFeedback}</div>
            )}

            <div className="approval-btn-row">
              <button
                className="approval-dismiss-btn"
                disabled={approvalResolving || Boolean(approvalFeedback) || !execution.result}
                onClick={() => useNexus.setState({
                  execution: { ...execution, phase: "complete", pendingApproval: null },
                  agentWorkspaceOpen: false,
                  resultWindowOpen: true,
                })}
              >
                Review later
              </button>
              <button
                className="approval-dismiss-btn"
                disabled={approvalResolving || Boolean(approvalFeedback && !approvalFeedback.startsWith("Error"))}
                onClick={() => handleResolveApproval(false)}
              >
                Cancel
              </button>
              <button
                className="approval-authorize-btn"
                disabled={approvalResolving || Boolean(approvalFeedback && !approvalFeedback.startsWith("Error"))}
                onClick={() => handleResolveApproval(true)}
              >
                {approvalResolving ? "Authorizing..." : "✓ Authorize"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          BOTTOM DOCK BAR TO RESTORE CLOSED PANELS
          ========================================================================= */}
      <div className="floating-panels-dock-bar">
        <button
          className={`dock-restore-btn ${panelVisibility.executing ? "active" : ""}`}
          onClick={() =>
            setPanelVisibility((p) => ({ ...p, executing: !p.executing }))
          }
        >
          <Network size={12} /> Orchestrator
        </button>
        <button
          className={`dock-restore-btn ${panelVisibility.tools ? "active" : ""}`}
          onClick={() => setPanelVisibility((p) => ({ ...p, tools: !p.tools }))}
        >
          <Plug size={12} /> Tools
        </button>
        <button
          className={`dock-restore-btn ${panelVisibility.workspace ? "active" : ""}`}
          onClick={() =>
            setPanelVisibility((p) => ({ ...p, workspace: !p.workspace }))
          }
        >
          <Activity size={12} /> Live Feed
        </button>
        <button
          className={`dock-restore-btn ${panelVisibility.agents ? "active" : ""}`}
          onClick={() => setPanelVisibility((p) => ({ ...p, agents: !p.agents }))}
        >
          <Bot size={12} /> Squad
        </button>
        {isRealApprovalRequired && (
          <button
            className={`dock-restore-btn amber-highlight ${panelVisibility.approval ? "active" : ""}`}
            onClick={() =>
              setPanelVisibility((p) => ({ ...p, approval: !p.approval }))
            }
          >
            <ShieldAlert size={12} /> Approval
          </button>
        )}
        <button
          className={`dock-restore-btn result-highlight ${resultWindowOpen ? "active" : ""}`}
          onClick={() => useNexus.setState({ resultWindowOpen: !resultWindowOpen })}
          title="Toggle Result & AI Response Tab"
        >
          <Sparkles size={12} /> Result Tab
        </button>
      </div>
    </div>
  );
}
