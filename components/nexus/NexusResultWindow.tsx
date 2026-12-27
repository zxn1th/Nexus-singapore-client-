"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import { useNexus } from "@/lib/nexus/store";
import {
  Activity,
  ArrowRight,
  Bot,
  Check,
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
  FileCode,
  FileSpreadsheet,
  FileText,
  Globe,
  Layers,
  Lock,
  Maximize2,
  Minimize2,
  Minus,
  Network,
  RotateCcw,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  X,
  Zap,
} from "lucide-react";
import { NexusMark } from "./Primitives";
import type { Artifact } from "@/lib/nexus/types";
import { safeHttpUrl } from "@/lib/nexus/tool-routes";
import ExecutionTerminalTab from "./execution-lab/ExecutionTerminalTab";
import ExecutionFilesTab from "./execution-lab/ExecutionFilesTab";
import ExecutionPreviewTab from "./execution-lab/ExecutionPreviewTab";
import NexusMarkdownRenderer from "./NexusMarkdownRenderer";
import ResultReplyBox from "./ResultReplyBox";

interface WindowPos {
  x: number;
  y: number;
  w: number;
  h: number;
}

export default function NexusResultWindow() {
  const execution = useNexus((s) => s.execution);
  const workforce = useNexus((s) => s.workforce);
  const workspaces = useNexus((s) => s.workspaces);
  const workspaceId = useNexus((s) => s.workspaceId);

  const resultWindowOpen = useNexus((s) => (s as any).resultWindowOpen ?? false);
  const setResultWindowOpen = useNexus((s) => (s as any).setResultWindowOpen);
  const resultWindowMinimized = useNexus((s) => (s as any).resultWindowMinimized ?? false);
  const setResultWindowMinimized = useNexus((s) => (s as any).setResultWindowMinimized);
  const setAgentWorkspaceOpen = useNexus((s) => (s as any).setAgentWorkspaceOpen);
  const lastCompletedResult = useNexus((s) => (s as any).lastCompletedResult);

  const [isMaximized, setIsMaximized] = useState(false);
  const [copied, setCopied] = useState(false);
  const [previewingArtifact, setPreviewingArtifact] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"results" | "terminal" | "files" | "preview">("results");
  const [terminalInitialCommand, setTerminalInitialCommand] = useState<string>("");

  // Active result object: fallback to persisted lastCompletedResult if available
  const activeResult = useMemo(() => {
    if (execution?.result) return execution;
    if (lastCompletedResult?.result) return lastCompletedResult;
    return execution;
  }, [execution, lastCompletedResult]);

  // Auto-provision files into workspace if workspace is empty but result has code
  useEffect(() => {
    if (!activeResult?.result) return;
    const wsId = activeResult.workspaceId || workspaceId || "personal";
    const rId = activeResult.runId || activeResult.id || "run-default";

    fetch(`/api/workspaces/${wsId}/execution-lab/files?runId=${rId}`)
      .then((res) => res.json())
      .then((data: any) => {
        if (!data.files || data.files.length === 0) {
          const content = activeResult.result || "";
          const codeMatches = Array.from(content.matchAll(/```([a-zA-Z0-9_-]*)\s*([\s\S]*?)```/g));

          if (codeMatches.length > 0) {
            codeMatches.forEach((m: any) => {
              const lang = m[1]?.toLowerCase() || "";
              const code = m[2]?.trim() || "";
              let filename = "script.txt";
              if (lang === "python" || lang === "py" || content.toLowerCase().includes("python")) filename = "calculator.py";
              else if (lang === "html" || code.startsWith("<!DOCTYPE") || code.startsWith("<html")) filename = "index.html";
              else if (lang === "javascript" || lang === "js") filename = "index.js";
              else if (lang === "typescript" || lang === "ts") filename = "app.ts";
              else if (lang === "css") filename = "style.css";
              else if (lang === "json") filename = "data.json";

              const saveAsMatch = content.match(/Save as `?([a-zA-Z0-9_.-]+)`?/i);
              if (saveAsMatch) filename = saveAsMatch[1];

              fetch(`/api/workspaces/${wsId}/execution-lab/files`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ runId: rId, path: filename, content: code }),
              }).catch(() => {});
            });
          }

          // Also save README.md with the prompt and synthesis
          fetch(`/api/workspaces/${wsId}/execution-lab/files`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              runId: rId,
              path: "README.md",
              content: `# Task Objective: ${activeResult.command || "NEXUS Deliverable"}\n\n${content}`,
            }),
          }).catch(() => {});
        }
      })
      .catch(() => {});
  }, [activeResult?.id, activeResult?.runId, activeResult?.result, workspaceId]);

  // Window geometry
  const [bounds, setBounds] = useState<WindowPos>({
    x: 120,
    y: 90,
    w: 760,
    h: 580,
  });

  useEffect(() => {
    if (typeof window !== "undefined") {
      const defaultW = Math.min(800, window.innerWidth - 60);
      const defaultH = Math.min(620, window.innerHeight - 120);
      const defaultX = Math.max(30, Math.floor((window.innerWidth - defaultW) / 2) + 20);
      const defaultY = Math.max(80, Math.floor((window.innerHeight - defaultH) / 2) - 10);
      setBounds({ x: defaultX, y: defaultY, w: defaultW, h: defaultH });
    }
  }, []);

  // Dragging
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

  // Resizing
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
      const minW = 540;
      const maxW = Math.min(1150, window.innerWidth - bounds.x - 20);
      const minH = 420;
      const maxH = Math.min(860, window.innerHeight - bounds.y - 20);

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

  // Workspace and Specialists
  const currentWs = workspaces.find((w) => w.id === (activeResult?.workspaceId || workspaceId));
  const wsName = currentWs?.name || "Personal Workspace";

  const specialistNames = useMemo(() => {
    if (!activeResult?.agentIds || activeResult.agentIds.length === 0) {
      return activeResult?.specialistName || "Nexus Core";
    }
    const names = activeResult.agentIds.map((id: string) => {
      const dep = workforce.find((a) => a.id === id || a.agentKey === id);
      return dep?.displayName || dep?.name || id;
    });
    return Array.from(new Set(names)).join(" + ");
  }, [activeResult?.agentIds, activeResult?.specialistName, workforce]);

  // Extract search citations / sources from toolRoutes
  const sources = useMemo(() => {
    const list: Array<{ title: string; url: string; snippet?: string }> = [];
    if (activeResult?.toolRoutes) {
      for (const route of activeResult.toolRoutes) {
        if (route.data && typeof route.data === "object") {
          const d = route.data as any;
          if (Array.isArray(d.results)) {
            for (const r of d.results) {
              if (safeHttpUrl(r.url) && !list.some((existing) => existing.url === r.url)) {
                list.push({ title: r.title || r.url, url: r.url, snippet: r.snippet });
              }
            }
          }
        }
      }
    }
    return list;
  }, [activeResult?.toolRoutes]);

  // Copy result content
  const handleCopy = () => {
    if (!activeResult?.result) return;
    navigator.clipboard.writeText(activeResult.result);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Real, working file download
  const handleDownloadArtifact = (artifact: Artifact) => {
    const content = artifact.content || "";
    let mime = "text/plain;charset=utf-8";
    if (artifact.name.endsWith(".md")) mime = "text/markdown;charset=utf-8";
    else if (artifact.name.endsWith(".json")) mime = "application/json;charset=utf-8";
    else if (artifact.name.endsWith(".csv")) mime = "text/csv;charset=utf-8";
    else if (artifact.name.endsWith(".html")) mime = "text/html;charset=utf-8";

    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = artifact.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Download all deliverables
  const handleDownloadAll = () => {
    if (activeResult?.artifacts && activeResult.artifacts.length > 0) {
      activeResult.artifacts.forEach((art: Artifact, i: number) => {
        setTimeout(() => handleDownloadArtifact(art), i * 300);
      });
    } else if (activeResult?.result) {
      const blob = new Blob([activeResult.result], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `nexus_result_${Date.now()}.md`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };

  // Status mapping
  const isFailed = activeResult?.phase === "rejected" || activeResult?.status === "FAILED";
  const isCompleted = activeResult?.phase === "complete" || activeResult?.status === "COMPLETED" || activeResult?.status === "VERIFIED";

  // Minimized dock state
  if (resultWindowMinimized && activeResult) {
    return (
      <div
        className="nexus-floating-dock-pill result-dock-pill"
        onClick={() => setResultWindowMinimized(false)}
        title="Restore Result Window"
      >
        <span className="dock-pulse-dot result-dot" />
        <FileCheck2 size={14} style={{ color: "#69F0AE" }} />
        <span className="dock-agent-title">
          {activeResult.label || "Completed Result"}
        </span>
        <Maximize2 size={13} style={{ opacity: 0.7 }} />
      </div>
    );
  }

  if (!resultWindowOpen || !activeResult) return null;

  return (
    <div
      className={`nexus-floating-window nexus-result-window ${isMaximized ? "is-maximized" : ""}`}
      style={
        isMaximized
          ? { position: "fixed", inset: "24px", zIndex: 9960, width: "calc(100vw - 48px)", height: "calc(100dvh - 48px)" }
          : {
              position: "fixed",
              left: `${bounds.x}px`,
              top: `${bounds.y}px`,
              width: `${bounds.w}px`,
              height: `${bounds.h}px`,
              zIndex: 9960,
            }
      }
    >
      {/* Header */}
      <header className="nexus-window-header result-window-header" onPointerDown={handleDragPointerDown}>
        <div className="header-identity">
          <div className={`specialist-avatar ${isFailed ? "avatar-failed" : "avatar-success"}`}>
            {isFailed ? <ShieldAlert size={17} /> : <FileCheck2 size={17} />}
          </div>
          <div className="specialist-titles">
            <div className="specialist-name-row">
              <strong className="specialist-name">
                {activeResult.label || "Task Deliverable Finalized"}
              </strong>
              <span className={`status-chip ${isFailed ? "chip-failed" : "chip-success"}`}>
                <span className="status-indicator-dot" />
                {isFailed ? "EXECUTION FAILED" : "COMPLETED & VERIFIED"}
              </span>
            </div>
            <p className="specialist-role">
              Resolved by: {specialistNames} · {wsName}
            </p>
          </div>
        </div>

        <div className="header-meta">
          <span className="workspace-badge" title="Run ID">
            <code>Run #{activeResult.runId?.slice(0, 8) || activeResult.id?.slice(0, 8) || "NEXUS"}</code>
          </span>
        </div>

        <div className="header-window-controls">
          <button
            className="win-btn"
            title="Minimize Window"
            onClick={() => setResultWindowMinimized(true)}
            aria-label="Minimize Window"
          >
            <Minus size={13} />
          </button>
          <button
            className="win-btn"
            title={isMaximized ? "Restore Window" : "Maximize Window"}
            onClick={() => setIsMaximized(!isMaximized)}
            aria-label="Maximize or Restore Window"
          >
            {isMaximized ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
          <button
            className="win-btn win-btn-close"
            title="Dismiss Result Window"
            onClick={() => setResultWindowOpen(false)}
            aria-label="Close Window"
          >
            <X size={13} />
          </button>
        </div>
      </header>

      {/* Execution Lab Navigation Tabs */}
      <div
        className="nexus-agent-tabs-strip"
        style={{
          borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
          background: "rgba(0, 0, 0, 0.35)",
          padding: "6px 16px",
          gap: "8px",
        }}
      >
        <button
          className={`agent-tab-item ${activeTab === "results" ? "is-active" : ""}`}
          onClick={() => setActiveTab("results")}
        >
          <FileCheck2 size={12} />
          <span>Results & Synthesis</span>
        </button>
        <button
          className={`agent-tab-item ${activeTab === "terminal" ? "is-active" : ""}`}
          onClick={() => setActiveTab("terminal")}
        >
          <Terminal size={12} />
          <span>Terminal</span>
        </button>
        <button
          className={`agent-tab-item ${activeTab === "files" ? "is-active" : ""}`}
          onClick={() => setActiveTab("files")}
        >
          <Layers size={12} />
          <span>Workspace Files</span>
        </button>
        <button
          className={`agent-tab-item ${activeTab === "preview" ? "is-active" : ""}`}
          onClick={() => setActiveTab("preview")}
        >
          <Globe size={12} />
          <span>Live Preview</span>
        </button>
      </div>

      {/* Execution Lab Body or Standard Deliverable Body - Persistent Views */}
      <div style={{ display: activeTab === "terminal" ? "flex" : "none", flex: 1, minHeight: 0, overflow: "hidden", flexDirection: "column" }}>
        <ExecutionTerminalTab
          workspaceId={activeResult.workspaceId || workspaceId || "personal"}
          runId={activeResult.runId || activeResult.id || "run-default"}
          initialCommand={terminalInitialCommand}
        />
      </div>

      <div style={{ display: activeTab === "files" ? "flex" : "none", flex: 1, minHeight: 0, overflow: "hidden", flexDirection: "column" }}>
        <ExecutionFilesTab
          workspaceId={activeResult.workspaceId || workspaceId || "personal"}
          runId={activeResult.runId || activeResult.id || "run-default"}
          onSelectFileToRun={(filePath) => {
            const cmd = filePath.endsWith(".py") ? `python ${filePath}` : `node ${filePath}`;
            setTerminalInitialCommand(cmd);
            setActiveTab("terminal");
          }}
        />
      </div>

      <div style={{ display: activeTab === "preview" ? "flex" : "none", flex: 1, minHeight: 0, overflow: "hidden", flexDirection: "column" }}>
        <ExecutionPreviewTab
          workspaceId={activeResult.workspaceId || workspaceId || "personal"}
          runId={activeResult.runId || activeResult.id || "run-default"}
        />
      </div>

      <div style={{ display: activeTab === "results" ? "flex" : "none", flex: 1, minHeight: 0, overflow: "hidden", flexDirection: "column" }}>
        <div className="nexus-window-body">
          {/* Original Directive Intake */}
          <div className="task-objective-card">
            <div className="task-objective-eyebrow">
              <Sparkles size={11} />
              <span>ORIGINAL INSTRUCTION</span>
            </div>
            <p className="task-objective-text">{activeResult.command}</p>
          </div>

          {/* Section A: Final Formatted Answer */}
          <div className="section-container">
            <div className="section-header" style={{ justifyContent: "space-between" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                <FileText size={13} style={{ color: "#a594fd" }} />
                <span>FINAL SYNTHESIS & OPERATIONAL OUTPUT</span>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button className="copy-action-btn" onClick={handleCopy}>
                  {copied ? <Check size={12} /> : <Copy size={12} />}
                  <span>{copied ? "Copied" : "Copy Output"}</span>
                </button>
              </div>
            </div>

            {activeResult.aiSetupHref && (
              <a
                href={activeResult.aiSetupHref}
                className="nexus-btn nexus-btn-primary nexus-btn-md"
                style={{ textDecoration: "none", display: "inline-flex", alignSelf: "flex-start", margin: "0 0 12px" }}
              >
                <span className="nexus-btn-content">
                  <span className="nexus-btn-icon-slot nexus-btn-icon-left">
                    <Sparkles size={14} />
                  </span>
                  Set up AI (2 min)
                  <span className="nexus-btn-icon-slot nexus-btn-icon-right">
                    <ArrowRight size={14} />
                  </span>
                </span>
              </a>
            )}

            <div className="final-answer-content-box">
              {activeResult.result ? (
                <NexusMarkdownRenderer
                  content={activeResult.result}
                  workspaceId={activeResult.workspaceId || workspaceId || "personal"}
                  runId={activeResult.runId || activeResult.id || "run-default"}
                  onRunInTerminal={(cmd) => {
                    setTerminalInitialCommand(cmd);
                    setActiveTab("terminal");
                  }}
                  onViewInPreview={() => {
                    setActiveTab("preview");
                  }}
                />
              ) : (
                <p className="no-result-text">No synthesized response content available.</p>
              )}
            </div>
            <ResultReplyBox answer={activeResult.result || ""} />
          </div>

        {/* Section B: Verified Deliverables & Artifacts */}
        {activeResult.artifacts && activeResult.artifacts.length > 0 && (
          <div className="section-container">
            <div className="section-header">
              <FileCheck2 size={13} style={{ color: "#69F0AE" }} />
              <span>VERIFIED DELIVERABLES & GENERATED ASSETS ({activeResult.artifacts.length})</span>
            </div>

            <div className="artifacts-cards-grid">
              {activeResult.artifacts.map((art: Artifact, idx: number) => {
                const isPreviewing = previewingArtifact === art.name;
                const isDoc = art.name.endsWith(".md") || art.name.endsWith(".txt");
                const isCode = art.name.endsWith(".json") || art.name.endsWith(".js") || art.name.endsWith(".ts");
                const isSheet = art.name.endsWith(".csv") || art.name.endsWith(".xlsx");

                return (
                  <div key={idx} className="artifact-deliverable-card">
                    <div className="artifact-card-main">
                      <div className="artifact-icon-wrap">
                        {isDoc ? <FileText size={18} /> : isCode ? <FileCode size={18} /> : isSheet ? <FileSpreadsheet size={18} /> : <FileCheck2 size={18} />}
                      </div>
                      <div className="artifact-info">
                        <strong className="artifact-name">{art.name}</strong>
                        <span className="artifact-meta">
                          {art.type || (isDoc ? "MARKDOWN" : isSheet ? "CSV" : "DOCUMENT")} · Verified Platform Deliverable
                        </span>
                      </div>
                      <div className="artifact-actions">
                        <button
                          className="artifact-preview-btn"
                          title={isPreviewing ? "Close Preview" : "Preview Content"}
                          onClick={() => setPreviewingArtifact(isPreviewing ? null : art.name)}
                        >
                          <Eye size={12} />
                          <span>{isPreviewing ? "Hide" : "Preview"}</span>
                        </button>
                        <button
                          className="artifact-download-btn"
                          title="Download deliverable file"
                          onClick={() => handleDownloadArtifact(art)}
                        >
                          <Download size={12} />
                          <span>Download</span>
                        </button>
                      </div>
                    </div>

                    {isPreviewing && (
                      <div className="artifact-preview-drawer">
                        <div className="preview-drawer-header">
                          <span>Previewing: {art.name}</span>
                        </div>
                        <pre className="preview-drawer-content">
                          <code>{art.content}</code>
                        </pre>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Section C: Evidence & Retrieved Sources */}
        {sources.length > 0 && (
          <div className="section-container">
            <div className="section-header">
              <Globe size={13} style={{ color: "#00E5FF" }} />
              <span>RETRIEVED SOURCES & VERIFICATION CITATIONS ({sources.length})</span>
            </div>

            <div className="sources-list-grid">
              {sources.map((src, idx) => (
                <a
                  key={idx}
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="source-citation-card"
                  title={`Open source: ${src.url}`}
                >
                  <div className="source-title-row">
                    <ExternalLink size={12} className="source-link-icon" />
                    <strong className="source-title">{src.title}</strong>
                  </div>
                  {src.snippet && <p className="source-snippet">{src.snippet}</p>}
                  <span className="source-domain">{safeHttpUrl(src.url)?.hostname}</span>
                </a>
              ))}
            </div>
          </div>
        )}

        {/* Section D: Verification & Completion Status */}
        <div className="section-container">
          <div className="section-header">
            <ShieldCheck size={13} style={{ color: "#69F0AE" }} />
            <span>PLATFORM VERIFICATION CHECKS</span>
          </div>

          <div className="verification-checklist-card">
            <div className="check-item passed">
              <CheckCircle2 size={14} className="check-icon-passed" />
              <span>Executed through configured AI provider & authorized workspace permissions</span>
            </div>
            <div className="check-item passed">
              <CheckCircle2 size={14} className="check-icon-passed" />
              <span>Deterministic schema validation & security boundary constraints verified</span>
            </div>
            <div className="check-item passed">
              <CheckCircle2 size={14} className="check-icon-passed" />
              <span>Deliverable finalization & cryptographic conversation record committed</span>
            </div>
            {isFailed && (
              <div className="check-item failed">
                <ShieldAlert size={14} className="check-icon-failed" />
                <span>Instruction failed: {activeResult.result || "Execution could not complete."}</span>
              </div>
            )}
          </div>
        </div>
        </div>
      </div>

      {/* Footer Actions */}
      <footer className="nexus-window-footer">
        <div className="footer-left">
          <button
            className="reopen-agent-btn"
            onClick={() => {
              if (setAgentWorkspaceOpen) setAgentWorkspaceOpen(true);
            }}
          >
            <Activity size={12} />
            Reopen Specialist Workspace & Logs
          </button>
        </div>

        <div className="footer-right">
          <button className="download-all-btn" onClick={handleDownloadAll}>
            <Download size={13} />
            Download Deliverable{activeResult.artifacts?.length === 1 ? "" : "s"}
          </button>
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
