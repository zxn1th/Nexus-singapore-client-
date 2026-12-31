"use client";

import { startPageRequest } from "@/components/nexus/start-page-request";

import { errorMessage } from "@/lib/error-message";
import React, { useState, useEffect, useCallback } from "react";
import {
  Globe,
  Play,
  Square,
  RefreshCw,
  ExternalLink,
  Search,
} from "lucide-react";
import type { DevServerState, BrowserInspectionResult } from "@/lib/nexus/execution-lab/types";

interface ExecutionPreviewTabProps {
  workspaceId: string;
  runId: string;
}

export default function ExecutionPreviewTab({ workspaceId, runId }: ExecutionPreviewTabProps) {
  const [serverState, setServerState] = useState<DevServerState | null>(null);
  const [loading, setLoading] = useState(true);
  const [startCommand, setStartCommand] = useState("");
  const [isStarting, setIsStarting] = useState(false);
  const [isStopping, setIsStopping] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [browserResult, setBrowserResult] = useState<BrowserInspectionResult | null>(null);
  const [isInspecting, setIsInspecting] = useState(false);
  const [iframeKey, setIframeKey] = useState(0);

  const fetchStatus = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch(`/api/workspaces/${workspaceId}/execution-lab/preview?runId=${runId}`, { signal });
      if (!res.ok) return;
      const data: { server?: DevServerState; devServer?: DevServerState } = await res.json();
      if (!signal?.aborted) setServerState(data.server || data.devServer || null);
    } catch (e) {
      if (!signal?.aborted) console.error("Preview status fetch error:", e);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [workspaceId, runId]);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const cancel = startPageRequest(signal => {
      void fetchStatus(signal);
      timer = setInterval(() => void fetchStatus(signal), 3000);
    });
    return () => {
      cancel();
      clearInterval(timer);
    };
  }, [fetchStatus]);

  const handleStartServer = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setIsStarting(true);
    setStatusMessage(null);

    try {
      const res = await fetch(`/api/workspaces/${workspaceId}/execution-lab/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          runId,
          action: "start",
          command: startCommand.trim() || undefined,
        }),
      });
      const data: { server?: DevServerState; devServer?: DevServerState; error?: string } = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to start server");
      const nextServer = data.server || data.devServer;
      if (!nextServer) throw new Error("The server did not return a preview status.");
      setServerState(nextServer);
      setStatusMessage({ text: "Server started and verified ready!" });
      setIframeKey((prev) => prev + 1);
    } catch (e) {
      setStatusMessage({ text: errorMessage(e), error: true });
    } finally {
      setIsStarting(false);
    }
  };

  const handleStopServer = async () => {
    setIsStopping(true);
    try {
      const res = await fetch(`/api/workspaces/${workspaceId}/execution-lab/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          runId,
          action: "stop",
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || "Failed to stop server");
      }
      setServerState(null);
      setStatusMessage({ text: "Dev server stopped." });
    } catch (e) {
      setStatusMessage({ text: errorMessage(e), error: true });
    } finally {
      setIsStopping(false);
    }
  };

  const handleBrowserInspect = async () => {
    setIsInspecting(true);
    try {
      const previewUrl = `/api/workspaces/${workspaceId}/execution-lab/preview/${runId}/`;
      const res = await fetch(`/api/workspaces/${workspaceId}/execution-lab/browser`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          runId,
          url: previewUrl,
          action: "inspect",
        }),
      });
      const data: { inspection?: BrowserInspectionResult; error?: string } = await res.json();
      if (!res.ok || !data.inspection) throw new Error(data.error || "Browser inspection failed");
      setBrowserResult(data.inspection);
      setStatusMessage({ text: "Browser automation inspection complete!" });
    } catch (e) {
      setStatusMessage({ text: errorMessage(e), error: true });
    } finally {
      setIsInspecting(false);
    }
  };

  const isServerReady = serverState?.status === "READY" || serverState?.status === "HEALTHY";
  const previewProxyUrl = `/api/workspaces/${workspaceId}/execution-lab/preview/${runId}/`;

  return (
    <div className="lab-preview-container">
      {/* Dev Server Toolbar */}
      <div className="lab-preview-toolbar">
        <div className="lab-preview-status-group">
          <div style={{ display: "flex", alignItems: "center", gap: 7, fontWeight: 600, color: "#ffffff" }}>
            <Globe size={14} style={{ color: "#00E5FF" }} />
            <span>Live Sandbox Preview</span>
          </div>

          {loading && !serverState && <span role="status">Checking preview…</span>}
          {isServerReady && (
            <span className="lab-preview-status-pill live">
              <span className="lab-preview-pulse-dot pulse" />
              <span>LIVE ON PORT {serverState.port}</span>
            </span>
          )}
          {serverState?.status === "STARTING" && (
            <span className="lab-preview-status-pill starting">
              <RefreshCw size={10} style={{ animation: "spin 1s linear infinite" }} />
              <span>STARTING SERVER...</span>
            </span>
          )}
          {!loading && !isServerReady && serverState?.status !== "STARTING" && (
            <span className="lab-preview-status-pill inactive">
              <span className="lab-preview-pulse-dot" />
              <span>SERVER INACTIVE</span>
            </span>
          )}
        </div>

        {/* Server Actions */}
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {isServerReady ? (
            <>
              <button
                onClick={handleBrowserInspect}
                disabled={isInspecting}
                className="lab-terminal-btn"
                title="Inspect page DOM and links with browser runner"
              >
                {isInspecting ? (
                  <RefreshCw size={11} style={{ animation: "spin 1s linear infinite" }} />
                ) : (
                  <Search size={11} style={{ color: "#a594fd" }} />
                )}
                <span>Inspect Browser</span>
              </button>

              <button
                onClick={() => setIframeKey((k) => k + 1)}
                className="lab-terminal-btn"
                title="Refresh preview iframe"
              >
                <RefreshCw size={11} />
                <span>Reload</span>
              </button>

              <a
                href={previewProxyUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="lab-terminal-btn"
                title="Open live preview in full browser tab"
              >
                <ExternalLink size={11} />
                <span>Open in Tab</span>
              </a>

              <button
                onClick={handleStopServer}
                disabled={isStopping}
                className="lab-terminal-btn danger"
                title="Terminate development server process"
              >
                <Square size={10} style={{ fill: "currentColor" }} />
                <span>Stop Server</span>
              </button>
            </>
          ) : (
            <button
              onClick={() => handleStartServer()}
              disabled={isStarting}
              className="lab-terminal-run-submit"
              title="Start sandbox static development server"
            >
              {isStarting ? (
                <RefreshCw size={11} style={{ animation: "spin 1s linear infinite" }} />
              ) : (
                <Play size={11} />
              )}
              <span>Start Dev Server</span>
            </button>
          )}
        </div>
      </div>

      {/* Optional Command Bar */}
      <form onSubmit={handleStartServer} className="lab-preview-controls-row">
        <span style={{ fontSize: "11px", color: "#64748b", whiteSpace: "nowrap" }}>
          Server Command:
        </span>
        <input
          type="text"
          value={startCommand}
          onChange={(e) => setStartCommand(e.target.value)}
          placeholder="static-http-server (default) or node server.js"
          disabled={isServerReady || isStarting}
          className="lab-preview-cmd-input"
        />
        {!isServerReady && (
          <button
            type="submit"
            disabled={isStarting}
            className="lab-terminal-btn"
            style={{ color: "#00E5FF", borderColor: "rgba(0, 229, 255, 0.3)" }}
          >
            <span>Boot</span>
          </button>
        )}
      </form>

      {/* Status Feedback Toast */}
      {statusMessage && (
        <div
          style={{
            padding: "6px 14px",
            fontSize: "11px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            background: statusMessage.error ? "rgba(239, 68, 68, 0.12)" : "rgba(105, 240, 174, 0.12)",
            color: statusMessage.error ? "#fca5a5" : "#69F0AE",
            borderBottom: "1px solid rgba(255, 255, 255, 0.06)",
          }}
        >
          <span>{statusMessage.text}</span>
          <button
            onClick={() => setStatusMessage(null)}
            style={{ background: "none", border: "none", color: "inherit", cursor: "pointer" }}
          >
            ✕
          </button>
        </div>
      )}

      {/* Browser Inspection Drawer */}
      {browserResult && (
        <div
          style={{
            padding: "10px 14px",
            background: "#0a0c16",
            borderBottom: "1px solid rgba(0, 229, 255, 0.2)",
            fontSize: "11px",
            color: "#e2e8f0",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "6px" }}>
            <strong style={{ color: "#00E5FF" }}>
              🔍 Browser Inspection Result: &quot;{browserResult.title}&quot; (HTTP {browserResult.status})
            </strong>
            <button
              onClick={() => setBrowserResult(null)}
              style={{ background: "none", border: "none", color: "#64748b", cursor: "pointer" }}
            >
              ✕
            </button>
          </div>
          <div style={{ display: "flex", gap: "16px", color: "#94a3b8" }}>
            <span>Discovered Links: {browserResult.links.length}</span>
            <span>Text Length: {browserResult.visibleText.length} chars</span>
          </div>
        </div>
      )}

      {/* Main Viewport */}
      <div className="lab-preview-viewport">
        {isServerReady ? (
          <iframe
            key={iframeKey}
            src={previewProxyUrl}
            title="NEXUS Live Sandbox Preview"
            className="lab-preview-iframe"
            sandbox="allow-scripts allow-forms allow-same-origin allow-popups"
          />
        ) : (
          <div className="lab-preview-empty-card">
            <div
              style={{
                width: "48px",
                height: "48px",
                borderRadius: "12px",
                background: "rgba(0, 229, 255, 0.1)",
                color: "#00E5FF",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                marginBottom: "16px",
              }}
            >
              <Globe size={24} />
            </div>
            <h3 style={{ fontSize: "17px", color: "#ffffff", fontWeight: 500, margin: "0 0 8px" }}>
              Live Sandbox Preview Offline
            </h3>
            <p style={{ fontSize: "13px", color: "#94a3b8", maxWidth: "420px", lineHeight: 1.6, margin: "0 0 20px" }}>
              The sandbox development server is currently stopped. Click below to boot a local web server (Node/Vite/Static) and view your project in real-time.
            </p>
            <button
              onClick={() => handleStartServer()}
              disabled={isStarting}
              className="lab-terminal-run-submit"
              style={{ padding: "8px 20px", fontSize: "13px" }}
            >
              {isStarting ? (
                <RefreshCw size={13} style={{ animation: "spin 1s linear infinite" }} />
              ) : (
                <Play size={13} />
              )}
              <span>Start Dev Server Now</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
