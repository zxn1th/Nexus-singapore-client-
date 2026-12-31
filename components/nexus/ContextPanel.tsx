"use client";

import { errorMessage } from "@/lib/error-message";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  Bot,
  Cpu,
  Database,
  ExternalLink,
  FileText,
  FolderGit2,
  Globe,
  Key,
  Layers3,
  LockKeyhole,
  MessageSquare,
  Pause,
  Play,
  Plug,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  Settings,
} from "lucide-react";
import { NexusButton } from "@/components/nexus/ui";
import { useNexus } from "@/lib/nexus/store";
import { Control, Layer, NexusMark } from "./Primitives";
import Link from "next/link";
import { useAuth } from "@/components/auth/AuthProvider";
import { userName } from "@/lib/auth/types";
import SpatialApproval from "./SpatialApproval";
import NexusBotExecutionPanel from "./NexusBotExecutionPanel";
import { dedupeConnectionsByAccount } from "@/lib/nexus/connectors/connection-dedupe";

interface ListedConnection {
  id: string;
  connectorKey: string;
  connectorName: string;
  displayName: string | null;
  accountIdentifier?: string | null;
  category: string;
  toolKeys?: string[];
  tools?: unknown[];
}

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
  const [connectorResult, setConnectorResult] = useState<{ key: string; connections: ListedConnection[] } | null>(null);

  const agent = realWorkforce.find(a => a.id === selectedId || a.agentKey === selectedId);

  const agentId = agent?.id;
  const connectorKey = `${workspaceId}/${agentId}`;
  const currentConnections = connectorResult?.key === connectorKey ? connectorResult.connections : null;
  const workspaceConnectors = currentConnections || [];
  const loadingConnectors = Boolean(workspaceId && agentId && !currentConnections);

  useEffect(() => {
    if (!workspaceId || !agentId) return;
    const controller = new AbortController();
    const { signal } = controller;
    fetch(`/api/workspaces/${workspaceId}/deployments/${agentId}/connector-access`, { signal })
      .then(res => (res.ok ? res.json() : {}))
      .then((data: { connections?: ListedConnection[] }) => {
        if (!signal.aborted) setConnectorResult({ key: connectorKey, connections: data.connections || [] });
      })
      .catch(() => {
        if (!signal.aborted) setConnectorResult({ key: connectorKey, connections: [] });
      });
    return () => controller.abort();
  }, [workspaceId, agentId, connectorKey]);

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
    } catch (e) {
      setActionError(errorMessage(e, "Failed to update deployment"));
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
    } catch (e) {
      setActionError(errorMessage(e, "Failed to retire agent"));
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
  const [connectorResult, setConnectorResult] = useState<{ workspaceId: string; connections: ListedConnection[] } | null>(null);
  const connections = connectorResult?.workspaceId === workspaceId ? connectorResult.connections : [];
  const loading = Boolean(workspaceId && connectorResult?.workspaceId !== workspaceId);

  useEffect(() => {
    if (!workspaceId) return;
    const controller = new AbortController();
    const { signal } = controller;
    fetch(`/api/workspaces/${workspaceId}/connectors`, { signal })
      .then(res => (res.ok ? res.json() : {}))
      .then((data: { connections?: ListedConnection[] }) => {
        if (!signal.aborted) setConnectorResult({ workspaceId, connections: dedupeConnectionsByAccount(data.connections || []) });
      })
      .catch(() => {
        if (!signal.aborted) setConnectorResult({ workspaceId, connections: [] });
      });
    return () => controller.abort();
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

function SettingsView() {
  const { user, logout } = useAuth();
  const workspaceId = useNexus(s => s.workspaceId);
  const router = useRouter();
  const [error, setError] = useState("");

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

      {user.isAdmin && (
        <Link href="/app/settings#google-connections" className="control secondary">
          <Key size={16} /> Google server credentials
        </Link>
      )}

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

