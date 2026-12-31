"use client";

import styles from "./workforce.module.css";
import { errorMessage } from "@/lib/error-message";
import { useEffect, useState } from "react";
import { productProfile, isCoreEssentialAgent } from "@/lib/nexus/product-profile";
import Link from "next/link";
import {
  ArrowRight,
  Bot,
  Check,
  ChevronRight,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Zap,
} from "lucide-react";
import type { AgentDeploymentViewModel } from "@/lib/workspaces/agent-types";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import TaskNextStep from "@/components/nexus/TaskNextStep";
import { NexusMark } from "@/components/nexus/Primitives";
import WorkspaceSubpageHeader from "@/components/nexus/WorkspaceSubpageHeader";
import { useNexus } from "@/lib/nexus/store";
import {
  NexusButton,
  NexusConfirmDialog,
  useNexusToast,
} from "@/components/nexus/ui";
import { getAgentTestConfig } from "@/lib/workspaces/agent-test-queries.data";

const TASK_LIMIT = 2000;
const TABS = ["Testing", "Workflows", "Overview", "Intelligence", "Plugins", "Memory", "Runs", "Settings", "Advanced"] as const;
type TabType = (typeof TABS)[number];

type AgentConfiguration = Record<string, unknown> & {
  temperature: number;
  autonomousBoundary: string;
  enableMemoryMesh: boolean;
};

type AgentConnection = {
  id: string;
  connectorName: string;
  displayName: string | null;
  accountIdentifier: string | null;
  toolKeys: string[];
};

type AgentRunSummary = {
  id: string;
  input: string;
  status: string;
  summary: string | null;
  model: string | null;
  tokenUsage: number | null;
  data: unknown;
  createdAt: string;
  tools: { id: string; toolKey: string; status: string }[];
};

function initialConfiguration(value: AgentDeploymentViewModel["configuration"]): AgentConfiguration {
  return {
    ...value,
    temperature: typeof value?.temperature === "number" ? value.temperature : 0.2,
    autonomousBoundary: typeof value?.autonomousBoundary === "string" ? value.autonomousBoundary : "autonomous",
    enableMemoryMesh: value?.enableMemoryMesh !== false,
  };
}

function runContent(value: unknown) {
  try {
    const data: unknown = typeof value === "string" ? JSON.parse(value) : value;
    if (!data || typeof data !== "object") return "";
    const content = "content" in data ? data.content : undefined;
    const summary = "summary" in data ? data.summary : undefined;
    return typeof content === "string" && content ? content : typeof summary === "string" ? summary : "";
  } catch {
    return "";
  }
}


