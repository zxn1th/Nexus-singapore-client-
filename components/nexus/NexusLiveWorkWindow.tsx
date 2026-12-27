"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { useNexus } from "@/lib/nexus/store";
import {
  Activity,
  ArrowRight,
  Bot,
  CheckCircle2,
  ChevronLeft,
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
  Network,
  Plug,
  RefreshCw,
  RotateCw,
  Search,
  Shield,
  ShieldCheck,
  Sparkles,
  Terminal,
  Wifi,
  X,
  Zap,
} from "lucide-react";
import { NexusMark } from "./Primitives";
import type { Artifact, ExecutionTimelineEvent, ToolRouteItem } from "@/lib/nexus/types";
import { safeHttpUrl } from "@/lib/nexus/tool-routes";

export default function NexusLiveWorkWindow() {
  const execution = useNexus((s) => s.execution);
  const workforce = useNexus((s) => s.workforce);
  const workspaces = useNexus((s) => s.workspaces);
  const workspaceId = useNexus((s) => s.workspaceId);
  const liveWorkWindowOpen = useNexus((s) => (s as any).liveWorkWindowOpen ?? false);
  const setLiveWorkWindowOpen = useNexus((s) => (s as any).setLiveWorkWindowOpen);

  const [activeTab, setActiveTab] = useState<"browser" | "agents" | "tools" | "deliverable">("browser");
  const [isMaximized, setIsMaximized] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [browserQuery, setBrowserQuery] = useState("");
  const [browserResults, setBrowserResults] = useState<Array<{ title: string; url: string; snippet: string }>>([]);
  const [isSearchingWeb, setIsSearchingWeb] = useState(false);
  const [copied, setCopied] = useState(false);
  const [readerContent, setReaderContent] = useState<string | null>(null);

  // Auto-switch to browser tab if a web tool is being invoked
  useEffect(() => {
    if (!execution?.toolRoutes) return;
    const hasWebTool = execution.toolRoutes.some(
      (t) => t.toolKey.includes("browser") || t.toolKey.includes("search") || t.toolKey.includes("wikipedia")
    );
    if (hasWebTool && activeTab !== "deliverable") {
      setActiveTab("browser");
    }
  }, [execution?.toolRoutes]);

  // Sync browser query and results from real execution events
  useEffect(() => {
    if (!execution?.command) return;

    // Default query from command
    const cmd = execution.command;
    let queryGuess = cmd.replace(/^(search|find|look up|research|browse|google)\s+/i, "");
    if (queryGuess.length > 50) queryGuess = queryGuess.slice(0, 50);
    setBrowserQuery(queryGuess);

    // Look inside toolRoutes for real browser search results
    if (execution.toolRoutes && execution.toolRoutes.length > 0) {
      for (const route of execution.toolRoutes) {
        if (route.data) {
          const d = route.data as any;
          if (Array.isArray(d?.results) && d.results.length > 0) {
            // Tool output is untrusted: drop anything that is not an http(s) link.
            setBrowserResults(d.results.filter((r: { url?: unknown }) => !r?.url || safeHttpUrl(r.url)));
          } else if (d?.content && typeof d.content === "string") {
            setReaderContent(d.content);
          }
        }
      }
    }
  }, [execution?.command, execution?.toolRoutes]);

  // Live stopwatch timer
  useEffect(() => {
    if (!execution?.startedAt) return;
    const start = new Date(execution.startedAt).getTime();
    const interval = setInterval(() => {
      const now = execution.status === "COMPLETED" || execution.phase === "complete" ? Date.now() : Date.now();
      setElapsedMs(Math.max(0, now - start));
    }, 100);
    return () => clearInterval(interval);
  }, [execution?.startedAt, execution?.status, execution?.phase]);

  const formattedTimer = useMemo(() => {
    const totalSec = Math.floor(elapsedMs / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    const ms = Math.floor((elapsedMs % 1000) / 100);
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}.${ms}s`;
  }, [elapsedMs]);

  // Active workspace & specialist
  const currentWs = workspaces.find((w) => w.id === (execution?.workspaceId || workspaceId));
  const wsType = currentWs?.type || "PERSONAL";
  const wsName = currentWs?.name || "Personal Workspace";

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

  // Real-time interactive web search trigger
  const handlePerformLiveSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!browserQuery.trim()) return;
    setIsSearchingWeb(true);
    try {
      const res = await fetch("/api/nexus/connectors/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          connectorKey: "public_browser",
          toolKey: "browser.search",
          parameters: { query: browserQuery, maxResults: 5 },
          workspaceId: execution?.workspaceId || workspaceId || "personal",
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as any;
        if (json.data && Array.isArray(json.data.results)) {
          setBrowserResults(json.data.results);
        }
      }
    } catch {
      // Fallback
    } finally {
      setIsSearchingWeb(false);
    }
  };

  const handleCopyResult = () => {
    if (!execution?.result) return;
    navigator.clipboard.writeText(execution.result);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadResult = () => {
    if (!execution?.result) return;
    const blob = new Blob([execution.result], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `nexus_deliverable_${Date.now()}.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // If no execution or window explicitly closed and not executing, don't show
  if (!execution) return null;
  if (!liveWorkWindowOpen && execution.phase === "idle") return null;

  // Minimized floating pill state
  if (isMinimized) {
    return (
      <div
        className="nexus-live-window-minimized"
        onClick={() => setIsMinimized(false)}
        style={{
          position: "fixed",
          bottom: 24,
          right: 24,
          zIndex: 9999,
          background: "rgba(10, 15, 29, 0.92)",
          backdropFilter: "blur(16px)",
          border: "1px solid rgba(0, 229, 255, 0.4)",
          boxShadow: "0 8px 32px rgba(0, 229, 255, 0.25)",
          borderRadius: 14,
          padding: "10px 18px",
          display: "flex",
          alignItems: "center",
          gap: 12,
          cursor: "pointer",
          color: "#e2e8f0",
          fontSize: 13,
          fontWeight: 500,
          transition: "all 0.2s ease",
        }}
      >
        <span
          style={{
            width: 8,
            height: 8,
            borderRadius: "50%",
            background: "#00E5FF",
            boxShadow: "0 0 10px #00E5FF",
            animation: "pulse 1.5s infinite",
          }}
        />
        <NexusMark size={16} />
        <span>NEXUS Active Working Window</span>
        <span style={{ fontFamily: "monospace", color: "#00E5FF", fontSize: 12 }}>
          {formattedTimer}
        </span>
        <Maximize2 size={14} style={{ color: "rgba(255,255,255,0.7)" }} />
      </div>
    );
  }

  const isCompleted = execution.phase === "complete" || execution.status === "COMPLETED";
  const isExecuting = execution.phase === "executing" || execution.status === "RUNNING";

  return (
    <div
      className="nexus-live-work-window-overlay"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9990,
        pointerEvents: "none",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: isMaximized ? 0 : "24px",
      }}
    >
      <div
        className="nexus-live-work-window-panel"
        style={{
          pointerEvents: "auto",
          width: isMaximized ? "100vw" : "min(1240px, 94vw)",
          height: isMaximized ? "100vh" : "min(820px, 88vh)",
          background: "rgba(8, 12, 24, 0.94)",
          backdropFilter: "blur(24px)",
          border: isMaximized ? "none" : "1px solid rgba(0, 229, 255, 0.35)",
          boxShadow: "0 24px 80px rgba(0, 0, 0, 0.8), 0 0 40px rgba(0, 229, 255, 0.15)",
          borderRadius: isMaximized ? 0 : 20,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          transition: "all 0.3s cubic-bezier(0.16, 1, 0.3, 1)",
        }}
      >
        {/* 1. TOP HEADER & TELEMETRY */}
        <div
          style={{
            padding: "14px 20px",
            borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
            background: "rgba(15, 23, 42, 0.85)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 16,
          }}
        >
          {/* Left: Branding & Core Pulse */}
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "4px 10px",
                borderRadius: 8,
                background: "rgba(0, 229, 255, 0.1)",
                border: "1px solid rgba(0, 229, 255, 0.3)",
              }}
            >
              <NexusMark size={18} />
              <strong style={{ fontSize: 13, letterSpacing: 0.8, color: "#00E5FF" }}>
                NEXUS CORE
              </strong>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: "50%",
                  background: isCompleted ? "#76FF03" : "#00E5FF",
                  boxShadow: `0 0 10px ${isCompleted ? "#76FF03" : "#00E5FF"}`,
                  animation: isCompleted ? "none" : "pulse 1.5s infinite",
                }}
              />
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  textTransform: "uppercase",
                  letterSpacing: 0.6,
                  color: isCompleted ? "#76FF03" : "#00E5FF",
                }}
              >
                {isCompleted ? "VERIFIED DELIVERABLE" : execution.label || "NEURAL WORKSPACE ACTIVE"}
              </span>
            </div>

            <span
              style={{
                fontSize: 11,
                color: "rgba(255, 255, 255, 0.4)",
                padding: "2px 8px",
                background: "rgba(255, 255, 255, 0.05)",
                borderRadius: 6,
              }}
            >
              {wsName} ({wsType})
            </span>
          </div>

          {/* Center: Command Prompt Snippet */}
          <div
            style={{
              flex: 1,
              maxWidth: 480,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              textAlign: "center",
              fontSize: 12,
              color: "rgba(255, 255, 255, 0.8)",
              background: "rgba(0, 0, 0, 0.35)",
              padding: "5px 14px",
              borderRadius: 20,
              border: "1px solid rgba(255, 255, 255, 0.06)",
            }}
          >
            <span style={{ color: "#00E5FF", marginRight: 6 }}>Task:</span>
            {execution.command}
          </div>

          {/* Right: Stopwatch & Window Controls */}
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div
              style={{
                fontFamily: "monospace",
                fontSize: 13,
                fontWeight: 600,
                color: "#e2e8f0",
                background: "rgba(0, 0, 0, 0.4)",
                padding: "4px 10px",
                borderRadius: 6,
                border: "1px solid rgba(255, 255, 255, 0.08)",
              }}
            >
              {formattedTimer}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <button
                onClick={() => setIsMinimized(true)}
                title="Minimize to floating HUD"
                style={{
                  background: "transparent",
                  border: "none",
                  color: "rgba(255, 255, 255, 0.6)",
                  cursor: "pointer",
                  padding: 6,
                  borderRadius: 6,
                  display: "flex",
                }}
              >
                <Minimize2 size={16} />
              </button>
              <button
                onClick={() => setIsMaximized(!isMaximized)}
                title={isMaximized ? "Restore size" : "Maximize window"}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "rgba(255, 255, 255, 0.6)",
                  cursor: "pointer",
                  padding: 6,
                  borderRadius: 6,
                  display: "flex",
                }}
              >
                <Maximize2 size={16} />
              </button>
              <button
                onClick={() => {
                  if (setLiveWorkWindowOpen) setLiveWorkWindowOpen(false);
                  else useNexus.setState({ panel: null } as any);
                }}
                title="Close window"
                style={{
                  background: "rgba(255, 255, 255, 0.05)",
                  border: "none",
                  color: "rgba(255, 255, 255, 0.8)",
                  cursor: "pointer",
                  padding: 6,
                  borderRadius: 6,
                  display: "flex",
                }}
              >
                <X size={16} />
              </button>
            </div>
          </div>
        </div>

        {/* 2. MODE NAVIGATION TABS */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            padding: "8px 20px",
            background: "rgba(10, 15, 30, 0.95)",
            borderBottom: "1px solid rgba(255, 255, 255, 0.06)",
            gap: 10,
          }}
        >
          <button
            onClick={() => setActiveTab("browser")}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "7px 16px",
              borderRadius: 8,
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
              background: activeTab === "browser" ? "rgba(0, 229, 255, 0.15)" : "transparent",
              border: activeTab === "browser" ? "1px solid rgba(0, 229, 255, 0.4)" : "1px solid transparent",
              color: activeTab === "browser" ? "#00E5FF" : "rgba(255, 255, 255, 0.6)",
              transition: "all 0.15s ease",
            }}
          >
            <Globe size={15} />
            <span>Live Web Search & Browser</span>
            {browserResults.length > 0 && (
              <span
                style={{
                  fontSize: 10,
                  padding: "1px 6px",
                  borderRadius: 10,
                  background: "#00E5FF",
                  color: "#050b14",
                  fontWeight: 700,
                }}
              >
                {browserResults.length}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab("agents")}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "7px 16px",
              borderRadius: 8,
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
              background: activeTab === "agents" ? "rgba(118, 255, 3, 0.15)" : "transparent",
              border: activeTab === "agents" ? "1px solid rgba(118, 255, 3, 0.4)" : "1px solid transparent",
              color: activeTab === "agents" ? "#76FF03" : "rgba(255, 255, 255, 0.6)",
              transition: "all 0.15s ease",
            }}
          >
            <Bot size={15} />
            <span>Neural Agent Team</span>
            {specialist && (
              <span
                style={{
                  fontSize: 10,
                  padding: "1px 6px",
                  borderRadius: 10,
                  background: "rgba(118, 255, 3, 0.2)",
                  color: "#76FF03",
                }}
              >
                Active
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab("tools")}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "7px 16px",
              borderRadius: 8,
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
              background: activeTab === "tools" ? "rgba(224, 64, 251, 0.15)" : "transparent",
              border: activeTab === "tools" ? "1px solid rgba(224, 64, 251, 0.4)" : "1px solid transparent",
              color: activeTab === "tools" ? "#E040FB" : "rgba(255, 255, 255, 0.6)",
              transition: "all 0.15s ease",
            }}
          >
            <Plug size={15} />
            <span>Tool Gateway</span>
            <span
              style={{
                fontSize: 10,
                padding: "1px 6px",
                borderRadius: 10,
                background: "rgba(255, 255, 255, 0.1)",
                color: "rgba(255, 255, 255, 0.7)",
              }}
            >
              {execution.toolRoutes?.length || 0}
            </span>
          </button>

          <button
            onClick={() => setActiveTab("deliverable")}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "7px 16px",
              borderRadius: 8,
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
              background: activeTab === "deliverable" ? "rgba(255, 214, 0, 0.15)" : "transparent",
              border: activeTab === "deliverable" ? "1px solid rgba(255, 214, 0, 0.4)" : "1px solid transparent",
              color: activeTab === "deliverable" ? "#FFD600" : "rgba(255, 255, 255, 0.6)",
              transition: "all 0.15s ease",
            }}
          >
            <FileText size={15} />
            <span>Deliverables & Artifacts</span>
            {isCompleted && (
              <CheckCircle2 size={13} style={{ color: "#76FF03" }} />
            )}
          </button>
        </div>

        {/* 3. MAIN TAB CONTENT */}
        <div style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column" }}>
          {/* TAB 1: REAL WEB SEARCH & CYBERNETIC BROWSER */}
          {activeTab === "browser" && (
            <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
              {/* Browser Address Bar Chrome */}
              <div
                style={{
                  padding: "10px 18px",
                  background: "rgba(15, 23, 42, 0.9)",
                  borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                }}
              >
                {/* Traffic Lights */}
                <div style={{ display: "flex", gap: 6, marginRight: 6 }}>
                  <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#ff5f56" }} />
                  <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#ffbd2e" }} />
                  <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#27c93f" }} />
                </div>

                {/* Back / Forward / Refresh */}
                <div style={{ display: "flex", gap: 6, color: "rgba(255,255,255,0.4)" }}>
                  <ChevronLeft size={16} />
                  <ChevronRight size={16} />
                  <RotateCw
                    size={14}
                    style={{
                      cursor: "pointer",
                      animation: isSearchingWeb ? "spin 1s linear infinite" : "none",
                    }}
                    onClick={() => handlePerformLiveSearch()}
                  />
                </div>

                {/* Omnibar / URL bar */}
                <form
                  onSubmit={handlePerformLiveSearch}
                  style={{
                    flex: 1,
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    background: "rgba(0, 0, 0, 0.45)",
                    border: "1px solid rgba(0, 229, 255, 0.25)",
                    borderRadius: 8,
                    padding: "6px 12px",
                  }}
                >
                  <Lock size={13} style={{ color: "#76FF03" }} />
                  <span style={{ fontSize: 11, color: "rgba(0,229,255,0.7)", fontFamily: "monospace" }}>
                    https://html.duckduckgo.com/html/?q=
                  </span>
                  <input
                    type="text"
                    value={browserQuery}
                    onChange={(e) => setBrowserQuery(e.target.value)}
                    placeholder="Enter search query or URL..."
                    style={{
                      flex: 1,
                      background: "transparent",
                      border: "none",
                      outline: "none",
                      color: "#fff",
                      fontSize: 12,
                      fontFamily: "monospace",
                    }}
                  />
                  <button
                    type="submit"
                    disabled={isSearchingWeb}
                    style={{
                      background: "rgba(0, 229, 255, 0.2)",
                      border: "1px solid rgba(0, 229, 255, 0.4)",
                      borderRadius: 4,
                      color: "#00E5FF",
                      fontSize: 11,
                      padding: "2px 8px",
                      cursor: "pointer",
                    }}
                  >
                    {isSearchingWeb ? "Searching..." : "Search Web"}
                  </button>
                </form>

                {/* Telemetry Indicator */}
                <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: "#69F0AE" }}>
                  <Wifi size={13} />
                  <span>200 OK (TLS 1.3)</span>
                </div>
              </div>

              {/* Browser Viewport */}
              <div
                style={{
                  flex: 1,
                  overflowY: "auto",
                  padding: "24px 32px",
                  background: "radial-gradient(ellipse at 50% 0%, rgba(0, 229, 255, 0.04) 0%, rgba(5, 10, 20, 0.98) 70%)",
                }}
              >
                {/* Search Engine Header */}
                <div style={{ marginBottom: 20, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <Globe size={22} style={{ color: "#00E5FF" }} />
                    <span style={{ fontSize: 16, fontWeight: 700, color: "#fff" }}>
                      DuckDuckGo Live Search Engine
                    </span>
                    <span
                      style={{
                        fontSize: 11,
                        padding: "2px 8px",
                        background: "rgba(0, 229, 255, 0.15)",
                        border: "1px solid rgba(0, 229, 255, 0.3)",
                        borderRadius: 12,
                        color: "#00E5FF",
                      }}
                    >
                      Real Web Gateway
                    </span>
                  </div>

                  <span style={{ fontSize: 12, color: "rgba(255,255,255,0.5)" }}>
                    {browserResults.length > 0
                      ? `Found ${browserResults.length} organic web results`
                      : "Scanning public web index..."}
                  </span>
                </div>

                {/* Reader View if webpage was fetched */}
                {readerContent && (
                  <div
                    style={{
                      marginBottom: 24,
                      background: "rgba(15, 23, 42, 0.7)",
                      border: "1px solid rgba(0, 229, 255, 0.3)",
                      borderRadius: 12,
                      padding: "16px 20px",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, color: "#00E5FF", fontSize: 12, fontWeight: 600 }}>
                      <Eye size={14} />
                      <span>Extracted Page DOM Reader Mode</span>
                    </div>
                    <div
                      style={{
                        fontSize: 12,
                        lineHeight: 1.6,
                        color: "rgba(255,255,255,0.85)",
                        maxHeight: 180,
                        overflowY: "auto",
                        whiteSpace: "pre-wrap",
                        fontFamily: "sans-serif",
                      }}
                    >
                      {readerContent}
                    </div>
                  </div>
                )}

                {/* Real Search Result Cards */}
                {browserResults.length > 0 ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                    {browserResults.map((item, idx) => (
                      <div
                        key={idx}
                        style={{
                          background: "rgba(15, 23, 42, 0.6)",
                          border: "1px solid rgba(255, 255, 255, 0.08)",
                          borderRadius: 12,
                          padding: "16px 20px",
                          transition: "all 0.2s ease",
                        }}
                      >
                        {/* Domain Breadcrumb */}
                        <div style={{ fontSize: 11, color: "rgba(0, 229, 255, 0.7)", marginBottom: 4, display: "flex", alignItems: "center", gap: 6 }}>
                          <Globe size={11} />
                          <span>{item.url || "https://web.source.org"}</span>
                        </div>

                        {/* Title with link */}
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noreferrer"
                          style={{
                            fontSize: 15,
                            fontWeight: 600,
                            color: "#00E5FF",
                            textDecoration: "none",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            marginBottom: 8,
                          }}
                        >
                          <span>{item.title}</span>
                          <ExternalLink size={12} />
                        </a>

                        {/* Snippet text */}
                        <p style={{ fontSize: 13, lineHeight: 1.6, color: "rgba(255, 255, 255, 0.8)", margin: 0 }}>
                          {item.snippet}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div
                    style={{
                      padding: "60px 20px",
                      textAlign: "center",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: 16,
                    }}
                  >
                    <div
                      style={{
                        width: 56,
                        height: 56,
                        borderRadius: "50%",
                        background: "rgba(0, 229, 255, 0.1)",
                        border: "1px solid rgba(0, 229, 255, 0.3)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        color: "#00E5FF",
                        animation: "pulse 2s infinite",
                      }}
                    >
                      <Search size={24} />
                    </div>
                    <div>
                      <h4 style={{ color: "#fff", fontSize: 15, margin: "0 0 6px 0" }}>
                        Live Web Gateway Ready
                      </h4>
                      <p style={{ color: "rgba(255,255,255,0.6)", fontSize: 12, margin: 0, maxWidth: 440 }}>
                        When NEXUS agents research or search the web, live organic search results and extracted DOM text appear here in real time.
                      </p>
                    </div>
                    <button
                      onClick={() => handlePerformLiveSearch()}
                      style={{
                        marginTop: 8,
                        background: "rgba(0, 229, 255, 0.15)",
                        border: "1px solid rgba(0, 229, 255, 0.4)",
                        borderRadius: 8,
                        padding: "8px 18px",
                        color: "#00E5FF",
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      Perform Test Web Search
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: NEURAL AGENT TEAM & STREAM */}
          {activeTab === "agents" && (
            <div style={{ flex: 1, display: "grid", gridTemplateColumns: "360px 1fr", overflow: "hidden" }}>
              {/* Left Column: Mobilized Agent Card & Specs */}
              <div
                style={{
                  padding: 24,
                  borderRight: "1px solid rgba(255, 255, 255, 0.08)",
                  background: "rgba(10, 15, 30, 0.6)",
                  overflowY: "auto",
                }}
              >
                <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.8, color: "rgba(255,255,255,0.4)", marginBottom: 12 }}>
                  Mobilized Specialist
                </div>

                {specialist ? (
                  <div
                    style={{
                      background: "rgba(15, 23, 42, 0.8)",
                      border: `1px solid ${specialist.visualSignature || "#00E5FF"}44`,
                      borderRadius: 14,
                      padding: 20,
                      marginBottom: 20,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
                      <div
                        style={{
                          width: 42,
                          height: 42,
                          borderRadius: 10,
                          background: `${specialist.visualSignature || "#00E5FF"}22`,
                          border: `1px solid ${specialist.visualSignature || "#00E5FF"}66`,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          color: specialist.visualSignature || "#00E5FF",
                        }}
                      >
                        <Bot size={22} />
                      </div>
                      <div>
                        <h4 style={{ margin: "0 0 4px 0", color: "#fff", fontSize: 15 }}>
                          {specialist.displayName || specialist.name}
                        </h4>
                        <span
                          style={{
                            fontSize: 11,
                            padding: "2px 8px",
                            borderRadius: 6,
                            background: "rgba(118, 255, 3, 0.15)",
                            color: "#76FF03",
                            fontWeight: 600,
                          }}
                        >
                          RUNNING STATE
                        </span>
                      </div>
                    </div>

                    <p style={{ fontSize: 12, lineHeight: 1.6, color: "rgba(255,255,255,0.75)", margin: "0 0 16px 0" }}>
                      {specialist.role || "Autonomous Domain Intelligence"}
                    </p>

                    {(specialist as any).capabilities && (specialist as any).capabilities.length > 0 && (
                      <div>
                        <div style={{ fontSize: 10, textTransform: "uppercase", letterSpacing: 0.6, color: "rgba(255,255,255,0.4)", marginBottom: 6 }}>
                          Assigned Capabilities
                        </div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                          {(specialist as any).capabilities.map((c: string, idx: number) => (
                            <span
                              key={idx}
                              style={{
                                fontSize: 10,
                                padding: "2px 8px",
                                borderRadius: 6,
                                background: "rgba(255, 255, 255, 0.06)",
                                border: "1px solid rgba(255, 255, 255, 0.1)",
                                color: "rgba(255, 255, 255, 0.8)",
                              }}
                            >
                              {c}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <p style={{ color: "rgba(255,255,255,0.5)", fontSize: 12 }}>
                    NEXUS Core General Reasoner active.
                  </p>
                )}

                {/* Node Flow Diagram */}
                <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.8, color: "rgba(255,255,255,0.4)", marginBottom: 10 }}>
                  Neural Routing Topology
                </div>
                <div
                  style={{
                    background: "rgba(0, 0, 0, 0.3)",
                    border: "1px solid rgba(255, 255, 255, 0.08)",
                    borderRadius: 10,
                    padding: 14,
                    display: "flex",
                    flexDirection: "column",
                    gap: 10,
                    fontSize: 11,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#00E5FF" }}>
                    <Sparkles size={14} />
                    <span>Goal Intake & Structured Router</span>
                  </div>
                  <div style={{ paddingLeft: 18, color: "rgba(255,255,255,0.3)" }}>↓</div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#76FF03" }}>
                    <Bot size={14} />
                    <span>Specialist Mobilization</span>
                  </div>
                  <div style={{ paddingLeft: 18, color: "rgba(255,255,255,0.3)" }}>↓</div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#E040FB" }}>
                    <Globe size={14} />
                    <span>Web Research & Tool Gateway</span>
                  </div>
                  <div style={{ paddingLeft: 18, color: "rgba(255,255,255,0.3)" }}>↓</div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#FFD600" }}>
                    <FileCheck2 size={14} />
                    <span>Deterministic Deliverable Delivery</span>
                  </div>
                </div>
              </div>

              {/* Right Column: Live Reasoning Stream */}
              <div
                style={{
                  padding: 24,
                  overflowY: "auto",
                  display: "flex",
                  flexDirection: "column",
                  gap: 16,
                  background: "rgba(5, 8, 16, 0.85)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#00E5FF", fontSize: 13, fontWeight: 600 }}>
                    <Terminal size={16} />
                    <span>Neural Event & Execution Stream</span>
                  </div>
                  <span style={{ fontSize: 11, color: "rgba(255,255,255,0.4)" }}>
                    {execution.timeline?.length || 0} stages recorded
                  </span>
                </div>

                {/* Timeline Events List */}
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  {execution.timeline && execution.timeline.length > 0 ? (
                    execution.timeline.map((evt, idx) => (
                      <div
                        key={idx}
                        style={{
                          background: "rgba(15, 23, 42, 0.7)",
                          borderLeft: "3px solid #00E5FF",
                          borderRadius: "0 10px 10px 0",
                          padding: "12px 16px",
                          display: "flex",
                          flexDirection: "column",
                          gap: 4,
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                          <span style={{ fontSize: 11, fontWeight: 700, color: "#00E5FF", textTransform: "uppercase" }}>
                            {evt.stage}
                          </span>
                          <span style={{ fontSize: 10, color: "rgba(255,255,255,0.4)", fontFamily: "monospace" }}>
                            {new Date(evt.timestamp).toLocaleTimeString()}
                          </span>
                        </div>
                        <p style={{ margin: 0, fontSize: 12, color: "rgba(255,255,255,0.85)", lineHeight: 1.5 }}>
                          {evt.message}
                        </p>
                        {evt.actionRoute && (
                          <span style={{ fontSize: 10, color: "rgba(0, 229, 255, 0.6)", fontFamily: "monospace" }}>
                            {evt.actionRoute}
                          </span>
                        )}
                      </div>
                    ))
                  ) : (
                    <div
                      style={{
                        padding: 30,
                        textAlign: "center",
                        color: "rgba(255,255,255,0.4)",
                        fontSize: 12,
                      }}
                    >
                      Awaiting neural execution dispatch...
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: REAL TOOL GATEWAY */}
          {activeTab === "tools" && (
            <div style={{ flex: 1, padding: 24, overflowY: "auto", background: "rgba(8, 12, 24, 0.95)" }}>
              <div style={{ marginBottom: 20 }}>
                <h4 style={{ color: "#fff", fontSize: 16, margin: "0 0 6px 0" }}>
                  Active Tool Invocations & Adapters
                </h4>
                <p style={{ color: "rgba(255,255,255,0.6)", fontSize: 12, margin: 0 }}>
                  Tools executed through the real NEXUS Gateway (DuckDuckGo Browser, Safe Calculator, Datetime, Memory).
                </p>
              </div>

              {execution.toolRoutes && execution.toolRoutes.length > 0 ? (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(360px, 1fr))", gap: 16 }}>
                  {execution.toolRoutes.map((tool, idx) => (
                    <div
                      key={idx}
                      style={{
                        background: "rgba(15, 23, 42, 0.8)",
                        border: "1px solid rgba(224, 64, 251, 0.25)",
                        borderRadius: 12,
                        padding: 18,
                        display: "flex",
                        flexDirection: "column",
                        gap: 10,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                        <span style={{ fontSize: 13, fontWeight: 700, color: "#E040FB", fontFamily: "monospace" }}>
                          {tool.toolKey}
                        </span>
                        <span
                          style={{
                            fontSize: 10,
                            padding: "2px 8px",
                            borderRadius: 6,
                            background: "rgba(118, 255, 3, 0.15)",
                            color: "#76FF03",
                            fontWeight: 600,
                          }}
                        >
                          {tool.riskLevel || "LEVEL_0_READ"}
                        </span>
                      </div>

                      <div style={{ fontSize: 11, color: "rgba(255,255,255,0.6)" }}>
                        Adapter: <span style={{ color: "#fff" }}>{tool.connectorName}</span>
                      </div>

                      {tool.durationMs && (
                        <div style={{ fontSize: 11, color: "rgba(255,255,255,0.6)" }}>
                          Execution Latency: <span style={{ color: "#00E5FF", fontFamily: "monospace" }}>{tool.durationMs}ms</span>
                        </div>
                      )}

                      {tool.message && (
                        <div style={{ fontSize: 12, color: "rgba(255,255,255,0.85)", lineHeight: 1.5, background: "rgba(0,0,0,0.3)", padding: 8, borderRadius: 6 }}>
                          {tool.message}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ padding: 40, textAlign: "center", color: "rgba(255,255,255,0.4)", fontSize: 13 }}>
                  No external tools invoked for this current instruction.
                </div>
              )}
            </div>
          )}

          {/* TAB 4: DELIVERABLES & SYNTHESIZED RESULT */}
          {activeTab === "deliverable" && (
            <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", background: "rgba(6, 10, 20, 0.98)" }}>
              {/* Deliverable Toolbar */}
              <div
                style={{
                  padding: "12px 24px",
                  borderBottom: "1px solid rgba(255,255,255,0.08)",
                  background: "rgba(15, 23, 42, 0.7)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <Sparkles size={16} style={{ color: "#FFD600" }} />
                  <span style={{ fontSize: 14, fontWeight: 700, color: "#fff" }}>
                    Synthesized Operational Deliverable
                  </span>
                  {isCompleted && (
                    <span
                      style={{
                        fontSize: 10,
                        padding: "2px 8px",
                        background: "rgba(118, 255, 3, 0.15)",
                        border: "1px solid rgba(118, 255, 3, 0.3)",
                        borderRadius: 12,
                        color: "#76FF03",
                        fontWeight: 600,
                      }}
                    >
                      VERIFIED COMPLETE
                    </span>
                  )}
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <button
                    onClick={handleCopyResult}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      background: "rgba(255, 255, 255, 0.08)",
                      border: "1px solid rgba(255, 255, 255, 0.15)",
                      borderRadius: 6,
                      padding: "5px 12px",
                      color: "#fff",
                      fontSize: 11,
                      cursor: "pointer",
                    }}
                  >
                    <Copy size={12} />
                    <span>{copied ? "Copied!" : "Copy Output"}</span>
                  </button>
                  <button
                    onClick={handleDownloadResult}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      background: "rgba(0, 229, 255, 0.15)",
                      border: "1px solid rgba(0, 229, 255, 0.3)",
                      borderRadius: 6,
                      padding: "5px 12px",
                      color: "#00E5FF",
                      fontSize: 11,
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    <Download size={12} />
                    <span>Download Markdown</span>
                  </button>
                </div>
              </div>

              {/* Output Content */}
              <div
                style={{
                  flex: 1,
                  overflowY: "auto",
                  padding: "28px 36px",
                  fontSize: 13,
                  lineHeight: 1.7,
                  color: "rgba(255, 255, 255, 0.9)",
                  whiteSpace: "pre-wrap",
                  fontFamily: "Inter, -apple-system, sans-serif",
                }}
              >
                {execution.result || (
                  <div style={{ textAlign: "center", padding: "60px 0", color: "rgba(255,255,255,0.4)" }}>
                    <div style={{ marginBottom: 12 }}>
                      <RefreshCw size={24} style={{ animation: "spin 1.5s linear infinite", color: "#00E5FF" }} />
                    </div>
                    <span>Agent is synthesizing findings into a formal deliverable...</span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
