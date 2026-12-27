"use client";

import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Bot,
  Check,
  CheckCircle2,
  CircleCheck,
  Clipboard,
  Clock,
  Code2,
  Cpu,
  Database,
  Download,
  ExternalLink,
  FileText,
  FolderGit2,
  Globe,
  Key,
  Layers3,
  LockKeyhole,
  Mail,
  MessageSquare,
  Pause,
  Pencil,
  Play,
  Plug,
  RefreshCw,
  Send,
  Share2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Trash2,
  X,
  Zap,
  Copy,
  Eye,
  EyeOff,
  Settings,
} from "lucide-react";
import { NexusButton, NexusInput, useNexusToast } from "@/components/nexus/ui";
import { useNexus } from "@/lib/nexus/store";
import { localDate, localTime } from "@/lib/nexus/format";
import type { Artifact, Execution } from "@/lib/nexus/types";
import { Control, Layer, NexusMark } from "./Primitives";
import Link from "next/link";
import { useAuth } from "@/components/auth/AuthProvider";
import { userName } from "@/lib/auth/types";
import SpatialApproval from "./SpatialApproval";
import NexusBotExecutionPanel from "./NexusBotExecutionPanel";
import { dedupeConnectionsByAccount } from "@/lib/nexus/connectors/connection-dedupe";