export default function WorkspaceWorkforceClient({
  workspace,
  initialDeployments,
  initialDeploymentId,
}: {
  initialDeploymentId?: string;
  workspace: WorkspaceViewModel;
  initialDeployments: AgentDeploymentViewModel[];
  currentUserId: string;
}) {
  const { addToast } = useNexusToast();
  const [deployments, setDeployments] = useState(initialDeployments);
  const requested = initialDeployments.find(agent => agent.id === initialDeploymentId);
  const [showAll, setShowAll] = useState(productProfile() !== "core" || Boolean(requested && !isCoreEssentialAgent(requested.agentKey)));
  const essentials = deployments.filter(d => isCoreEssentialAgent(d.agentKey));
  const visibleDeployments = showAll || essentials.length === 0 ? deployments : essentials;
  const canManage = workspace.role === "OWNER" || workspace.role === "ADMIN";
  const [selectedId, setSelectedId] = useState<string>(requested?.id || visibleDeployments[0]?.id || "");
  const [activeTab, setActiveTab] = useState<TabType>("Testing");
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [retireTarget, setRetireTarget] = useState<AgentDeploymentViewModel | null>(null);

  // Agent Settings Configuration State
  const [configDraft, setConfigDraft] = useState<{ agentId: string; values: AgentConfiguration } | null>(null);
  const [savingAgentConfig, setSavingAgentConfig] = useState(false);
  const [agentConfigSuccess, setAgentConfigSuccess] = useState(false);

  // Live Test Console State
  const [testPrompt, setTestPrompt] = useState("");
  const [testingAgent, setTestingAgent] = useState(false);
  const [agentTest, setAgentTest] = useState<{
    agentId: string;
    success: boolean;
    status: string;
    summary: string;
    content: string;
    latencyMs?: number;
    needsMoreInformation?: boolean;
    questions?: string[];
  } | null>(null);

  const [connectorResult, setConnectorResult] = useState<{ agentId: string; connections: AgentConnection[]; failed?: boolean } | null>(null);
  const [runsResult, setRunsResult] = useState<{ agentId: string; revision: number; runs: AgentRunSummary[]; failed?: boolean } | null>(null);
  const [runsRevision, setRunsRevision] = useState(0);
  const setWorkforce = useNexus(s => s.setWorkforce);

  const selectedAgent = visibleDeployments.find(d => d.id === selectedId) || visibleDeployments[0];
  const agentId = selectedAgent?.id ?? "";
  const agentConfigInputs = configDraft?.agentId === agentId ? configDraft.values : initialConfiguration(selectedAgent?.configuration ?? null);
  const savedSettings = initialConfiguration(selectedAgent?.configuration ?? null);
  const testResult = agentTest?.agentId === agentId ? agentTest : null;
  const connectors = connectorResult?.agentId === agentId ? connectorResult.connections : [];
  const loadingConnectors = Boolean(agentId && connectorResult?.agentId !== agentId);
  const runs = runsResult?.agentId === agentId ? runsResult.runs : [];
  const loadingRuns = Boolean(agentId && (runsResult?.agentId !== agentId || runsResult.revision !== runsRevision));

  const setAgentConfigInputs = (update: (inputs: AgentConfiguration) => AgentConfiguration) => {
    setAgentConfigSuccess(false);
    setConfigDraft(previous => ({
      agentId,
      values: update(previous?.agentId === agentId ? previous.values : agentConfigInputs),
    }));
  };

  const fetchRuns = () => setRunsRevision(revision => revision + 1);

  useEffect(() => {
    if (!agentId || activeTab !== "Runs") return;
    const controller = new AbortController();
    const { signal } = controller;
    fetch(`/api/workspaces/${workspace.id}/deployments/${agentId}/runs`, { signal })
      .then(async res => {
        if (!res.ok) throw new Error("Could not fetch runs");
        const data = await res.json() as { runs?: AgentRunSummary[] };
        if (!Array.isArray(data.runs)) throw new Error("Invalid runs");
        if (!signal.aborted) setRunsResult({ agentId, revision: runsRevision, runs: data.runs || [] });
      })
      .catch(() => {
        if (!signal.aborted) setRunsResult({ agentId, revision: runsRevision, runs: [], failed: true });
      });
    return () => controller.abort();
  }, [workspace.id, agentId, runsRevision, activeTab]);

  useEffect(() => {
    if (!agentId || activeTab !== "Plugins") return;
    const controller = new AbortController();
    const { signal } = controller;
    fetch(`/api/workspaces/${workspace.id}/deployments/${agentId}/connector-access`, { signal })
      .then(async res => {
        if (!res.ok) throw new Error("Could not fetch connections");
        const data = await res.json() as { connections?: AgentConnection[] };
        if (!Array.isArray(data.connections)) throw new Error("Invalid connections");
        if (!signal.aborted) setConnectorResult({ agentId, connections: data.connections || [] });
      })
      .catch(() => {
        if (!signal.aborted) setConnectorResult({ agentId, connections: [], failed: true });
      });

    return () => controller.abort();
  }, [workspace.id, agentId, activeTab]);

  const handleSaveAgentConfig = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedAgent || !canManage) return;
    setSavingAgentConfig(true);
    setAgentConfigSuccess(false);
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/deployments/${selectedAgent.id}/configure`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: selectedAgent.displayName,
          configuration: agentConfigInputs,
        }),
      });
      const data: { error?: string } = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update configuration");
      setConfigDraft(null);
      setAgentConfigSuccess(true);
      addToast({
        title: "Agent Settings Saved",
        description: `Operational parameters updated for ${selectedAgent.displayName || selectedAgent.name}.`,
        type: "success",
      });
      await refreshDeployments();
    } catch (err) {
      addToast({ title: "Configuration Failed", description: errorMessage(err), type: "error" });
    } finally {
      setSavingAgentConfig(false);
    }
  };

  const refreshDeployments = async () => {
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/workforce`);
      if (!res.ok) throw Error("Refresh failed");
      const { deployments: updated } = (await res.json()) as { deployments?: AgentDeploymentViewModel[] };
      if (!Array.isArray(updated)) throw Error("Invalid workforce data");
      setDeployments(updated);
      if (useNexus.getState().workspaceId === workspace.id) setWorkforce(updated);
      if (!updated.some(d => d.id === agentId)) {
        setSelectedId(updated[0]?.id ?? "");
        setTestPrompt("");
        setAgentConfigSuccess(false);
      }
    } catch {
      addToast({ type: "warning", title: "Couldn’t refresh agents", description: "Reload this page to see the latest status." });
    }
  };

  const handleTogglePause = async (deployment: AgentDeploymentViewModel) => {
    setLoadingId(deployment.id);
    const isPaused = deployment.status === "PAUSED";
    const endpoint = isPaused
      ? `/api/workspaces/${workspace.id}/deployments/${deployment.id}/resume`
      : `/api/workspaces/${workspace.id}/deployments/${deployment.id}/pause`;

    try {
      const res = await fetch(endpoint, { method: "POST" });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || "Failed to update deployment state");
      }
      addToast({
        title: isPaused ? "Agent resumed" : "Agent paused",
        description: `${deployment.displayName || deployment.name} is now ${isPaused ? "active" : "paused"}.`,
        type: "success",
      });
      await refreshDeployments();
    } catch (e) {
      addToast({ title: "Operation Failed", description: errorMessage(e), type: "error" });
    } finally {
      setLoadingId(null);
    }
  };

  const handleConfirmRetire = async () => {
    if (!retireTarget) return;
    setLoadingId(retireTarget.id);
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/deployments/${retireTarget.id}/retire`, {
        method: "POST",
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || "Failed to retire agent");
      }
      addToast({
        title: "Agent Retired",
        description: "Agent deployment removed from active operational topology.",
        type: "info",
      });
      setRetireTarget(null);
      await refreshDeployments();
    } catch (e) {
      addToast({ title: "Retire Failed", description: errorMessage(e), type: "error" });
    } finally {
      setLoadingId(null);
    }
  };

  const handleRunTest = async (overridePrompt?: string) => {
    if (!selectedAgent || selectedAgent.status === "PAUSED" || testingAgent) return;
    const promptToSend = (overridePrompt || testPrompt).trim();
    if (!promptToSend) return;
    if (promptToSend.length > TASK_LIMIT) {
      addToast({ title: "Task too long", description: `Use at most ${TASK_LIMIT} characters.`, type: "warning" });
      return;
    }

    if (activeTab === "Overview") setActiveTab("Testing");
    setTestingAgent(true);
    setAgentTest(null);

    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/deployments/${selectedAgent.id}/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: promptToSend }),
      });

      const data = (await res.json()) as {
        success?: boolean;
        status?: string;
        summary?: string;
        content?: string;
        latencyMs?: number;
        needsMoreInformation?: boolean;
        questions?: string[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Worker test execution failed");
      }

      if (!data.status) throw new Error("The worker did not return a task status.");
      const success = data.status === "COMPLETED" && data.success === true;
      setAgentTest({
        agentId,
        success,
        status: data.status,
        summary: data.summary || data.status.replaceAll("_", " "),
        content: data.content || "",
        latencyMs: data.latencyMs,
        needsMoreInformation: data.needsMoreInformation,
        questions: data.questions,
      });
      addToast({
        title: success ? "Task completed" : data.status.replaceAll("_", " "),
        description: success ? `Delivered in ${data.latencyMs || 0}ms` : data.summary || "Review the task result.",
        type: success ? "success" : "warning",
      });
    } catch (err) {
      setAgentTest({
        agentId,
        success: false,
        status: "FAILED",
        summary: "Execution Failed",
        content: errorMessage(err, "Failed to contact worker runtime."),
      });
      addToast({ title: "Test Failed", description: errorMessage(err), type: "error" });
    } finally {
      setTestingAgent(false);
      void fetchRuns();
    }
  };

  const accentColor = "#76e0cc";
  const paused = selectedAgent?.status === "PAUSED";

  function chooseAgent(id: string) {
    if (id === agentId) return;
    setSelectedId(id);
    setAgentConfigSuccess(false);
    setConfigDraft(null);
    setAgentTest(null);
    setTestPrompt("");
  }

  return (
    <div className="workspace-subpage-shell">
      {/* Sticky Top Header Navigation */}
      <WorkspaceSubpageHeader workspace={workspace} activeTab="workforce" />

      {deployments.length === 0 ? (
        <div className="workspace-subpage-container" style={{ padding: "40px 24px", overflowY: "auto" }}>
          <div className="workforce-empty-hero">
            <div className="empty-neural-orb">
              <NexusMark size={36} />
            </div>
            <h1 className="empty-hero-title">Choose your first agent</h1>
            <p className="empty-hero-desc">
              Browse the catalogue to see which agents can help {workspace.name}.
            </p>
            <Link
              href={`/app/w/${workspace.id}/workforce/catalogue`}
              className="subpage-3d-button"
              style={{ display: "inline-flex", padding: "10px 22px", fontSize: "14px" }}
            >
              <Sparkles size={16} />
              <span>Explore Agent Catalogue</span>
              <ChevronRight size={14} />
            </Link>
          </div>
        </div>
      ) : (
        <main className={styles.layout}>
          <aside className={styles.roster} aria-label="Deployed agents">
            <div
              style={{
                padding: "16px",
                borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <div>
                <div style={{ fontSize: "12px", fontWeight: 700, color: "var(--energy)", letterSpacing: "0.06em" }}>
                  AI Workforce ({visibleDeployments.length}{visibleDeployments.length !== deployments.length ? `/${deployments.length}` : ""})
                </div>
                <div style={{ fontSize: "12px", color: "var(--muted)" }}>Deployed agents</div>
                  {productProfile() === "core" && essentials.length > 0 && essentials.length !== deployments.length && <button type="button" onClick={() => {
                    if (showAll && !essentials.some(d => d.id === selectedId)) chooseAgent(essentials[0].id);
                    setShowAll(!showAll);
                  }} style={{ color: "var(--energy)", background: "transparent", border: 0, padding: "5px 0", cursor: "pointer", fontSize: "12px" }}>{showAll ? "Show essentials" : `Show all ${deployments.length} agents`}</button>}
              </div>
              <Link
                href={`/app/w/${workspace.id}/workforce/catalogue`}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "4px",
                  padding: "5px 10px",
                  borderRadius: "6px",
                  background: "rgba(118, 224, 204, 0.12)",
                  border: "1px solid rgba(118, 224, 204, 0.3)",
                  color: "var(--energy)",
                  fontSize: "12px",
                  fontWeight: 600,
                  textDecoration: "none",
                }}
              >
                <Plus size={12} /> Deploy
              </Link>
            </div>

            <select
              className={styles.picker}
              aria-label="Choose an agent"
              value={agentId}
              disabled={savingAgentConfig}
              onChange={event => chooseAgent(event.target.value)}
            >
              {visibleDeployments.map(d => (
                <option key={d.id} value={d.id}>
                  {d.displayName || d.name}{d.status === "PAUSED" ? " · Paused" : ""}
                </option>
              ))}
            </select>
            <div className={styles.list}>
              {visibleDeployments.map(d => {
                const isSelected = d.id === agentId;
                const isPaused = d.status === "PAUSED";
                const color = "#76e0cc";
                const agentName = d.displayName || d.name;

                return (
                  <button
                    key={d.id}
                    aria-pressed={isSelected}
                    disabled={savingAgentConfig}
                    onClick={() => chooseAgent(d.id)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "12px",
                      padding: "10px 12px",
                      borderRadius: "9px",
                      textAlign: "left",
                      border: isSelected
                        ? `1px solid ${color}88`
                        : "1px solid rgba(255, 255, 255, 0.05)",
                      background: isSelected
                        ? `linear-gradient(135deg, ${color}15, var(--surface))`
                        : "transparent",
                      boxShadow: isSelected ? `0 0 16px ${color}22` : "none",
                      cursor: "pointer",
                      transition: "all 0.15s ease",
                      width: "100%",
                    }}
                  >
                    <div
                      style={{
                        width: "32px",
                        height: "32px",
                        borderRadius: "8px",
                        background: `${color}18`,
                        border: `1px solid ${color}44`,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        color,
                        flexShrink: 0,
                      }}
                    >
                      <Bot size={17} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                        <span style={{ fontSize: "14px", fontWeight: 600, color: "var(--text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {agentName}
                        </span>
                        <span
                          style={{
                            width: "6px",
                            height: "6px",
                            borderRadius: "50%",
                            background: isPaused ? "#f06292" : "var(--energy)",
                            boxShadow: isPaused ? "0 0 6px #f06292" : "0 0 6px var(--energy)",
                          }}
                        />
                      </div>
                      <div style={{ fontSize: "12px", color: "var(--muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginTop: "2px" }}>
                        {d.category} · {isPaused ? "Paused" : "Ready"}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>
          <section aria-label="Agent details" className={styles.details}>
            {selectedAgent ? (
              <>
                <div className={styles.banner}
                  style={{
                    padding: "20px 24px",
                    borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    background: `linear-gradient(90deg, ${accentColor}12, transparent 60%)`,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
                    <div
                      style={{
                        width: "48px",
                        height: "48px",
                        borderRadius: "12px",
                        background: `${accentColor}18`,
                        border: `1px solid ${accentColor}44`,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        color: accentColor,
                        boxShadow: `0 0 20px ${accentColor}25`,
                      }}
                    >
                      <NexusMark size={28} />
                    </div>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                        <h1 style={{ fontSize: "22px", fontWeight: 700, color: "var(--text)", margin: 0 }}>
                          {selectedAgent.displayName || selectedAgent.name}
                        </h1>
                        <span
                          style={{
                            fontSize: "10px",
                            fontWeight: 700,
                            padding: "2px 8px",
                            borderRadius: "999px",
                            background: selectedAgent.status === "PAUSED" ? "rgba(240, 98, 146, 0.15)" : "rgba(118, 224, 204, 0.15)",
                            color: selectedAgent.status === "PAUSED" ? "#f06292" : "var(--energy)",
                            border: selectedAgent.status === "PAUSED" ? "1px solid rgba(240, 98, 146, 0.3)" : "1px solid rgba(118, 224, 204, 0.35)",
                          }}
                        >
                          {selectedAgent.status === "PAUSED" ? "PAUSED" : "ACTIVE"}
                        </span>
                      </div>
                      <p style={{ fontSize: "12px", color: "var(--muted)", margin: "4px 0 0" }}>
                        {selectedAgent.role}
                      </p>
                    </div>
                  </div>

                  {canManage && <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <NexusButton
                      variant={selectedAgent.status === "PAUSED" ? "primary" : "secondary"}
                      size="sm"
                      disabled={loadingId === selectedAgent.id}
                      onClick={() => handleTogglePause(selectedAgent)}
                    >
                      {selectedAgent.status === "PAUSED" ? <Play size={13} /> : <Pause size={13} />}
                      <span>{selectedAgent.status === "PAUSED" ? "Resume" : "Pause"}</span>
                    </NexusButton>

                    <NexusButton
                      variant="ghost"
                      size="sm"
                      aria-label="Retire agent"
                      onClick={() => setRetireTarget(selectedAgent)}
                      style={{ color: "#fca5a5" }}
                    >
                      <Trash2 size={13} />
                    </NexusButton>
                  </div>}
                </div>
                {paused && <p className={styles.pause} role="status">This agent is paused. Resume it to run tests or workflows.</p>}
                <div className={styles.tabs} role="group" aria-label="Agent sections">
                  {TABS.filter(tab => canManage || (tab !== "Settings" && tab !== "Advanced")).map(tab => (
                    <button
                      key={tab}
                      aria-pressed={activeTab === tab}
                      onClick={() => setActiveTab(tab)}
                      style={{
                        padding: "12px 16px",
                        fontSize: "12px",
                        fontWeight: activeTab === tab ? 600 : 500,
                        color: activeTab === tab ? "var(--energy)" : "#9d9bb5",
                        background: "transparent",
                        border: "none",
                        borderBottom: activeTab === tab ? "2px solid var(--energy)" : "2px solid transparent",
                        cursor: "pointer",
                        transition: "all 0.15s ease",
                      }}
                    >
                      {tab}
                    </button>
                  ))}
                </div>

                {/* Tab Content Panel */}
                <div className={styles.content}>
                  {/* ──────────────── TAB 1: DEDICATED TESTING & VERIFICATION PAGE ──────────────── */}
                  {activeTab === "Testing" && (
                    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
                      <p className={styles.intro}>Run a sample task or write your own instruction. Tests use your configured AI provider and can incur usage charges.</p>
                      {/* Domain-Specific 1-Click Test Actions */}
                      <div>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
                          <h4 style={{ fontSize: "12px", fontWeight: 700, color: "var(--energy)", margin: 0 }}>
                            Sample tasks
                          </h4>
                          <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                            Tailored to {selectedAgent.displayName || selectedAgent.name}
                          </span>
                        </div>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: "8px" }}>
                          {getAgentTestConfig(selectedAgent.agentKey).testActions.map((test) => (
                            <div
                              key={test.id}
                              className={styles.task}
                              style={{
                                background: "var(--surface)",
                                border: "1px solid rgba(255, 255, 255, 0.08)",
                                borderRadius: "8px",
                                padding: "12px 14px",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: "12px",
                              }}
                            >
                              <div style={{ flex: 1 }}>
                                <div style={{ fontSize: "12px", fontWeight: 600, color: "var(--energy)" }}>
                                  {test.label}
                                </div>
                                <div style={{ fontSize: "12px", color: "var(--muted)", marginTop: "2px" }}>
                                  {test.description}
                                </div>
                                <div style={{ fontSize: "12px", color: "var(--muted)", marginTop: "4px", fontStyle: "italic" }}>
                                  &quot;{test.prompt}&quot;
                                </div>
                              </div>
                              <button
                                onClick={() => {
                                  setTestPrompt(test.prompt);
                                  void handleRunTest(test.prompt);
                                }}
                                disabled={testingAgent || paused}
                                style={{
                                  padding: "6px 14px",
                                  borderRadius: "6px",
                                  background: "rgba(118, 224, 204, 0.14)",
                                  border: "1px solid rgba(118, 224, 204, 0.35)",
                                  color: "var(--energy)",
                                  fontSize: "13px",
                                  fontWeight: 600,
                                  cursor: "pointer",
                                  whiteSpace: "nowrap",
                                  display: "flex",
                                  alignItems: "center",
                                  gap: "6px",
                                }}
                              >
                                {testingAgent ? <RefreshCw size={11} className="spin" /> : <Play size={11} />} Run Test
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Custom Prompt Interactive Box */}
                      <div
                        style={{
                          background: "var(--surface)",
                          border: "1px solid rgba(255, 255, 255, 0.08)",
                          borderRadius: "10px",
                          padding: "16px",
                        }}
                      >
                        <h4 style={{ fontSize: "12px", fontWeight: 700, color: "var(--text)", margin: "0 0 8px" }}>
                          Custom task
                          <span id="task-remaining" style={{ marginLeft: 8, color: "var(--muted)" }}>{TASK_LIMIT - testPrompt.length} characters remaining</span>
                        </h4>
                        <div style={{ display: "flex", gap: "10px" }}>
                          <textarea
                            aria-label="Custom task"
                            aria-describedby="task-remaining"
                            maxLength={TASK_LIMIT}
                            value={testPrompt}
                            onChange={(e) => setTestPrompt(e.target.value)}
                            placeholder={`Enter custom instruction for ${selectedAgent.displayName || selectedAgent.name}...`}
                            style={{
                              flex: 1,
                              minHeight: "60px",
                              padding: "10px 12px",
                              borderRadius: "6px",
                              background: "rgba(0, 0, 0, 0.4)",
                              border: "1px solid rgba(255, 255, 255, 0.12)",
                              color: "var(--text)",
                              fontSize: "12px",
                              resize: "vertical",
                              fontFamily: "inherit",
                            }}
                          />
                          <button
                            onClick={() => void handleRunTest()}
                            disabled={testingAgent || paused || !testPrompt.trim()}
                            style={{
                              padding: "0 18px",
                              borderRadius: "6px",
                              background: "rgba(118, 224, 204, 0.2)",
                              border: "1px solid rgba(118, 224, 204, 0.4)",
                              color: "var(--energy)",
                              fontSize: "12px",
                              fontWeight: 600,
                              cursor: "pointer",
                              display: "flex",
                              alignItems: "center",
                              gap: "6px",
                              height: "auto",
                            }}
                          >
                            {testingAgent ? <RefreshCw size={13} className="spin" /> : <Send size={13} />} Run
                          </button>
                        </div>
                      </div>

                      {/* Live Execution Result Console */}
                      {testingAgent && (
                        <div style={{ padding: "20px", background: "rgba(118, 224, 204, 0.05)", border: "1px solid rgba(118, 224, 204, 0.2)", borderRadius: "8px", textAlign: "center", color: "var(--energy)", fontSize: "12px", display: "flex", alignItems: "center", justifyContent: "center", gap: "8px" }}>
                          <RefreshCw size={14} className="spin" />
                          <span>Routing through NEXUS Neural Engine & Second Brain Memory Mesh…</span>
                        </div>
                      )}

                      {testResult && !testingAgent && (
                        <div
                          style={{
                            background: "rgba(10, 14, 24, 0.85)",
                            border: testResult.success ? "1px solid rgba(118, 224, 204, 0.3)" : "1px solid rgba(240, 98, 146, 0.3)",
                            borderRadius: "10px",
                            padding: "18px",
                            display: "flex",
                            flexDirection: "column",
                            gap: "12px",
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid rgba(255, 255, 255, 0.08)", paddingBottom: "10px" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                              <span
                                style={{
                                  fontSize: "10.5px",
                                  fontWeight: 700,
                                  color: testResult.success ? "var(--energy)" : "#f06292",
                                  background: testResult.success ? "rgba(118, 224, 204, 0.12)" : "rgba(240, 98, 146, 0.12)",
                                  padding: "3px 8px",
                                  borderRadius: "4px",
                                }}
                              >
                                {testResult.status}
                              </span>
                              <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                                Latency: <strong style={{ color: "var(--energy)" }}>{testResult.latencyMs || 0}ms</strong>
                              </span>
                            </div>
                            <button
                              disabled={!testResult.content}
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(testResult.content);
                                  addToast({ title: "Copied to clipboard", type: "info" });
                                } catch {
                                  addToast({ title: "Select and copy the result manually.", type: "warning" });
                                }
                              }}
                              style={{ background: "transparent", border: "none", color: "var(--energy)", fontSize: "12px", cursor: "pointer" }}
                            >
                              Copy Result
                            </button>
                          </div>

                          <div style={{ fontSize: "12px", color: "#b9e2f8", fontWeight: 600 }}>
                            {testResult.summary}
                          </div>

                          <TaskNextStep status={testResult.status} workspaceId={workspace.id} />
                          {testResult.content && (
                            <div
                              style={{
                                fontSize: "12px",
                                color: "var(--text)",
                                background: "rgba(0, 0, 0, 0.4)",
                                padding: "14px",
                                borderRadius: "8px",
                                whiteSpace: "pre-wrap",
                                lineHeight: "1.6",
                                maxHeight: "400px",
                                overflowY: "auto",
                                border: "1px solid rgba(255, 255, 255, 0.06)",
                              }}
                            >
                              {testResult.content}
                            </div>
                          )}

                          {testResult.needsMoreInformation && testResult.questions && testResult.questions.length > 0 && (
                            <div style={{ padding: "10px 14px", background: "rgba(255, 214, 0, 0.08)", border: "1px solid rgba(255, 214, 0, 0.2)", borderRadius: "6px" }}>
                              <div style={{ fontSize: "12px", fontWeight: 700, color: "#FFD600", marginBottom: "4px" }}>
                                CLARIFICATION REQUIRED:
                              </div>
                              <ul style={{ margin: 0, paddingLeft: "16px", fontSize: "13px", color: "#fef08a" }}>
                                {testResult.questions.map((q, idx) => (
                                  <li key={idx}>{q}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* ──────────────── TAB 2: DEDICATED AGENT SETTINGS & API KEYS PAGE ──────────────── */}
                  {activeTab === "Settings" && (
                    <form onSubmit={handleSaveAgentConfig} style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
                      <div className={styles.intro}>
                        <p>Manage provider keys in AI Setup. Choose which connected tools this agent can use in Integrations.</p>
                        <div className="nexus-page-message-actions">
                          <Link className="control secondary" href={`/app/w/${workspace.id}/ai`}>AI Setup</Link>
                          <Link className="control secondary" href={`/app/w/${workspace.id}/connections`}>Integrations</Link>
                        </div>
                      </div>

                      {/* Reasoning Parameters & Boundaries */}
                      <div
                        style={{
                          background: "var(--surface)",
                          border: "1px solid rgba(255, 255, 255, 0.08)",
                          borderRadius: "10px",
                          padding: "18px",
                          display: "flex",
                          flexDirection: "column",
                          gap: "16px",
                        }}
                      >
                        <h4 style={{ fontSize: "13px", fontWeight: 700, color: "var(--text)", margin: 0 }}>
                          Agent behavior
                        </h4>

                        <div>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "6px" }}>
                            <label style={{ fontSize: "12px", fontWeight: 600, color: "var(--muted)" }}>
                              Reasoning Temperature: {agentConfigInputs.temperature ?? 0.2}
                            </label>
                            <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                              {(agentConfigInputs.temperature ?? 0.2) <= 0.3 ? "Deterministic" : "Creative Exploration"}
                            </span>
                          </div>
                          <input
                            aria-label="Reasoning temperature"
                            type="range"
                            min="0"
                            max="1"
                            step="0.1"
                            value={agentConfigInputs.temperature ?? 0.2}
                            onChange={(e) => setAgentConfigInputs((prev) => ({ ...prev, temperature: parseFloat(e.target.value) }))}
                            style={{ width: "100%", accentColor: "var(--energy)" }}
                          />
                        </div>

                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                          <div style={{ padding: "10px", background: "rgba(0,0,0,0.3)", borderRadius: "6px" }}>
                            <div style={{ fontSize: "12px", fontWeight: 600, color: "var(--energy)" }}>EXECUTION BOUNDARY</div>
                            <select
                              aria-label="Execution boundary"
                              value={agentConfigInputs.autonomousBoundary}
                              onChange={(e) => setAgentConfigInputs((prev) => ({ ...prev, autonomousBoundary: e.target.value }))}
                              style={{ width: "100%", marginTop: "6px", background: "rgba(10, 14, 24, 0.9)", border: "1px solid rgba(255,255,255,0.15)", color: "var(--text)", padding: "6px", borderRadius: "4px", fontSize: "13px" }}
                            >
                              <option value="draft_only">Draft only</option>
                              <option value="autonomous">Follow permissions and approvals</option>
                            </select>
                          </div>

                          <div style={{ padding: "10px", background: "rgba(0,0,0,0.3)", borderRadius: "6px" }}>
                            <div style={{ fontSize: "12px", fontWeight: 600, color: "var(--energy)" }}>SECOND BRAIN ACCESS</div>
                            <label style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "8px", fontSize: "12px", color: "var(--text)", cursor: "pointer" }}>
                              <input
                                type="checkbox"
                                checked={agentConfigInputs.enableMemoryMesh !== false}
                                onChange={(e) => setAgentConfigInputs((prev) => ({ ...prev, enableMemoryMesh: e.target.checked }))}
                              />
                              Search workspace documents
                            </label>
                          </div>
                        </div>

                        <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "10px", marginTop: "8px" }}>
                          {agentConfigSuccess && (
                            <span style={{ fontSize: "12px", color: "#69F0AE", display: "flex", alignItems: "center", gap: "4px" }}>
                              <Check size={13} /> Saved
                            </span>
                          )}
                          <NexusButton type="submit" variant="primary" size="sm" loading={savingAgentConfig}>
                            Save agent settings
                          </NexusButton>
                        </div>
                      </div>
                    </form>
                  )}

                  {activeTab === "Overview" && (
                    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
                      <div>
                        <h4 style={{ fontSize: "13px", fontWeight: 700, color: "var(--energy)", marginBottom: "8px" }}>
                          ROLE & RESPONSIBILITIES
                        </h4>
                        <p style={{ fontSize: "13px", color: "var(--muted)", lineHeight: "1.7", margin: 0 }}>
                          {selectedAgent.role}
                        </p>
                      </div>

                      <div>
                        <h4 style={{ fontSize: "13px", fontWeight: 700, color: "var(--energy)", marginBottom: "10px" }}>
                          ASSIGNED CAPABILITIES
                        </h4>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                          {(Array.isArray(selectedAgent.capabilities) ? selectedAgent.capabilities : []).map((c: string, idx: number) => (
                            <span
                              key={idx}
                              style={{
                                padding: "4px 10px",
                                borderRadius: "6px",
                                background: "rgba(118, 224, 204, 0.08)",
                                border: "1px solid rgba(118, 224, 204, 0.2)",
                                color: "var(--energy)",
                                fontSize: "13px",
                              }}
                            >
                              {c}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div
                        style={{
                          background: "var(--surface)",
                          border: "1px solid rgba(255, 255, 255, 0.08)",
                          borderRadius: "10px",
                          padding: "16px",
                        }}
                      >
                        <h4 style={{ fontSize: "13px", fontWeight: 700, color: "var(--text)", margin: "0 0 6px" }}>
                          Quick Diagnostic Verification
                        </h4>
                        <p style={{ fontSize: "12px", color: "var(--muted)", margin: "0 0 12px" }}>
                          Domain-specific 1-click test actions for {selectedAgent.displayName || selectedAgent.name}:
                        </p>
                        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                          {getAgentTestConfig(selectedAgent.agentKey).testActions.map((test) => (
                            <button
                              key={test.id}
                              onClick={() => {
                                setTestPrompt(test.prompt);
                                void handleRunTest(test.prompt);
                              }}
                              disabled={testingAgent || paused}
                              style={{
                                padding: "6px 12px",
                                borderRadius: "6px",
                                background: "rgba(118, 224, 204, 0.12)",
                                border: "1px solid rgba(118, 224, 204, 0.3)",
                                color: "var(--energy)",
                                fontSize: "13px",
                                cursor: "pointer",
                              }}
                            >
                              {test.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {activeTab === "Intelligence" && (
                    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                      <div style={{ padding: "16px", background: "var(--surface)", borderRadius: "10px", border: "1px solid rgba(255, 255, 255, 0.08)" }}>
                        <div style={{ fontSize: "13px", fontWeight: 600, color: "var(--text)", marginBottom: "4px" }}>
                          Model settings
                        </div>
                        <p style={{ fontSize: "12px", color: "var(--muted)", margin: "0 0 12px" }}>
                          This agent uses the workspace AI provider. You can change the provider in AI Setup.
                        </p>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", fontSize: "12px" }}>
                          <div style={{ padding: "10px", background: "rgba(0,0,0,0.3)", borderRadius: "6px" }}>
                            <div style={{ color: "var(--muted)", fontSize: "10.5px" }}>EFFECTIVE PROVIDER</div>
                            <div style={{ color: "var(--energy)", fontWeight: 600, marginTop: "2px" }}>Workspace Default</div>
                          </div>
                          <div style={{ padding: "10px", background: "rgba(0,0,0,0.3)", borderRadius: "6px" }}>
                            <div style={{ color: "var(--muted)", fontSize: "10.5px" }}>REASONING TEMPERATURE</div>
                            <div style={{ color: "var(--energy)", fontWeight: 600, marginTop: "2px" }}>{savedSettings.temperature}</div>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {activeTab === "Plugins" && (
                    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                        <div>
                          <div style={{ fontSize: "13px", fontWeight: 600, color: "var(--text)" }}>Authorized Plugins & Tools</div>
                          <div style={{ fontSize: "12px", color: "var(--muted)" }}>Connected accounts whose tools this agent&apos;s role can call</div>
                        </div>
                        <Link
                          href={`/app/w/${workspace.id}/connections`}
                          style={{
                            padding: "6px 12px",
                            borderRadius: "6px",
                            background: "rgba(118, 224, 204, 0.12)",
                            border: "1px solid rgba(118, 224, 204, 0.3)",
                            color: "var(--energy)",
                            fontSize: "12px",
                            textDecoration: "none",
                          }}
                        >
                          Manage Connections
                        </Link>
                      </div>

                      {connectorResult?.agentId === agentId && connectorResult.failed ? (
                        <p role="alert">Couldn’t load connected accounts. Reopen Plugins to try again.</p>
                      ) : connectors.length > 0 ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                          {connectors.map(c => (
                            <div
                              key={c.id}
                              style={{
                                padding: "12px 14px",
                                background: "var(--surface)",
                                borderRadius: "8px",
                                border: "1px solid rgba(255, 255, 255, 0.08)",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                              }}
                            >
                              <div>
                                <div style={{ fontSize: "14px", fontWeight: 600, color: "var(--text)" }}>
                                  {c.displayName || c.connectorName}
                                </div>
                                <div style={{ fontSize: "12px", color: "var(--muted)" }}>
                                  {c.accountIdentifier || "Active connection"}
                                  {Array.isArray(c.toolKeys) ? ` · ${c.toolKeys.length} tool${c.toolKeys.length === 1 ? "" : "s"}` : ""}
                                </div>
                              </div>
                              <span style={{ fontSize: "10px", color: "var(--energy)", padding: "2px 8px", background: "rgba(118, 224, 204, 0.1)", borderRadius: "4px" }}>
                                CONNECTED
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div style={{ padding: "30px", textAlign: "center", color: "var(--muted)", fontSize: "12px", background: "rgba(14, 18, 28, 0.4)", borderRadius: "10px" }}>
                          {loadingConnectors
                            ? "Resolving connector access..."
                            : "No connected account fits this agent's role yet. Open Connections to attach Gmail, Calendar, Drive, or GitHub."}
                        </div>
                      )}
                    </div>
                  )}

                  {activeTab === "Memory" && (
                    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                      <div style={{ fontSize: "13px", fontWeight: 600, color: "var(--text)" }}>Workspace memory</div>
                      <p style={{ fontSize: "12px", color: "var(--muted)", margin: 0 }}>
                        {savedSettings.enableMemoryMesh ? "This agent can search workspace memory and Second Brain when permitted." : "Memory and Second Brain access are off for this agent."}
                      </p>
                      <Link
                        href={`/app/w/${workspace.id}/ai`}
                        style={{
                          padding: "8px 12px",
                          borderRadius: "6px",
                          background: "rgba(149, 133, 240, 0.1)",
                          border: "1px solid rgba(149, 133, 240, 0.25)",
                          color: "#c3b5ff",
                          fontSize: "12px",
                          textDecoration: "none",
                          display: "inline-block",
                          width: "fit-content",
                        }}
                      >
                        Manage workspace memory ↗
                      </Link>
                    </div>
                  )}

                  {activeTab === "Runs" && (
                    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                        <div>
                          <div style={{ fontSize: "13px", fontWeight: 600, color: "var(--text)" }}>Recent runs</div>
                          <p style={{ fontSize: "12px", color: "var(--muted)", margin: "2px 0 0" }}>
                            Review prompts, results and tools used by this agent.
                          </p>
                        </div>
                        <NexusButton
                          variant="secondary"
                          size="sm"
                          onClick={() => void fetchRuns()}
                          disabled={loadingRuns}
                          style={{ fontSize: "12px", padding: "4px 8px" }}
                        >
                          <RefreshCw size={12} className={loadingRuns ? "spin" : ""} /> Refresh
                        </NexusButton>
                      </div>

                      {runsResult?.agentId === agentId && runsResult.failed && !loadingRuns ? (
                        <p role="alert">Couldn’t load recent runs. Select Refresh to try again.</p>
                      ) : loadingRuns && runs.length === 0 ? (
                        <div style={{ padding: "30px", textAlign: "center", color: "var(--muted)", fontSize: "12px" }}>
                          Loading execution audit trail…
                        </div>
                      ) : runs.length === 0 ? (
                        <div style={{ padding: "30px", textAlign: "center", color: "var(--muted)", fontSize: "12px", background: "rgba(14, 18, 28, 0.4)", borderRadius: "8px" }}>
                          No execution runs recorded yet. Use the Workflow Runner on the right to trigger tasks.
                        </div>
                      ) : (
                        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                          {runs.map((r) => {
                            const parsedContent = runContent(r.data);
                            const isSuccess = r.status === "COMPLETED";

                            return (
                              <div
                                key={r.id}
                                style={{
                                  background: "var(--surface)",
                                  border: "1px solid rgba(255, 255, 255, 0.08)",
                                  borderRadius: "10px",
                                  padding: "14px",
                                  display: "flex",
                                  flexDirection: "column",
                                  gap: "8px",
                                }}
                              >
                                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                                    <span
                                      style={{
                                        fontSize: "10px",
                                        fontWeight: 700,
                                        color: isSuccess ? "var(--energy)" : "#f06292",
                                        padding: "2px 6px",
                                        background: isSuccess ? "rgba(118, 224, 204, 0.12)" : "rgba(240, 98, 146, 0.12)",
                                        borderRadius: "4px",
                                      }}
                                    >
                                      {r.status}
                                    </span>
                                    <span style={{ fontSize: "12px", fontWeight: 600, color: "var(--text)" }}>
                                      {r.input}
                                    </span>
                                  </div>
                                  <span style={{ fontSize: "10.5px", color: "var(--muted)" }}>
                                    {new Date(r.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                                  </span>
                                </div>

                                {r.model && (
                                  <div style={{ color: "var(--muted)", fontSize: "12px", overflowWrap: "anywhere" }}>
                                    {r.model} · {r.tokenUsage == null ? "Token count unavailable" : r.tokenUsage.toLocaleString() + " tokens"}
                                  </div>
                                )}
                                <TaskNextStep status={r.status} workspaceId={workspace.id} />
                                {r.summary && (
                                  <div style={{ fontSize: "13px", color: "#b9e2f8" }}>
                                    {r.summary}
                                  </div>
                                )}

                                {r.tools && r.tools.length > 0 && (
                                  <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "2px" }}>
                                    {r.tools.map((t) => (
                                      <span
                                        key={t.id}
                                        style={{
                                          fontSize: "10px",
                                          color: "#c3b5ff",
                                          background: "rgba(149, 133, 240, 0.12)",
                                          border: "1px solid rgba(149, 133, 240, 0.25)",
                                          borderRadius: "4px",
                                          padding: "2px 6px",
                                        }}
                                      >
                                        Tool: {t.toolKey} ({t.status})
                                      </span>
                                    ))}
                                  </div>
                                )}

                                {parsedContent && (
                                  <div
                                    style={{
                                      fontSize: "12px",
                                      color: "#d0c3ea",
                                      background: "rgba(0,0,0,0.35)",
                                      padding: "8px 10px",
                                      borderRadius: "6px",
                                      maxHeight: "140px",
                                      overflowY: "auto",
                                      whiteSpace: "pre-wrap",
                                      lineHeight: "1.5",
                                      marginTop: "4px",
                                    }}
                                  >
                                    {parsedContent}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {activeTab === "Advanced" && (
                    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                      <div style={{ padding: "16px", background: "rgba(240, 98, 146, 0.08)", border: "1px solid rgba(240, 98, 146, 0.2)", borderRadius: "10px" }}>
                        <div style={{ fontSize: "13px", fontWeight: 600, color: "#f06292", marginBottom: "4px" }}>
                          Retire agent
                        </div>
                        <p style={{ fontSize: "12px", color: "var(--muted)", margin: "0 0 12px" }}>
                          Retiring this worker removes it from operational planning while preserving all execution logs.
                        </p>
                        <NexusButton variant="secondary" size="sm" onClick={() => setRetireTarget(selectedAgent)} style={{ color: "#fca5a5" }}>
                          Retire Worker
                        </NexusButton>
                      </div>
                    </div>
                  )}
                  {activeTab === "Workflows" && (
                    <div className={styles.workflows}>
                      {/* Dynamic Agent Workflow Directives */}
                      <div>
                        <div style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--energy)", marginBottom: "8px" }}>
                          Run a suggested workflow
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                          {selectedAgent &&
                            getAgentTestConfig(selectedAgent.agentKey).workflowPresets.map((preset) => (
                              <button
                                key={preset.id}
                                onClick={() => {
                                  setTestPrompt(preset.prompt);
                                  void handleRunTest(preset.prompt);
                                }}
                                disabled={testingAgent || paused}
                                style={{
                                  padding: "8px 10px",
                                  borderRadius: "6px",
                                  background: "rgba(18, 24, 36, 0.7)",
                                  border: "1px solid rgba(118, 224, 204, 0.2)",
                                  color: "#b9e2f8",
                                  fontSize: "12px",
                                  textAlign: "left",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  cursor: "pointer",
                                }}
                              >
                                <span>{preset.title}</span>
                                <ArrowRight size={11} style={{ color: "var(--energy)" }} />
                              </button>
                            ))}
                        </div>
                      </div>
        
                      {/* Input Area */}
                      <div>
                        <label htmlFor="workflow-prompt" style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginBottom: "6px" }}>
                          Custom workflow
                          <span id="workflow-remaining" style={{ marginLeft: 8 }}>{TASK_LIMIT - testPrompt.length} characters remaining</span>
                        </label>
                        <textarea
                          id="workflow-prompt"
                          aria-describedby="workflow-remaining"
                          maxLength={TASK_LIMIT}
                          value={testPrompt}
                          onChange={e => setTestPrompt(e.target.value)}
                          placeholder={`Direct ${selectedAgent ? selectedAgent.displayName || selectedAgent.name : "worker"} on a specific business deliverable…`}
                          rows={3}
                          style={{
                            width: "100%",
                            background: "rgba(8, 11, 18, 0.9)",
                            border: "1px solid rgba(118, 224, 204, 0.25)",
                            borderRadius: "8px",
                            padding: "10px",
                            color: "var(--text)",
                            fontSize: "12px",
                            resize: "none",
                            outline: "none",
                          }}
                        />
                        <NexusButton
                          variant="primary"
                          size="sm"
                          disabled={!testPrompt.trim() || testingAgent || paused}
                          onClick={() => handleRunTest()}
                          style={{ width: "100%", marginTop: "8px" }}
                        >
                          {testingAgent ? (
                            <>
                              <RefreshCw size={13} className="spin" />
                              <span>Running…</span>
                            </>
                          ) : (
                            <>
                              <Zap size={13} />
                              <span>Run workflow</span>
                            </>
                          )}
                        </NexusButton>
                      </div>
        
                      {/* Real Test Result Output Display */}
                      {testResult && (
                        <div
                          style={{
                            background: "rgba(8, 11, 18, 0.95)",
                            border: testResult.success
                              ? "1px solid rgba(118, 224, 204, 0.3)"
                              : "1px solid rgba(240, 98, 146, 0.3)",
                            borderRadius: "10px",
                            padding: "14px",
                            display: "flex",
                            flexDirection: "column",
                            gap: "8px",
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                            <span
                              style={{
                                fontSize: "10px",
                                fontWeight: 700,
                                color: testResult.success ? "var(--energy)" : "#f06292",
                                padding: "2px 6px",
                                background: testResult.success ? "rgba(118, 224, 204, 0.12)" : "rgba(240, 98, 146, 0.12)",
                                borderRadius: "4px",
                              }}
                            >
                              {testResult.status}
                            </span>
                            {testResult.latencyMs && (
                              <span style={{ fontSize: "10px", color: "var(--muted)" }}>
                                {testResult.latencyMs}ms
                              </span>
                            )}
                          </div>
        
                          <div style={{ fontSize: "12px", fontWeight: 600, color: "var(--text)" }}>
                            {testResult.summary}
                          </div>
                          <TaskNextStep status={testResult.status} workspaceId={workspace.id} />

                          <div
                            style={{
                              fontSize: "13px",
                              color: "#d0c3ea",
                              lineHeight: "1.6",
                              maxHeight: "220px",
                              overflowY: "auto",
                              background: "rgba(0, 0, 0, 0.4)",
                              padding: "10px",
                              borderRadius: "6px",
                              whiteSpace: "pre-wrap",
                            }}
                          >
                            {testResult.content}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </>
            ) : null}
          </section>
        </main>
      )}

      {/* Retire Confirm Dialog */}
      <NexusConfirmDialog
        open={Boolean(retireTarget)}
        title="Retire AI Worker?"
        description={`Are you sure you want to retire ${
          retireTarget?.displayName || retireTarget?.name
        }? It will no longer receive platform commands.`}
        confirmText="Retire Worker"
        variant="danger"
        onClose={() => setRetireTarget(null)}
        onConfirm={handleConfirmRetire}
      />
    </div>
  );
}