function AgentView() {
  const router = useRouter();
  const selectedId = useNexus(s => s.selectedId);
  const workspaceId = useNexus(s => s.workspaceId);
  const realWorkforce = useNexus(s => s.workforce);
  const loadWorkforce = useNexus(s => s.loadWorkforce);
  const runCommand = useNexus(s => s.runCommand);
  const events = useNexus(s => s.events);

  const [tab, setTab] = useState("Overview");
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState("");
  const [directPrompt, setDirectPrompt] = useState("");
  const [workspaceConnectors, setWorkspaceConnectors] = useState<any[]>([]);
  const [loadingConnectors, setLoadingConnectors] = useState(false);

  const agent = realWorkforce.find(a => a.id === selectedId || a.agentKey === selectedId);

  // Only the connections this agent's role can call (same rules as the runtime)
  useEffect(() => {
    if (!workspaceId || !agent?.id) return;
    let cancelled = false;
    setLoadingConnectors(true);
    setWorkspaceConnectors([]);
    fetch(`/api/workspaces/${workspaceId}/deployments/${agent.id}/connector-access`)
      .then(res => (res.ok ? res.json() : { connections: [] }))
      .then((data: any) => {
        if (!cancelled) setWorkspaceConnectors(data?.connections || []);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingConnectors(false);
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, agent?.id]);

  if (!agent) return null;

  const isPaused = agent.status === "PAUSED";
  const accentColor = agent.visualSignature || "#76b7ce";

  const handleTogglePause = async () => {
    if (!workspaceId) return;
    setActionLoading(true);
    setActionError("");
    try {
      const endpoint = isPaused
        ? `/api/workspaces/${workspaceId}/deployments/${agent.id}/resume`
        : `/api/workspaces/${workspaceId}/deployments/${agent.id}/pause`;
      const res = await fetch(endpoint, { method: "POST" });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || "Action failed");
      }
      await loadWorkforce(workspaceId);
    } catch (e: any) {
      setActionError(e.message || "Failed to update deployment");
    } finally {
      setActionLoading(false);
    }
  };

  const handleRetire = async () => {
    if (!workspaceId) return;
    setActionLoading(true);
    setActionError("");
    try {
      const res = await fetch(`/api/workspaces/${workspaceId}/deployments/${agent.id}/retire`, {
        method: "POST",
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || "Failed to retire agent");
      }
      await loadWorkforce(workspaceId);
      useNexus.setState({ selectedId: null, panel: null });
    } catch (e: any) {
      setActionError(e.message || "Failed to retire agent");
    } finally {
      setActionLoading(false);
    }
  };

  const handleDirectDispatch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!directPrompt.trim()) return;
    const instruction = `Direct instruction to ${agent.displayName || agent.name}: ${directPrompt.trim()}`;
    setDirectPrompt("");
    void runCommand(instruction);
  };

  // Filter events related to this agent
  const agentEvents = events.filter(
    ev =>
      ev.actor.toLowerCase().includes(agent.name.toLowerCase()) ||
      ev.action.toLowerCase().includes(agent.name.toLowerCase())
  );

  return (
    <>
      <div className="agent-identity">
        <div
          className={`agent-emblem ${isPaused ? "amber" : ""}`}
          style={{
            color: accentColor,
            borderColor: `${accentColor}33`,
            background: `${accentColor}12`,
          }}
        >
          <NexusMark size={34} />
        </div>
        <div>
          <p>{agent.displayName || agent.name}</p>
          <span className="agent-state">
            <span
              style={{
                display: "inline-block",
                width: "6px",
                height: "6px",
                borderRadius: "50%",
                background: isPaused ? "#dfb271" : "#4ecdc4",
                marginRight: "6px",
                boxShadow: isPaused ? "0 0 6px #dfb271" : "0 0 6px #4ecdc4",
              }}
            />
            {isPaused ? "Paused · Dormant" : "Deployed · Active Standby"}
          </span>
        </div>
      </div>

      <div className="nexus-tabs" role="tablist" aria-label="Agent information">
        {["Overview", "Permissions", "Sources", "Activity"].map(t => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>

      {tab === "Overview" && (
        <div className="agent-tab">
          <p className="body-copy">
            Specialist autonomous agent operating within this workspace boundary. Role: <strong>{agent.role}</strong>
          </p>

          <p className="eyebrow section-label">CAPABILITIES</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "18px" }}>
            {agent.capabilities && agent.capabilities.length > 0 ? (
              agent.capabilities.map(cap => (
                <span
                  key={cap}
                  className="card-kind-tag"
                  style={{
                    textTransform: "none",
                    fontSize: "11px",
                    background: "rgba(149, 133, 240, 0.08)",
                    borderColor: "rgba(149, 133, 240, 0.2)",
                    color: "#d0c3ea",
                  }}
                >
                  {cap}
                </span>
              ))
            ) : (
              <span className="card-kind-tag">General Reasoning</span>
            )}
          </div>

          <p className="eyebrow section-label">DIRECT INSTRUCTION</p>
          <form onSubmit={handleDirectDispatch} style={{ marginBottom: "18px" }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                background: "rgba(14, 16, 24, 0.8)",
                border: "1px solid rgba(149, 133, 240, 0.2)",
                borderRadius: "8px",
                padding: "6px 10px",
              }}
            >
              <Terminal size={14} style={{ color: "rgba(149, 133, 240, 0.6)" }} />
              <input
                type="text"
                value={directPrompt}
                onChange={e => setDirectPrompt(e.target.value)}
                placeholder={`Ask ${agent.name} to perform a task...`}
                style={{
                  flex: 1,
                  fontSize: "12px",
                  color: "#e8e7ef",
                  outline: "none",
                  border: "none",
                  background: "transparent",
                }}
              />
              <button
                type="submit"
                disabled={!directPrompt.trim()}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: "26px",
                  height: "26px",
                  borderRadius: "6px",
                  background: directPrompt.trim() ? "rgba(149, 133, 240, 0.25)" : "transparent",
                  color: directPrompt.trim() ? "#e8e7ef" : "#565664",
                  cursor: directPrompt.trim() ? "pointer" : "default",
                  border: "none",
                }}
              >
                <Send size={12} />
              </button>
            </div>
          </form>
        </div>
      )}

      {tab === "Permissions" && (
        <div className="agent-tab">
          <div className="permission-note">
            <LockKeyhole size={17} />
            <div>
              <strong>Workspace Cryptographic Boundary</strong>
              <p>Cryptographically isolated. This agent cannot inspect records from any other workspace.</p>
            </div>
          </div>
          <div className="permission-note">
            <ShieldCheck size={17} />
            <div>
              <strong>Execution Entitlement Scope</strong>
              <p>Operational access requires verified workspace role. Destructive operations trigger owner authorization.</p>
            </div>
          </div>
          <div className="permission-note">
            <Cpu size={17} />
            <div>
              <strong>Multi-Model Inference Mesh</strong>
              <p>Queries routed through the configured workspace LLM provider with AES-256 encrypted credentials.</p>
            </div>
          </div>
        </div>
      )}

      {tab === "Sources" && (
        <div className="agent-tab">
          <p className="body-copy">
            External connectors providing domain tools and data feeds to this agent.
          </p>

          {loadingConnectors ? (
            <div style={{ padding: "20px", textAlign: "center", color: "var(--muted)", fontSize: "12px" }}>
              <RefreshCw size={16} className="spin" style={{ margin: "0 auto 8px" }} />
              <span>Scanning connector permissions...</span>
            </div>
          ) : workspaceConnectors.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", margin: "12px 0 16px" }}>
              {workspaceConnectors.map(c => (
                <div
                  key={c.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "10px 12px",
                    background: "rgba(14, 16, 24, 0.6)",
                    border: "1px solid rgba(255, 255, 255, 0.06)",
                    borderRadius: "8px",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <Plug size={14} style={{ color: "#4ecdc4" }} />
                    <div>
                      <div style={{ fontSize: "12px", fontWeight: 500, color: "#e8e7ef" }}>
                        {c.displayName || c.connectorName}
                      </div>
                      <div style={{ fontSize: "10px", color: "#858591" }}>
                        {Array.isArray(c.toolKeys) ? `${c.toolKeys.length} tools available to this agent` : "Connected"}
                      </div>
                    </div>
                  </div>
                  <span
                    style={{
                      fontSize: "10px",
                      padding: "2px 8px",
                      borderRadius: "999px",
                      background: "rgba(78, 205, 196, 0.15)",
                      color: "#4ecdc4",
                      border: "1px solid rgba(78, 205, 196, 0.3)",
                    }}
                  >
                    AUTHORIZED
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty-state" style={{ padding: "16px", textAlign: "center" }}>
              <Plug size={18} />
              <p style={{ marginTop: "6px", fontSize: "12px", color: "var(--text-muted)" }}>
                No external connectors configured for this agent yet.
              </p>
            </div>
          )}

          {workspaceId && (
            <Control
              variant="secondary"
              className="full-width"
              onClick={() => router.push(`/app/w/${workspaceId}/connections`)}
              style={{ marginTop: "8px", fontSize: "11px" }}
            >
              <Plug size={13} /> Open Connector OS
            </Control>
          )}
        </div>
      )}

      {tab === "Activity" && (
        <div className="agent-tab">
          {agentEvents.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", margin: "12px 0" }}>
              {agentEvents.map(ev => (
                <div
                  key={ev.id}
                  style={{
                    padding: "10px 12px",
                    background: "rgba(14, 16, 24, 0.6)",
                    border: "1px solid rgba(255, 255, 255, 0.06)",
                    borderRadius: "8px",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "10px", color: "#858591" }}>
                    <span>{ev.kind.toUpperCase()}</span>
                    <span>{new Date(ev.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                  </div>
                  <div style={{ fontSize: "12px", color: "#e8e7ef", marginTop: "4px" }}>{ev.action}</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty-state" style={{ padding: "24px 16px", textAlign: "center" }}>
              <Activity size={20} />
              <p style={{ marginTop: "8px", fontSize: "12px", color: "var(--text-muted)" }}>
                No recent executions logged for this agent.
              </p>
            </div>
          )}
        </div>
      )}

      {actionError && (
        <p role="alert" style={{ color: "#f87171", fontSize: "12px", margin: "8px 0" }}>
          {actionError}
        </p>
      )}

      <div className="agent-config">
        <div>
          <strong>Deployment State</strong>
          <p>{isPaused ? "Agent is paused and dormant" : "Agent is active and ready"}</p>
        </div>
        <div style={{ display: "flex", gap: "8px" }}>
          <Control variant={isPaused ? "primary" : "secondary"} disabled={actionLoading} onClick={handleTogglePause}>
            {isPaused ? (
              <>
                <Play size={13} /> Resume
              </>
            ) : (
              <>
                <Pause size={13} /> Pause
              </>
            )}
          </Control>
          <Control variant="secondary" disabled={actionLoading} onClick={handleRetire}>
            <Trash2 size={13} /> Retire
          </Control>
        </div>
      </div>
    </>
  );
}

function ActivityView() {
  const { user } = useAuth();
  const events = useNexus(s => s.events);

  return (
    <>
      <p className="layer-description">
        Execution history across authorized agents. Times in {user.settings.timezone}.
      </p>

      {events.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px", margin: "16px 0" }}>
          {events.map(ev => (
            <div
              key={ev.id}
              style={{
                padding: "10px 14px",
                background: "rgba(14, 16, 24, 0.7)",
                border: "1px solid rgba(255, 255, 255, 0.06)",
                borderRadius: "8px",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                <span
                  style={{
                    fontSize: "10px",
                    fontWeight: 600,
                    letterSpacing: "0.06em",
                    color: "rgba(149, 133, 240, 0.9)",
                  }}
                >
                  {ev.actor}
                </span>
                <span style={{ fontSize: "10px", color: "#6c677b" }}>
                  {new Date(ev.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </span>
              </div>
              <div style={{ fontSize: "12px", color: "#d0c3ea", lineHeight: 1.5 }}>{ev.action}</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <Activity size={26} />
          <h3>Quiet, by design.</h3>
          <p>Give NEXUS an instruction to see the complete execution trail here.</p>
        </div>
      )}
    </>
  );
}

function ConnectionsView() {
  const router = useRouter();
  const workspaceId = useNexus(s => s.workspaceId);
  const [connections, setConnections] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!workspaceId) return;
    let cancelled = false;
    setLoading(true);
    fetch(`/api/workspaces/${workspaceId}/connectors`)
      .then(res => (res.ok ? res.json() : { connections: [] }))
      .then((data: any) => {
        if (!cancelled) setConnections(dedupeConnectionsByAccount(data?.connections || []));
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  const popularConnectors = [
    { name: "Google Drive", desc: "Docs, Sheets, and file knowledge ingestion", icon: FileText, cat: "Cloud Storage" },
    { name: "GitHub", desc: "Repository browsing, issues, and commit tools", icon: FolderGit2, cat: "DevOps" },
    { name: "Slack", desc: "Team channel messaging and thread synthesis", icon: MessageSquare, cat: "Communications" },
    { name: "PostgreSQL", desc: "Read-only workspace schema analytics", icon: Database, cat: "Database" },
    { name: "Web Search", desc: "Real-time external web intelligence retrieval", icon: Globe, cat: "Research" },
  ];

  return (
    <>
      <p className="layer-description">External data connectors attach strictly within workspace boundaries.</p>

      {workspaceId ? (
        <>
          {loading ? (
            <div style={{ padding: "30px 20px", textAlign: "center", color: "var(--muted)", fontSize: "12px" }}>
              <RefreshCw size={18} className="spin" style={{ margin: "0 auto 10px" }} />
              <span>Scanning workspace connector mesh...</span>
            </div>
          ) : connections.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", margin: "14px 0" }}>
              <p className="eyebrow section-label">ACTIVE INTEGRATIONS ({connections.length})</p>
              {connections.map(c => (
                <div
                  key={c.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "12px 14px",
                    background: "rgba(14, 16, 24, 0.7)",
                    border: "1px solid rgba(78, 205, 196, 0.2)",
                    borderRadius: "10px",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <div
                      style={{
                        width: "32px",
                        height: "32px",
                        borderRadius: "8px",
                        background: "rgba(78, 205, 196, 0.12)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        color: "#4ecdc4",
                      }}
                    >
                      <Plug size={16} />
                    </div>
                    <div>
                      <div style={{ fontSize: "13px", fontWeight: 500, color: "#e8e7ef" }}>
                        {c.displayName || c.connectorName}
                      </div>
                      <div style={{ fontSize: "11px", color: "#858591" }}>
                        {c.category} · {c.tools ? `${c.tools.length} tools available` : "Active"}
                      </div>
                    </div>
                  </div>
                  <span
                    style={{
                      fontSize: "10px",
                      padding: "3px 8px",
                      borderRadius: "999px",
                      background: "rgba(78, 205, 196, 0.15)",
                      color: "#4ecdc4",
                      border: "1px solid rgba(78, 205, 196, 0.3)",
                      fontWeight: 600,
                    }}
                  >
                    CONNECTED
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ margin: "14px 0" }}>
              <div
                style={{
                  padding: "16px",
                  background: "rgba(14, 16, 24, 0.5)",
                  border: "1px solid rgba(255, 255, 255, 0.06)",
                  borderRadius: "10px",
                  textAlign: "center",
                  marginBottom: "16px",
                }}
              >
                <Plug size={22} style={{ color: "var(--muted)", margin: "0 auto 8px" }} />
                <h4 style={{ fontSize: "13px", color: "#e8e7ef", margin: "0 0 4px" }}>No Connectors Linked</h4>
                <p style={{ fontSize: "11px", color: "var(--muted)", margin: 0 }}>
                  Attach your workspace tools to equip autonomous agents with external retrieval capabilities.
                </p>
              </div>

              <p className="eyebrow section-label">AVAILABLE TO CONNECT</p>
              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                {popularConnectors.map(con => {
                  const Icon = con.icon;
                  return (
                    <div
                      key={con.name}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        padding: "10px 12px",
                        background: "rgba(255, 255, 255, 0.02)",
                        border: "1px solid rgba(255, 255, 255, 0.05)",
                        borderRadius: "8px",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                        <Icon size={14} style={{ color: "rgba(149, 133, 240, 0.7)" }} />
                        <div>
                          <div style={{ fontSize: "12px", color: "#d0c3ea" }}>{con.name}</div>
                          <div style={{ fontSize: "10px", color: "#6c677b" }}>{con.cat}</div>
                        </div>
                      </div>
                      <span style={{ fontSize: "10px", color: "#858591" }}>Ready</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div style={{ marginTop: "18px" }}>
            <Control
              className="full-width"
              variant="primary"
              onClick={() => router.push(`/app/w/${workspaceId}/connections`)}
            >
              <Plug size={14} /> Open Connector OS
            </Control>
          </div>
        </>
      ) : (
        <div className="empty-state">
          <Plug size={26} />
          <h3>Select a Workspace</h3>
          <p>External data connectors are securely scoped inside workspace boundaries. Select a workspace to configure connections.</p>
        </div>
      )}

      <div className="permission-note" style={{ marginTop: "18px" }}>
        <LockKeyhole size={17} />
        <div>
          <strong>Cryptographic Isolation</strong>
          <p>OAuth tokens and credentials are encrypted using AES-256-GCM. Connectors never leak data outside workspace boundary.</p>
        </div>
      </div>
    </>
  );
}

function WorkforceView() {
  const router = useRouter();
  const workspaceId = useNexus(s => s.workspaceId);
  const realWorkforce = useNexus(s => s.workforce);
  const select = useNexus(s => s.selectNode);

  return (
    <>
      <p className="layer-description">Specialist AI workforce deployed to this workspace.</p>
      {realWorkforce.length > 0 ? (
        <>
          <div className="workforce-list">
            {realWorkforce.map(a => (
              <button
                className="workforce-row"
                key={a.id}
                onClick={() => select(a.id)}
              >
                <div style={{ color: a.visualSignature || undefined }}>
                  <NexusMark size={23} />
                </div>
                <span>
                  {a.displayName || a.name}
                  <small>{a.role}</small>
                </span>
                <span className="workforce-status">
                  <span
                    style={{
                      display: "inline-block",
                      width: "6px",
                      height: "6px",
                      borderRadius: "50%",
                      background: a.status === "PAUSED" ? "#dfb271" : "#4ecdc4",
                      marginRight: "5px",
                    }}
                  />
                  {a.status === "PAUSED" ? "Paused" : "Deployed"}
                </span>
              </button>
            ))}
          </div>
          {workspaceId && (
            <div style={{ marginTop: "16px", display: "flex", gap: "8px" }}>
              <Control
                className="full-width"
                variant="primary"
                onClick={() => router.push(`/app/w/${workspaceId}/workforce`)}
              >
                <Bot size={14} /> Manage Workforce
              </Control>
              <Control
                className="full-width"
                variant="secondary"
                onClick={() => router.push(`/app/w/${workspaceId}/workforce/catalogue`)}
              >
                <Sparkles size={14} /> Agent Catalogue
              </Control>
            </div>
          )}
        </>
      ) : (
        <div className="empty-state">
          <Layers3 size={26} />
          <h3>No AI workforce deployed yet.</h3>
          <p>This workspace is operational. Request access or deploy specialist agents from the catalogue to begin.</p>
          {workspaceId && (
            <Control
              variant="primary"
              style={{ marginTop: "12px" }}
              onClick={() => router.push(`/app/w/${workspaceId}/workforce/catalogue`)}
            >
              <Sparkles size={14} /> Browse Agent Catalogue
            </Control>
          )}
        </div>
      )}
    </>
  );
}

function downloadArtifact(artifact: Artifact) {
  const url = URL.createObjectURL(new Blob([artifact.content], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = artifact.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ───────────────────────────────────────────────────────────────────
   NEXUS AI Response View (ResultView)
   Rich Markdown parsing, active execution progress, telemetry, export
   ─────────────────────────────────────────────────────────────────── */
/* ───────────────────────────────────────────────────────────────────
   NEXUS AI Response & Work View (ResultView)
   Dual-tab: Deliverable Response & Real Execution Work Graph
   ─────────────────────────────────────────────────────────────────── */
function ResultView() {
  const execution = useNexus(s => s.execution);
  const workforce = useNexus(s => s.workforce);
  const runCommand = useNexus(s => s.runCommand);
  const events = useNexus(s => s.events);
  const workspaceId = useNexus(s => s.workspaceId);
  const effectiveWsId = execution?.workspaceId || workspaceId;
  const connectionsUrl = effectiveWsId ? `/app/w/${effectiveWsId}/connections` : "/app/settings";
  const [activeTab, setActiveTab] = useState<"response" | "work">("response");
  const [expanded, setExpanded] = useState(false);
  const [preview, setPreview] = useState<Artifact | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedCodeIndex, setCopiedCodeIndex] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);

  // Live timer while running
  useEffect(() => {
    if (!execution || ["complete", "rejected", "idle"].includes(execution.phase)) {
      return;
    }
    const start = new Date(execution.startedAt).getTime();
    const interval = setInterval(() => {
      setElapsed(Math.max(0, Math.round((Date.now() - start) / 1000)));
    }, 500);
    return () => clearInterval(interval);
  }, [execution?.phase, execution?.startedAt]);

  // 1. Empty State (No execution yet)
  if (!execution) {
    return (
      <div className="empty-state" style={{ padding: "32px 16px" }}>
        <div
          style={{
            width: "60px",
            height: "60px",
            borderRadius: "50%",
            background: "radial-gradient(circle, rgba(0, 229, 255, 0.2), transparent 70%)",
            border: "1px solid rgba(0, 229, 255, 0.35)",
            boxShadow: "0 0 20px rgba(0, 229, 255, 0.15)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            margin: "0 auto 18px",
            color: "#00E5FF",
          }}
        >
          <NexusMark size={30} />
        </div>
        <h3 style={{ fontSize: "17px", fontWeight: 600, color: "#f0ebfa", letterSpacing: "-0.01em" }}>Neural Execution Console</h3>
        <p style={{ fontSize: "12px", color: "var(--muted)", maxWidth: "320px", margin: "8px auto 22px", lineHeight: "1.6" }}>
          Real AI responses, multi-step agent execution plans, authorized tool calls, and synthesized deliverables stream live here.
        </p>

        <div style={{ textAlign: "left", width: "100%", marginTop: "14px" }}>
          <p className="eyebrow section-label" style={{ marginBottom: "10px", color: "#a594fd" }}>READY WORKFORCE ACTIONS</p>
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {[
              "Analyze current workspace status and draft operational priorities",
              "Generate high-performing social media content ideas and viral hooks",
              "Review system code architecture, active tools, and connected services",
              "Check current date, time, and currency conversion rates",
            ].map((prompt, i) => (
              <button
                key={i}
                onClick={() => void runCommand(prompt)}
                style={{
                  padding: "10px 14px",
                  background: "rgba(14, 18, 28, 0.75)",
                  border: "1px solid rgba(0, 229, 255, 0.18)",
                  borderRadius: "9px",
                  color: "#d0c3ea",
                  fontSize: "11.5px",
                  textAlign: "left",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  cursor: "pointer",
                  transition: "all 0.2s cubic-bezier(0.16, 1, 0.3, 1)",
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = "rgba(0, 229, 255, 0.5)";
                  e.currentTarget.style.background = "rgba(20, 26, 42, 0.9)";
                  e.currentTarget.style.transform = "translateX(2px)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = "rgba(0, 229, 255, 0.18)";
                  e.currentTarget.style.background = "rgba(14, 18, 28, 0.75)";
                  e.currentTarget.style.transform = "translateX(0)";
                }}
              >
                <span>{prompt}</span>
                <ArrowRight size={13} style={{ color: "#00E5FF", flexShrink: 0 }} />
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const isBusy = !["complete", "rejected"].includes(execution.phase);
  const isFailed = execution.phase === "rejected";

  const handlers = execution.agentIds
    .map(
      id =>
        workforce.find(agent => agent.id === id || agent.agentKey === id)?.displayName ||
        workforce.find(agent => agent.id === id || agent.agentKey === id)?.name
    )
    .filter(Boolean) as string[];

  const copyResponse = async () => {
    try {
      await navigator.clipboard.writeText(execution.result || "");
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      useNexus.setState({ notice: "NEXUS could not copy the response on this device." });
    }
  };

  const copyCodeSnippet = async (text: string, index: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCodeIndex(index);
      setTimeout(() => setCopiedCodeIndex(null), 1800);
    } catch {}
  };

  const exportMarkdown = () => {
    if (!execution.result) return;
    const content = `# ${execution.label}\n\n**Command:** ${execution.command}\n**Timestamp:** ${execution.startedAt}\n**Handled By:** ${
      handlers.join(", ") || "NEXUS Core"
    }\n\n---\n\n${execution.result}`;
    const filename = `nexus-response-${new Date().toISOString().slice(0, 10)}.md`;
    downloadArtifact({ name: filename, content });
  };

  const exportJson = () => {
    if (!execution.result) return;
    const data = {
      executionId: execution.id,
      command: execution.command,
      status: isFailed ? "FAILED" : "COMPLETED",
      startedAt: execution.startedAt,
      handledBy: handlers,
      result: execution.result,
      artifacts: execution.artifacts || [],
    };
    const content = JSON.stringify(data, null, 2);
    downloadArtifact({ name: `nexus-run-${execution.id.slice(0, 8)}.json`, content });
  };

  // 2. Active Execution In-Flight Progress View
  if (isBusy && !execution.result) {
    const phases = [
      { key: "routing", label: "Intent Routing & Task Graph", desc: "Analyzing instruction and selecting optimal ready worker" },
      { key: "retrieving", label: "Memory & Workspace Context", desc: "Querying isolated local memories and parameters" },
      { key: "executing", label: "Real Model & Tool Execution", desc: "Invoking authorized internal tools and external services" },
      { key: "returning", label: "Synthesis & Response Assembly", desc: "Validating output against platform safety policy" },
    ];
    const currentPhaseIdx = phases.findIndex(p => p.key === execution.phase);

    return (
      <div style={{ animation: "nexus-fade-slide-in 0.3s ease-out" }}>
        <div className="result-symbol" style={{ margin: "10px auto 20px" }}>
          <NexusMark size={32} />
        </div>

        <div className="result-kicker" style={{ justifyContent: "center" }}>
          <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <span
              style={{
                width: "8px",
                height: "8px",
                borderRadius: "50%",
                background: "#00E5FF",
                boxShadow: "0 0 10px #00E5FF",
                animation: "pulse 1.4s infinite",
              }}
            />
            REAL RUNTIME ENGAGED · IN FLIGHT ({elapsed}s)
          </span>
        </div>

        <h3 className="result-title" style={{ textAlign: "center", fontSize: "18px" }}>
          {execution.label}
        </h3>

        <p className="result-command" style={{ margin: "14px 0 24px" }}>
          “{execution.command}”
        </p>

        {/* Phase Stepper */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "12px",
            background: "rgba(10, 14, 22, 0.75)",
            padding: "18px",
            borderRadius: "12px",
            border: "1px solid rgba(0, 229, 255, 0.2)",
            marginBottom: "20px",
          }}
        >
          {phases.map((ph, idx) => {
            const isCompleted = currentPhaseIdx > idx;
            const isCurrent = currentPhaseIdx === idx || (currentPhaseIdx === -1 && idx === 0);
            return (
              <div
                key={ph.key}
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "12px",
                  opacity: isCompleted || isCurrent ? 1 : 0.45,
                  transition: "opacity 0.3s ease",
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
                    background: isCompleted
                      ? "rgba(0, 229, 255, 0.2)"
                      : isCurrent
                      ? "rgba(149, 133, 240, 0.28)"
                      : "rgba(255, 255, 255, 0.05)",
                    color: isCompleted ? "#00E5FF" : isCurrent ? "#c3b5ff" : "#858591",
                    border: isCompleted
                      ? "1px solid #00E5FF"
                      : isCurrent
                      ? "1px solid #9585f0"
                      : "1px solid rgba(255, 255, 255, 0.1)",
                    flexShrink: 0,
                    marginTop: "2px",
                  }}
                >
                  {isCompleted ? <Check size={12} /> : idx + 1}
                </div>
                <div>
                  <div
                    style={{
                      fontSize: "12.5px",
                      color: isCurrent ? "#f0ebfa" : isCompleted ? "#00E5FF" : "#9594a8",
                      fontWeight: isCurrent ? 600 : 500,
                    }}
                  >
                    {ph.label}
                  </div>
                  <div style={{ fontSize: "11px", color: "var(--muted)", marginTop: "2px" }}>
                    {ph.desc}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <Control className="full-width" variant="secondary" onClick={() => useNexus.getState().openPanel(null)}>
          Return to Neural Canvas
        </Control>
      </div>
    );
  }

  // 3. Completed or Terminated Result View with Dual Tabs
  const rawResult = execution.result || "";
  let displayContent = rawResult;
  let parsedSummary = "";
  let parsedStatus = "";
  try {
    const jsonMatch = rawResult.match(/```json\s*([\s\S]*?)\s*```/) || rawResult.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[1] || jsonMatch[0]);
      if (parsed && typeof parsed === "object") {
        if (typeof parsed.content === "string") {
          displayContent = parsed.content;
        }
        if (typeof parsed.summary === "string") {
          parsedSummary = parsed.summary;
        }
        if (typeof parsed.status === "string") {
          parsedStatus = parsed.status;
        }
      }
    }
  } catch {}

  const isConnectorRequired =
    parsedStatus === "REQUIRES_CONNECTOR" ||
    displayContent.toLowerCase().includes("connector authentication required") ||
    displayContent.toLowerCase().includes("requires live external connectivity") ||
    displayContent.toLowerCase().includes("cannot access your gmail account");

  const rawSections = displayContent.split(/\n{2,}/).filter(Boolean);
  const titleText =
    (execution.label && !execution.label.toLowerCase().includes("no suitable active agent"))
      ? execution.label
      : (parsedSummary || (isConnectorRequired ? "Connector Required" : "Work Delivered"));

  const renderFormattedText = (text: string) => {
    const parts = text.split(/(\*\*.*?\*\*|`.*?`)/g);
    return parts.map((part, i) => {
      if (part.startsWith("**") && part.endsWith("**")) {
        return <strong key={i} style={{ color: "#ffffff", fontWeight: 600 }}>{part.slice(2, -2)}</strong>;
      }
      if (part.startsWith("`") && part.endsWith("`")) {
        return (
          <code
            key={i}
            style={{
              background: "rgba(0, 229, 255, 0.12)",
              color: "#00E5FF",
              padding: "2px 6px",
              borderRadius: "4px",
              fontSize: "12px",
              fontFamily: "monospace",
            }}
          >
            {part.slice(1, -1)}
          </code>
        );
      }
      return part;
    });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      {/* Top Header Card */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "12px 16px",
          background: "rgba(12, 16, 26, 0.8)",
          borderRadius: "12px",
          border: isFailed
            ? "1px solid rgba(240, 98, 146, 0.3)"
            : isConnectorRequired
            ? "1px solid rgba(223, 178, 113, 0.35)"
            : "1px solid rgba(0, 229, 255, 0.25)",
          boxShadow: isFailed
            ? "0 0 15px rgba(240, 98, 146, 0.1)"
            : isConnectorRequired
            ? "0 0 15px rgba(223, 178, 113, 0.1)"
            : "0 0 15px rgba(0, 229, 255, 0.08)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <div
            style={{
              width: "28px",
              height: "28px",
              borderRadius: "50%",
              background: isFailed
                ? "rgba(240, 98, 146, 0.2)"
                : isConnectorRequired
                ? "rgba(223, 178, 113, 0.2)"
                : "rgba(0, 229, 255, 0.18)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: isFailed
                ? "#f06292"
                : isConnectorRequired
                ? "#dfb271"
                : "#00E5FF",
            }}
          >
            {isFailed ? <X size={16} /> : isConnectorRequired ? <Plug size={16} /> : <CircleCheck size={16} />}
          </div>
          <div>
            <div
              style={{
                fontSize: "11px",
                fontWeight: 600,
                letterSpacing: "0.04em",
                color: isFailed
                  ? "#f06292"
                  : isConnectorRequired
                  ? "#dfb271"
                  : execution.phase === "complete"
                  ? "#00E5FF"
                  : execution.phase === "review"
                  ? "#c3b5ff"
                  : "#dfb271",
              }}
            >
              {isFailed
                ? "EXECUTION FAILED"
                : isConnectorRequired
                ? "CONNECTOR REQUIRED"
                : execution.phase === "complete"
                ? "WORK DELIVERED"
                : execution.phase === "review"
                ? "APPROVAL REQUIRED"
                : "PROCESSING INSTRUCTION..."}
            </div>
            <div style={{ fontSize: "11px", color: "var(--muted)" }}>
              {handlers.length ? handlers.join(" + ") : "NEXUS Core"} · {new Date(execution.startedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
            </div>
          </div>
        </div>

        {/* Tab Buttons */}
        <div
          style={{
            display: "flex",
            background: "rgba(20, 26, 42, 0.8)",
            padding: "3px",
            borderRadius: "8px",
            border: "1px solid rgba(149, 133, 240, 0.2)",
            gap: "2px",
          }}
        >
          <button
            onClick={() => setActiveTab("response")}
            style={{
              padding: "5px 12px",
              fontSize: "11px",
              fontWeight: activeTab === "response" ? 600 : 400,
              color: activeTab === "response" ? "#00E5FF" : "#9d9bb5",
              background: activeTab === "response" ? "rgba(0, 229, 255, 0.12)" : "transparent",
              border: activeTab === "response" ? "1px solid rgba(0, 229, 255, 0.3)" : "1px solid transparent",
              borderRadius: "6px",
              cursor: "pointer",
              transition: "all 0.2s ease",
            }}
          >
            Deliverable
          </button>
          <button
            onClick={() => setActiveTab("work")}
            style={{
              padding: "5px 12px",
              fontSize: "11px",
              fontWeight: activeTab === "work" ? 600 : 400,
              color: activeTab === "work" ? "#00E5FF" : "#9d9bb5",
              background: activeTab === "work" ? "rgba(0, 229, 255, 0.12)" : "transparent",
              border: activeTab === "work" ? "1px solid rgba(0, 229, 255, 0.3)" : "1px solid transparent",
              borderRadius: "6px",
              cursor: "pointer",
              transition: "all 0.2s ease",
            }}
          >
            Work & Execution
          </button>
        </div>
      </div>

      <div style={{ padding: "0 4px" }}>
        <h3 className="result-title" style={{ margin: "0 0 4px", fontSize: "16px" }}>{titleText}</h3>
        <p className="result-command" style={{ margin: "0 0 14px", fontSize: "12px", color: "#a594fd" }}>“{execution.command}”</p>
      </div>

      {/* ──────────────── TAB 1: DELIVERABLE RESPONSE ──────────────── */}
      {activeTab === "response" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          {/* Structured AI Response Blocks */}
          <div className="result-response" aria-live="polite" style={{ background: "rgba(10, 14, 22, 0.6)", padding: "16px", borderRadius: "10px", border: "1px solid rgba(149, 133, 240, 0.15)" }}>
            {rawSections.map((section, idx) => {
              // Detect Code Block
              if (section.startsWith("```")) {
                const cleanCode = section.replace(/^```[a-zA-Z]*\n?/, "").replace(/```$/, "");
                return (
                  <div
                    key={idx}
                    style={{
                      position: "relative",
                      background: "#060810",
                      border: "1px solid rgba(0, 229, 255, 0.25)",
                      borderRadius: "8px",
                      padding: "14px 16px",
                      margin: "14px 0",
                      fontFamily: "monospace",
                      fontSize: "12px",
                      lineHeight: "1.6",
                      color: "#b9e2f8",
                      overflowX: "auto",
                    }}
                  >
                    <button
                      onClick={() => copyCodeSnippet(cleanCode, idx)}
                      style={{
                        position: "absolute",
                        top: "8px",
                        right: "8px",
                        display: "flex",
                        alignItems: "center",
                        gap: "4px",
                        padding: "3px 8px",
                        borderRadius: "4px",
                        background: "rgba(0, 229, 255, 0.12)",
                        border: "1px solid rgba(0, 229, 255, 0.25)",
                        color: "#00E5FF",
                        fontSize: "10px",
                        cursor: "pointer",
                      }}
                    >
                      {copiedCodeIndex === idx ? <Check size={10} /> : <Clipboard size={10} />}
                      <span>{copiedCodeIndex === idx ? "Copied" : "Copy"}</span>
                    </button>
                    <pre style={{ margin: 0 }}>{cleanCode}</pre>
                  </div>
                );
              }

              // Detect Header
              if (section.startsWith("#") || section.startsWith("##") || section.startsWith("###")) {
                const headerText = section.replace(/^#+\s*/, "");
                return (
                  <h4
                    key={idx}
                    style={{
                      fontSize: "14px",
                      fontWeight: 600,
                      color: "#00E5FF",
                      margin: "16px 0 8px",
                      letterSpacing: "-0.01em",
                      borderBottom: "1px solid rgba(0, 229, 255, 0.15)",
                      paddingBottom: "4px",
                    }}
                  >
                    {headerText}
                  </h4>
                );
              }

              // Detect Bullet List
              if (section.includes("\n* ") || section.includes("\n- ") || section.includes("\n• ")) {
                const lines = section.split("\n").filter(Boolean);
                return (
                  <ul key={idx} style={{ margin: "8px 0 14px", paddingLeft: "18px", color: "#d5c9e2" }}>
                    {lines.map((l, lIdx) => (
                      <li key={lIdx} style={{ fontSize: "13px", lineHeight: "1.8", marginBottom: "4px" }}>
                        {renderFormattedText(l.replace(/^[-*•]\s*/, ""))}
                      </li>
                    ))}
                  </ul>
                );
              }

              // Standard Paragraph
              return <p key={idx} style={{ lineHeight: "1.7", fontSize: "13px", color: "#e0d8ee", margin: "8px 0" }}>{renderFormattedText(section)}</p>;
            })}

            {isConnectorRequired && (
              <div
                style={{
                  marginTop: "16px",
                  padding: "12px 16px",
                  borderRadius: "10px",
                  background: "rgba(223, 178, 113, 0.08)",
                  border: "1px solid rgba(223, 178, 113, 0.25)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "12px",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                  <Plug size={16} style={{ color: "#dfb271", flexShrink: 0 }} />
                  <span style={{ fontSize: "12px", color: "#e2e8f0" }}>
                    Configure external connectors in Settings to authorize live API access for this workspace.
                  </span>
                </div>
                <Link
                  href={connectionsUrl}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "6px 12px",
                    borderRadius: "6px",
                    background: "rgba(223, 178, 113, 0.2)",
                    color: "#dfb271",
                    fontSize: "12px",
                    fontWeight: 600,
                    textDecoration: "none",
                    whiteSpace: "nowrap",
                  }}
                >
                  Configure Connections <ExternalLink size={12} />
                </Link>
              </div>
            )}
          </div>

          {/* Action Strip */}
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              onClick={copyResponse}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "6px",
                padding: "8px 12px",
                background: "rgba(20, 26, 42, 0.8)",
                border: "1px solid rgba(0, 229, 255, 0.25)",
                borderRadius: "8px",
                color: copied ? "#00E5FF" : "#e0d8ee",
                fontSize: "11px",
                fontWeight: 500,
                cursor: "pointer",
              }}
            >
              {copied ? <Check size={12} style={{ color: "#00E5FF" }} /> : <Clipboard size={12} />}
              <span>{copied ? "Copied" : "Copy Response"}</span>
            </button>

            <button
              onClick={exportMarkdown}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "6px",
                padding: "8px 12px",
                background: "rgba(20, 26, 42, 0.8)",
                border: "1px solid rgba(149, 133, 240, 0.2)",
                borderRadius: "8px",
                color: "#e0d8ee",
                fontSize: "11px",
                fontWeight: 500,
                cursor: "pointer",
              }}
            >
              <Download size={12} />
              <span>Export .md</span>
            </button>

            <button
              onClick={exportJson}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "6px",
                padding: "8px 12px",
                background: "rgba(20, 26, 42, 0.8)",
                border: "1px solid rgba(149, 133, 240, 0.2)",
                borderRadius: "8px",
                color: "#e0d8ee",
                fontSize: "11px",
                fontWeight: 500,
                cursor: "pointer",
              }}
            >
              <FileText size={12} />
              <span>Export JSON</span>
            </button>
          </div>

          {/* Artifacts Generated */}
          {execution.artifacts && execution.artifacts.length > 0 && (
            <div>
              <p className="eyebrow section-label" style={{ marginBottom: "8px" }}>ATTACHED ARTIFACTS</p>
              {execution.artifacts.map(a => (
                <div className="artifact-row" key={a.name}>
                  <button onClick={() => setPreview(preview?.name === a.name ? null : a)}>
                    <FileText size={18} />
                    <span>
                      {a.name}
                      <small>Click to inspect content</small>
                    </span>
                  </button>
                  <button className="icon-control" aria-label={`Download ${a.name}`} onClick={() => downloadArtifact(a)}>
                    <Download size={16} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {preview && (
            <pre className="artifact-preview" style={{ animation: "nexus-fade-slide-in 0.25s ease-out" }}>
              {preview.content}
            </pre>
          )}
        </div>
      )}

      {/* ──────────────── TAB 2: WORK & EXECUTION GRAPH ──────────────── */}
      {activeTab === "work" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          {/* Execution Pipeline Steps */}
          <div
            style={{
              background: "rgba(10, 14, 22, 0.75)",
              border: "1px solid rgba(0, 229, 255, 0.2)",
              borderRadius: "12px",
              padding: "16px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "14px" }}>
              <div style={{ fontSize: "12px", fontWeight: 600, color: "#00E5FF", display: "flex", alignItems: "center", gap: "6px" }}>
                <Cpu size={14} /> REAL EXECUTION WORKFLOW
              </div>
              <div style={{ fontSize: "11px", color: "var(--muted)" }}>
                ID: {execution.id.slice(0, 8)}...
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              {(() => {
                const isComplete = execution.phase === "complete";
                const isExecuting = execution.phase === "executing" || execution.phase === "routing" || execution.phase === "retrieving";
                const isNeedsApproval = execution.phase === "review";

                const pipelineSteps = [
                  {
                    step: 1,
                    title: "Instruction Authenticated & Isolated",
                    status: "COMPLETED" as const,
                    detail: `User command authenticated and isolated to workspace '${execution.workspaceId === "global" ? "Active Workspace" : execution.workspaceId}'.`,
                  },
                  {
                    step: 2,
                    title: "Router Intent & Workforce Allocation",
                    status: (execution.phase === "routing" ? "RUNNING" : "COMPLETED") as "COMPLETED" | "RUNNING",
                    detail: `Analyzed intent and routed to ${handlers.length ? handlers.join(", ") : "NEXUS Core"} based on capability matching.`,
                  },
                  {
                    step: 3,
                    title: "Neural Provider Inference",
                    status: (isFailed ? "FAILED" : isComplete ? "SUCCEEDED" : isExecuting ? "RUNNING" : "PENDING") as "SUCCEEDED" | "RUNNING" | "PENDING" | "FAILED",
                    detail: "Executed model inference via configured provider connection.",
                  },
                  {
                    step: 4,
                    title: "Tool & Integration Calling",
                    status: (isFailed ? "FAILED" : isComplete ? "SUCCEEDED" : isExecuting ? "RUNNING" : "PENDING") as "SUCCEEDED" | "RUNNING" | "PENDING" | "FAILED",
                    detail: "Dispatched calls to registered internal tools and authorized connector bridges.",
                  },
                  {
                    step: 5,
                    title: "Deliverable & History Persistence",
                    status: (isFailed ? "FAILED" : isComplete ? "SUCCEEDED" : isNeedsApproval ? "NEEDS_APPROVAL" : "PENDING") as "SUCCEEDED" | "NEEDS_APPROVAL" | "PENDING" | "FAILED",
                    detail: "Execution status, lifecycle events, and deliverable persisted to database.",
                  },
                ];

                const getStatusStyle = (status: string) => {
                  switch (status) {
                    case "COMPLETED":
                    case "SUCCEEDED":
                      return { color: "#00E5FF", bg: "rgba(0, 229, 255, 0.12)", circleBg: "rgba(0, 229, 255, 0.15)" };
                    case "RUNNING":
                      return { color: "#dfb271", bg: "rgba(223, 178, 113, 0.15)", circleBg: "rgba(223, 178, 113, 0.2)" };
                    case "FAILED":
                    case "REJECTED":
                      return { color: "#f06292", bg: "rgba(240, 98, 146, 0.12)", circleBg: "rgba(240, 98, 146, 0.15)" };
                    case "NEEDS_APPROVAL":
                      return { color: "#c3b5ff", bg: "rgba(195, 181, 255, 0.15)", circleBg: "rgba(195, 181, 255, 0.2)" };
                    default:
                      return { color: "#9d9bb5", bg: "rgba(255, 255, 255, 0.05)", circleBg: "rgba(255, 255, 255, 0.08)" };
                  }
                };

                return pipelineSteps.map((item) => {
                  const style = getStatusStyle(item.status);
                  return (
                    <div
                      key={item.step}
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: "10px",
                        padding: "8px 10px",
                        background: "rgba(18, 22, 34, 0.5)",
                        borderRadius: "8px",
                        border: "1px solid rgba(255, 255, 255, 0.05)",
                      }}
                    >
                      <div
                        style={{
                          width: "18px",
                          height: "18px",
                          borderRadius: "50%",
                          background: style.circleBg,
                          color: style.color,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontSize: "10px",
                          fontWeight: 700,
                          flexShrink: 0,
                          marginTop: "2px",
                        }}
                      >
                        {item.step}
                      </div>
                      <div style={{ flex: 1 }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                          <span style={{ fontSize: "12px", fontWeight: 600, color: "#e8e7ef" }}>{item.title}</span>
                          <span
                            style={{
                              fontSize: "9.5px",
                              fontWeight: 600,
                              padding: "2px 6px",
                              borderRadius: "4px",
                              background: style.bg,
                              color: style.color,
                            }}
                          >
                            {item.status}
                          </span>
                        </div>
                        <div style={{ fontSize: "11px", color: "var(--muted)", marginTop: "2px" }}>
                          {item.detail}
                        </div>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>

          {/* Deep Telemetry Details */}
          <button className="details-toggle" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            <SlidersHorizontal size={14} />
            {expanded ? "Hide telemetry & runtime details" : "Inspect telemetry & runtime details"}
          </button>

          {expanded && (
            <dl className="result-details" style={{ animation: "nexus-fade-slide-in 0.2s ease-out" }}>
              <div>
                <dt>Execution State</dt>
                <dd>{isFailed ? "Failed / Halted" : "Delivered (COMPLETED)"}</dd>
              </div>
              <div>
                <dt>Workspace Isolation</dt>
                <dd>{execution.workspaceId === "global" ? "NEXUS Core" : `Workspace ${execution.workspaceId}`}</dd>
              </div>
              <div>
                <dt>Handled Specialists</dt>
                <dd>{handlers.length ? handlers.join(", ") : "NEXUS Core"}</dd>
              </div>
              <div>
                <dt>Started At</dt>
                <dd>{new Date(execution.startedAt).toLocaleString()}</dd>
              </div>
              <div>
                <dt>Runtime Engine</dt>
                <dd>Universal Provider Registry (Server-side)</dd>
              </div>
            </dl>
          )}

          {/* Recent Lifecycle Events Log */}
          {events && events.length > 0 && (
            <div
              style={{
                background: "rgba(8, 10, 16, 0.7)",
                border: "1px solid rgba(149, 133, 240, 0.15)",
                borderRadius: "10px",
                padding: "12px",
              }}
            >
              <div style={{ fontSize: "11px", fontWeight: 600, color: "#c3b5ff", marginBottom: "8px", display: "flex", alignItems: "center", gap: "6px" }}>
                <Terminal size={12} /> LIFECYCLE EVENT TRACE ({events.length})
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "6px", maxHeight: "160px", overflowY: "auto" }}>
                {events.slice(0, 8).map((evt, eIdx) => (
                  <div
                    key={evt.id || eIdx}
                    style={{
                      fontSize: "10.5px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      color: "#b0a8c2",
                      padding: "4px 6px",
                      background: "rgba(255, 255, 255, 0.02)",
                      borderRadius: "4px",
                    }}
                  >
                    <span style={{ color: "#00E5FF", fontFamily: "monospace" }}>{evt.kind || "task"}</span>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "200px" }}>{evt.action || "Event executed"}</span>
                    <span style={{ color: "var(--muted)", fontSize: "9.5px" }}>{evt.timestamp ? new Date(evt.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : ""}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Return to Neural Canvas Button */}
      <Control className="full-width" onClick={() => useNexus.getState().openPanel(null)} style={{ marginTop: "10px" }}>
        Return to neural space
      </Control>
    </div>
  );
}


function SettingsView() {
  const { user, logout } = useAuth();
  const workspaceId = useNexus(s => s.workspaceId);
  const router = useRouter();
  const { addToast } = useNexusToast();

  const [googleClientId, setGoogleClientId] = useState("");
  const [googleClientSecret, setGoogleClientSecret] = useState("");
  const [googleHasSecret, setGoogleHasSecret] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [savingGoogle, setSavingGoogle] = useState(false);
  const [copiedRedirect, setCopiedRedirect] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/settings/google-oauth")
      .then(res => (res.ok ? res.json() : null))
      .then((data: any) => {
        if (data) {
          if (data.clientId) setGoogleClientId(data.clientId);
          if (data.hasSecret) setGoogleHasSecret(true);
        }
      })
      .catch(() => {});
  }, []);

  const handleSaveGoogleOAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingGoogle(true);
    try {
      const endpoint = workspaceId
        ? `/api/workspaces/${workspaceId}/settings/google-oauth`
        : "/api/settings/google-oauth";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientId: googleClientId,
          clientSecret: googleClientSecret,
        }),
      });
      const data = (await res.json()) as any;
      if (!res.ok) throw new Error(data.error || "Failed to save Google OAuth settings.");
      if (data.hasSecret) setGoogleHasSecret(true);
      setGoogleClientSecret("");
      addToast({
        type: "success",
        title: "Google OAuth Saved",
        description: "Credentials active for Google Gmail, Calendar, and Drive.",
      });
    } catch (err: any) {
      addToast({ type: "error", title: "Save Failed", description: err.message });
    } finally {
      setSavingGoogle(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      {/* Profile Card */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "14px",
          padding: "16px",
          background: "rgba(255, 255, 255, 0.03)",
          border: "1px solid rgba(255, 255, 255, 0.07)",
          borderRadius: "12px",
        }}
      >
        <div
          style={{
            width: "44px",
            height: "44px",
            borderRadius: "50%",
            background: "linear-gradient(135deg, rgba(118, 183, 206, 0.25), rgba(80, 120, 200, 0.35))",
            border: "1.5px solid rgba(118, 183, 206, 0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontWeight: 700,
            fontSize: "18px",
            color: "#e2f1f8",
          }}
        >
          {userName(user).slice(0, 1).toUpperCase()}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <h3 style={{ margin: 0, fontSize: "15px", fontWeight: 600, color: "#fff" }}>
              {userName(user)}
            </h3>
            <span
              style={{
                fontSize: "10px",
                padding: "2px 6px",
                borderRadius: "4px",
                background: "rgba(118, 183, 206, 0.15)",
                color: "#76b7ce",
                fontWeight: 600,
              }}
            >
              ACTIVE
            </span>
          </div>
          <span style={{ fontSize: "12px", color: "rgba(255, 255, 255, 0.55)", display: "block", overflow: "hidden", textOverflow: "ellipsis" }}>
            {user.email}
          </span>
        </div>
      </div>

      {/* Quick Workspace Navigation */}
      {workspaceId && (
        <div>
          <span style={{ fontSize: "11px", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em", color: "rgba(255, 255, 255, 0.45)", display: "block", marginBottom: "8px" }}>
            Workspace Control Hub
          </span>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
            <button
              type="button"
              onClick={() => router.push(`/app/w/${workspaceId}/settings`)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "10px 12px",
                background: "rgba(255, 255, 255, 0.03)",
                border: "1px solid rgba(255, 255, 255, 0.08)",
                borderRadius: "8px",
                color: "#ddd",
                fontSize: "12px",
                cursor: "pointer",
                textAlign: "left",
              }}
            >
              <Settings size={14} style={{ color: "#76b7ce" }} />
              <span>Full Settings</span>
            </button>
            <button
              type="button"
              onClick={() => router.push(`/app/w/${workspaceId}/ai`)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "10px 12px",
                background: "rgba(255, 255, 255, 0.03)",
                border: "1px solid rgba(255, 255, 255, 0.08)",
                borderRadius: "8px",
                color: "#ddd",
                fontSize: "12px",
                cursor: "pointer",
                textAlign: "left",
              }}
            >
              <Cpu size={14} style={{ color: "#00E5FF" }} />
              <span>AI Models</span>
            </button>
            <button
              type="button"
              onClick={() => router.push(`/app/w/${workspaceId}/connections`)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "10px 12px",
                background: "rgba(255, 255, 255, 0.03)",
                border: "1px solid rgba(255, 255, 255, 0.08)",
                borderRadius: "8px",
                color: "#ddd",
                fontSize: "12px",
                cursor: "pointer",
                textAlign: "left",
              }}
            >
              <Plug size={14} style={{ color: "#69F0AE" }} />
              <span>Plugins</span>
            </button>
            <button
              type="button"
              onClick={() => router.push(`/app/w/${workspaceId}/workforce`)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "10px 12px",
                background: "rgba(255, 255, 255, 0.03)",
                border: "1px solid rgba(255, 255, 255, 0.08)",
                borderRadius: "8px",
                color: "#ddd",
                fontSize: "12px",
                cursor: "pointer",
                textAlign: "left",
              }}
            >
              <Bot size={14} style={{ color: "#FFAB40" }} />
              <span>Workforce</span>
            </button>
          </div>
        </div>
      )}

      {/* Google OAuth 2.0 Credentials Card */}
      <div
        style={{
          padding: "16px",
          background: "rgba(66, 133, 244, 0.04)",
          border: "1px solid rgba(66, 133, 244, 0.2)",
          borderRadius: "12px",
          display: "flex",
          flexDirection: "column",
          gap: "12px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <div
              style={{
                width: "26px",
                height: "26px",
                borderRadius: "6px",
                background: "rgba(66, 133, 244, 0.15)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#4285F4",
              }}
            >
              <Key size={14} />
            </div>
            <div>
              <h4 style={{ margin: 0, fontSize: "13px", fontWeight: 600, color: "#fff" }}>
                Google OAuth & Services
              </h4>
              <span style={{ fontSize: "10.5px", color: "rgba(255, 255, 255, 0.5)" }}>
                Gmail · Calendar · Drive
              </span>
            </div>
          </div>
          <span
            style={{
              fontSize: "10px",
              fontWeight: 600,
              padding: "2px 8px",
              borderRadius: "999px",
              background: googleClientId && googleHasSecret ? "rgba(105, 240, 174, 0.15)" : "rgba(255, 171, 64, 0.15)",
              color: googleClientId && googleHasSecret ? "#69F0AE" : "#FFAB40",
              border: googleClientId && googleHasSecret ? "1px solid rgba(105, 240, 174, 0.3)" : "1px solid rgba(255, 171, 64, 0.3)",
            }}
          >
            {googleClientId && googleHasSecret ? "Configured" : "Setup Required"}
          </span>
        </div>

        <p style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.6)", margin: 0, lineHeight: 1.5 }}>
          Required to connect Google Workspace tools. Changes are saved to runtime environment and persisted in <code>.env</code>.
        </p>

        <form onSubmit={handleSaveGoogleOAuth} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <div>
            <NexusInput
              id="ctx-google-client-id"
              label="Google Client ID"
              type="text"
              value={googleClientId}
              onChange={e => setGoogleClientId(e.target.value)}
              placeholder="YOUR_CLIENT_ID.apps.googleusercontent.com"
              disabled={savingGoogle}
            />
          </div>

          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "4px" }}>
              <label style={{ fontSize: "11px", fontWeight: 500, color: "rgba(255, 255, 255, 0.7)" }}>
                Google Client Secret {googleHasSecret && !googleClientSecret && <span style={{ color: "#69F0AE" }}>• Saved</span>}
              </label>
              <button
                type="button"
                onClick={() => setShowSecret(!showSecret)}
                style={{ background: "transparent", border: "none", color: "#76b7ce", fontSize: "10px", cursor: "pointer", display: "flex", alignItems: "center", gap: "3px" }}
              >
                {showSecret ? <EyeOff size={11} /> : <Eye size={11} />}
                <span>{showSecret ? "Hide" : "Show"}</span>
              </button>
            </div>
            <NexusInput
              id="ctx-google-client-secret"
              type={showSecret ? "text" : "password"}
              value={googleClientSecret}
              onChange={e => setGoogleClientSecret(e.target.value)}
              placeholder={googleHasSecret ? "•••••••••••••••••••••••• (saved)" : "GOCSPX-YOUR_CLIENT_SECRET"}
              disabled={savingGoogle}
            />
          </div>

          {/* Copy Redirect URI */}
          <div
            style={{
              background: "rgba(0, 0, 0, 0.35)",
              border: "1px solid rgba(255, 255, 255, 0.08)",
              borderRadius: "6px",
              padding: "8px 10px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "3px" }}>
              <span style={{ fontSize: "9.5px", fontWeight: 600, color: "rgba(255, 255, 255, 0.5)", textTransform: "uppercase" }}>
                Authorized Redirect URI
              </span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText("http://localhost:3000/api/connectors/oauth/callback");
                  setCopiedRedirect(true);
                  setTimeout(() => setCopiedRedirect(false), 2000);
                }}
                style={{
                  background: "transparent",
                  border: "none",
                  color: copiedRedirect ? "#69F0AE" : "#76b7ce",
                  fontSize: "10px",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: "3px",
                }}
              >
                {copiedRedirect ? <Check size={11} /> : <Copy size={11} />}
                <span>{copiedRedirect ? "Copied" : "Copy"}</span>
              </button>
            </div>
            <code style={{ fontSize: "10px", color: "#00E5FF", fontFamily: "monospace", display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              http://localhost:3000/api/connectors/oauth/callback
            </code>
          </div>

          <div style={{ marginTop: "4px" }}>
            <NexusButton type="submit" variant="primary" size="sm" loading={savingGoogle} style={{ width: "100%" }}>
              Save Google Credentials
            </NexusButton>
          </div>
        </form>
      </div>

      {/* Preferences Info */}
      <div
        style={{
          padding: "14px",
          background: "rgba(255, 255, 255, 0.02)",
          border: "1px solid rgba(255, 255, 255, 0.06)",
          borderRadius: "10px",
        }}
      >
        <span style={{ fontSize: "10.5px", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em", color: "rgba(255, 255, 255, 0.4)", display: "block", marginBottom: "8px" }}>
          Environment Preferences
        </span>
        <dl className="decision-details" style={{ margin: 0 }}>
          <div>
            <dt>Time zone</dt>
            <dd>{user.settings.timezone}</dd>
          </div>
          <div>
            <dt>Currency</dt>
            <dd>{user.settings.currency}</dd>
          </div>
          <div>
            <dt>Locale</dt>
            <dd>{user.settings.locale}</dd>
          </div>
        </dl>
      </div>

      {/* Links & Signout */}
      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        <div className="account-panel-links">
          <Link href="/app/profile">Edit profile</Link>
          <Link href="/app/settings">Account preferences</Link>
        </div>

        {error && <p role="alert" style={{ color: "#ff5252", fontSize: "12px", margin: 0 }}>{error}</p>}

        <NexusButton
          variant="danger"
          size="sm"
          onClick={() => {
            void logout().catch(e => setError(e.message));
          }}
          style={{ width: "100%" }}
        >
          Sign out
        </NexusButton>
      </div>
    </div>
  );
}

function MemoryView() {
  const workspaceId = useNexus(s => s.workspaceId);
  const realWs = useNexus(s => s.workspaces);
  const currentWs = realWs.find(w => w.id === workspaceId);

  return (
    <div style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "16px" }}>
      <div style={{ background: "rgba(224, 64, 251, 0.08)", border: "1px solid rgba(224, 64, 251, 0.3)", borderRadius: "10px", padding: "14px" }}>
        <div style={{ fontSize: "11px", fontWeight: 700, color: "#E040FB", display: "flex", alignItems: "center", gap: "6px" }}>
          <Database size={13} /> SECOND BRAIN & TENANCY MEMORY MESH
        </div>
        <div style={{ fontSize: "13px", fontWeight: 600, color: "#f0ebfa", marginTop: "4px" }}>
          Workspace: {currentWs?.name || "Active Workspace"}
        </div>
        <p style={{ fontSize: "11.5px", color: "var(--muted)", margin: "6px 0 0", lineHeight: "1.5" }}>
          Context, past decisions, user preferences, and business entity facts are indexed in your private memory mesh and injected into all 51 agent reasoning loops.
        </p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
        <div style={{ padding: "10px 12px", background: "rgba(10, 14, 24, 0.6)", border: "1px solid rgba(255, 255, 255, 0.08)", borderRadius: "8px" }}>
          <div style={{ fontSize: "10px", color: "var(--muted)", textTransform: "uppercase" }}>Retention Isolation</div>
          <div style={{ fontSize: "12px", color: "#69F0AE", fontWeight: 600, marginTop: "2px" }}>Tenant Encrypted</div>
        </div>
        <div style={{ padding: "10px 12px", background: "rgba(10, 14, 24, 0.6)", border: "1px solid rgba(255, 255, 255, 0.08)", borderRadius: "8px" }}>
          <div style={{ fontSize: "10px", color: "var(--muted)", textTransform: "uppercase" }}>Workforce Access</div>
          <div style={{ fontSize: "12px", color: "#00E5FF", fontWeight: 600, marginTop: "2px" }}>51 Nodes Synced</div>
        </div>
      </div>

      <div style={{ background: "rgba(10, 14, 24, 0.6)", border: "1px solid rgba(255, 255, 255, 0.08)", borderRadius: "10px", padding: "14px" }}>
        <div style={{ fontSize: "12px", fontWeight: 600, color: "#f0ebfa", marginBottom: "8px" }}>
          Active Memory Mesh Capabilities
        </div>
        <ul style={{ margin: 0, paddingLeft: "16px", fontSize: "11.5px", color: "#d5c9e2", lineHeight: "1.7" }}>
          <li><strong>Entity & Context Tracking:</strong> Maintains long-term recollection of clients, products, and tech stack.</li>
          <li><strong>Autonomous Recall:</strong> Workers dynamically query past execution learnings before proposing new actions.</li>
          <li><strong>Cryptographic Isolation:</strong> Zero cross-workspace leakage; memories never leave your tenant boundary.</li>
        </ul>
      </div>

      {workspaceId && (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          <Link
            href={`/app/w/${workspaceId}/second-brain`}
            style={{
              padding: "10px 16px",
              borderRadius: "8px",
              background: "linear-gradient(135deg, rgba(0, 229, 255, 0.16) 0%, rgba(224, 64, 251, 0.16) 100%)",
              border: "1px solid rgba(0, 229, 255, 0.4)",
              color: "#00E5FF",
              fontSize: "12px",
              fontWeight: 600,
              textDecoration: "none",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
              boxShadow: "0 0 16px rgba(0, 229, 255, 0.15)",
            }}
          >
            <Database size={13} />
            <span>Launch Second Brain Knowledge Studio</span>
            <ExternalLink size={13} />
          </Link>
          <Link
            href={`/app/w/${workspaceId}/ai`}
            style={{
              padding: "8px 12px",
              borderRadius: "6px",
              background: "rgba(255, 255, 255, 0.04)",
              border: "1px solid rgba(255, 255, 255, 0.08)",
              color: "var(--muted)",
              fontSize: "11px",
              textDecoration: "none",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "6px",
            }}
          >
            <span>Configure AI Providers & Memory Retention</span>
          </Link>
        </div>
      )}
    </div>
  );
}

export default function ContextPanel() {
  const panel = useNexus(s => s.panel);
  const selectedId = useNexus(s => s.selectedId);
  const workspaceId = useNexus(s => s.workspaceId);

  const realWs = useNexus(s => s.workspaces);
  const realWorkforce = useNexus(s => s.workforce);
  if (!panel) return null;
  if (panel === "approvals") return <SpatialApproval />;

  const currentWs = realWs.find(w => w.id === workspaceId);
  const currentAgent = realWorkforce.find(a => a.id === selectedId || a.agentKey === selectedId);

  const titles: Record<string, string> = {
    agent: currentAgent ? currentAgent.displayName || currentAgent.name : "Agent",
    approvals: "Decision Center",
    connections: "Integration Hub",
    integrations: "Integration Hub",
    activity: "Activity",
    settings: "Preferences",
    result: "NexusBot Live Execution",
    workforce: "AI Workforce",
    memory: "Second Brain & Tenancy Memory",
  };

  const eyebrows: Record<string, string> = {
    agent: currentWs?.name ?? "WORKFORCE",
    approvals: "APPROVALS",
    connections: "INTEGRATION GATEWAY",
    integrations: "INTEGRATION GATEWAY",
    activity: "EXECUTION TRAIL",
    settings: "PREFERENCES",
    result: "NEXUSBOT RUNTIME",
    workforce: "DEPLOYED AGENTS",
    memory: "KNOWLEDGE MESH",
  };

  return (
    <Layer
      title={titles[panel] || "Context"}
      eyebrow={eyebrows[panel] || "NEXUS"}
      onClose={() => useNexus.setState({ panel: null, selectedId: null })}
    >
      {panel === "agent" ? (
        <AgentView key={selectedId} />
      ) : panel === "connections" || panel === "integrations" ? (
        <ConnectionsView key={selectedId} />
      ) : panel === "activity" ? (
        <ActivityView />
      ) : panel === "workforce" ? (
        <WorkforceView />
      ) : panel === "memory" ? (
        <MemoryView />
      ) : panel === "settings" ? (
        <SettingsView />
      ) : (
        <NexusBotExecutionPanel onClose={() => useNexus.setState({ panel: null, selectedId: null })} />
      )}
    </Layer>
  );
}

