"use client";

import { useState, useEffect } from "react";
import { productProfile, isCoreEssentialAgent } from "@/lib/nexus/product-profile";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowRight,
  Bot,
  BrainCircuit,
  Check,
  ChevronRight,
  Clock,
  Code2,
  Cpu,
  Database,
  ExternalLink,
  Flame,
  Globe,
  HelpCircle,
  Key,
  Layers,
  Layers3,
  LockKeyhole,
  Mail,
  MessageSquare,
  Pause,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Send,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import type { AgentDeploymentViewModel } from "@/lib/workspaces/agent-types";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import { NexusMark } from "@/components/nexus/Primitives";
import WorkspaceSubpageHeader from "@/components/nexus/WorkspaceSubpageHeader";
import { useNexus } from "@/lib/nexus/store";
import {
  NexusButton,
  NexusConfirmDialog,
  NexusBadge,
  NexusInput,
  useNexusToast,
} from "@/components/nexus/ui";
import { getAgentTestConfig } from "@/lib/workspaces/agent-test-queries.data";

const TABS = ["Testing", "Settings", "Overview", "Intelligence", "Plugins", "Memory", "Runs", "Advanced"] as const;
type TabType = (typeof TABS)[number];

export default function WorkspaceWorkforceClient({
  workspace,
  initialDeployments,
  currentUserId,
}: {
  workspace: WorkspaceViewModel;
  initialDeployments: AgentDeploymentViewModel[];
  currentUserId: string;
}) {
  const router = useRouter();
  const { addToast } = useNexusToast();
  const [deployments, setDeployments] = useState(initialDeployments);
  const [showAll, setShowAll] = useState(productProfile() !== "core");
  const essentials = deployments.filter(d => isCoreEssentialAgent(d.agentKey));
  const visibleDeployments = showAll || essentials.length === 0 ? deployments : essentials;
  const [selectedId, setSelectedId] = useState<string>(initialDeployments[0]?.id || "");
  const [activeTab, setActiveTab] = useState<TabType>("Testing");
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [retireTarget, setRetireTarget] = useState<AgentDeploymentViewModel | null>(null);

  // Agent Settings Configuration State
  const [agentConfigInputs, setAgentConfigInputs] = useState<Record<string, any>>({});
  const [savingAgentConfig, setSavingAgentConfig] = useState(false);
  const [agentConfigSuccess, setAgentConfigSuccess] = useState(false);

  // Live Test Console State
  const [testPrompt, setTestPrompt] = useState("");
  const [testingAgent, setTestingAgent] = useState(false);
  const [testResult, setTestResult] = useState<{
    success: boolean;
    status: string;
    summary: string;
    content: string;
    latencyMs?: number;
    needsMoreInformation?: boolean;
    questions?: string[];
  } | null>(null);

  // Connections the selected agent can actually call (role-filtered, one per account)
  const [connectors, setConnectors] = useState<any[]>([]);
  const [loadingConnectors, setLoadingConnectors] = useState(false);

  // Real Persistent Runs from database
  const [runs, setRuns] = useState<any[]>([]);
  const [loadingRuns, setLoadingRuns] = useState(false);

  const loadWorkforce = useNexus(s => s.loadWorkforce);

  const selectedAgent = deployments.find(d => d.id === selectedId) || deployments[0];

  const fetchRuns = async () => {
    if (!workspace.id || !selectedAgent?.id) return;
    setLoadingRuns(true);
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/deployments/${selectedAgent.id}/runs`);
      if (res.ok) {
        const data: any = await res.json();
        setRuns(data.runs || []);
      }
    } catch {
      // ignore
    } finally {
      setLoadingRuns(false);
    }
  };

  useEffect(() => {
    if (deployments.length > 0 && !selectedId) {
      setSelectedId(deployments[0].id);
    }
  }, [deployments, selectedId]);

  useEffect(() => {
    if (!workspace.id || !selectedAgent) return;
    let cancelled = false;
    setLoadingConnectors(true);
    setConnectors([]);
    fetch(`/api/workspaces/${workspace.id}/deployments/${selectedAgent.id}/connector-access`)
      .then(res => (res.ok ? res.json() : { connections: [] }))
      .then((data: any) => {
        if (!cancelled) setConnectors(data?.connections || []);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingConnectors(false);
      });

    void fetchRuns();

    return () => {
      cancelled = true;
    };
  }, [workspace.id, selectedAgent?.id]);

  // Sync selectedAgent configuration into agentConfigInputs
  useEffect(() => {
    if (selectedAgent) {
      let cfg: Record<string, any> = {};
      try {
        if (selectedAgent.configuration) {
          cfg = typeof selectedAgent.configuration === "string" ? JSON.parse(selectedAgent.configuration) : selectedAgent.configuration;
        }
      } catch {}
      setAgentConfigInputs({
        temperature: cfg.temperature ?? 0.2,
        reasoningMode: cfg.reasoningMode ?? "deterministic",
        enableMemoryMesh: cfg.enableMemoryMesh ?? true,
        autonomousBoundary: cfg.autonomousBoundary ?? "draft_only",
        ...cfg,
      });
      setTestResult(null);
    }
  }, [selectedAgent?.id]);

  const handleSaveAgentConfig = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedAgent) return;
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
      const data = (await res.json()) as any;
      if (!res.ok) throw new Error(data.error || "Failed to update configuration");
      setAgentConfigSuccess(true);
      addToast({
        title: "Agent Settings Saved",
        description: `Operational parameters updated for ${selectedAgent.displayName || selectedAgent.name}.`,
        type: "success",
      });
      await refreshDeployments();
    } catch (err: any) {
      addToast({ title: "Configuration Failed", description: err.message, type: "error" });
    } finally {
      setSavingAgentConfig(false);
    }
  };

  const refreshDeployments = async () => {
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/workforce`);
      if (res.ok) {
        const data = (await res.json()) as { deployments?: AgentDeploymentViewModel[] };
        const newDeps = data.deployments || [];
        setDeployments(newDeps);
        void loadWorkforce(workspace.id);
        if (!newDeps.some(d => d.id === selectedId) && newDeps.length > 0) {
          setSelectedId(newDeps[0].id);
        }
      }
    } catch {}
  };

  const handleTogglePause = async (deployment: AgentDeploymentViewModel) => {
    setLoadingId(deployment.id);
    setError("");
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
        title: isPaused ? "Worker Resumed" : "Worker Paused",
        description: `${deployment.displayName || deployment.name} state updated in runtime.`,
        type: "success",
      });
      await refreshDeployments();
    } catch (e: any) {
      setError(e.message || "Action failed");
      addToast({ title: "Operation Failed", description: e.message, type: "error" });
    } finally {
      setLoadingId(null);
    }
  };

  const handleConfirmRetire = async () => {
    if (!retireTarget) return;
    setLoadingId(retireTarget.id);
    setError("");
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
    } catch (e: any) {
      setError(e.message || "Failed to retire agent");
      addToast({ title: "Retire Failed", description: e.message, type: "error" });
    } finally {
      setLoadingId(null);
    }
  };

  const handleRunTest = async (overridePrompt?: string) => {
    if (!selectedAgent) return;
    const promptToSend = (overridePrompt || testPrompt).trim();
    if (!promptToSend) return;

    setTestingAgent(true);
    setTestResult(null);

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

      setTestResult({
        success: Boolean(data.success),
        status: data.status || "COMPLETED",
        summary: data.summary || "Complete",
        content: data.content || "",
        latencyMs: data.latencyMs,
        needsMoreInformation: data.needsMoreInformation,
        questions: data.questions,
      });
      addToast({
        title: data.success ? "Worker Responded" : "Execution Issue",
        description: `Delivered in ${data.latencyMs || 0}ms`,
        type: data.success ? "success" : "warning",
      });
    } catch (err: any) {
      setTestResult({
        success: false,
        status: "FAILED",
        summary: "Execution Failed",
        content: err.message || "Failed to contact worker runtime.",
      });
      addToast({ title: "Test Failed", description: err.message, type: "error" });
    } finally {
      setTestingAgent(false);
      void fetchRuns();
    }
  };

  const accentColor = selectedAgent?.visualSignature || "#00E5FF";

  return (
    <div className="workspace-subpage-shell" style={{ height: "100vh", display: "flex", flexDirection: "column", overflow: "hidden" }}>
      {/* Sticky Top Header Navigation */}
      <WorkspaceSubpageHeader workspace={workspace} activeTab="workforce" />

      {deployments.length === 0 ? (
        <div className="workspace-subpage-container" style={{ padding: "40px 24px", overflowY: "auto" }}>
          <div className="workforce-empty-hero">
            <div className="empty-neural-orb">
              <NexusMark size={36} />
            </div>
            <div className="empty-state-badge">
              <span>TENANCY BOUNDARY ACTIVE</span>
            </div>
            <h2 className="empty-hero-title">No AI Workforce Deployed Yet</h2>
            <p className="empty-hero-desc">
              Your workspace cryptographic isolation layer is primed. Explore our specialized autonomous agent catalogue to deploy real workers to {workspace.name}.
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
        /* Full-Screen 3-Column Aligned Workforce Architecture */
        <div style={{ flex: 1, display: "grid", gridTemplateColumns: "300px 1fr 380px", overflow: "hidden", background: "#05070d" }}>
          {/* ──────────────── COLUMN 1: WORKER LIST (LEFT) ──────────────── */}
          <div
            style={{
              borderRight: "1px solid rgba(255, 255, 255, 0.08)",
              background: "rgba(10, 14, 22, 0.7)",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
          >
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
                <div style={{ fontSize: "12px", fontWeight: 700, color: "#00E5FF", letterSpacing: "0.06em" }}>
                  AI WORKFORCE ({visibleDeployments.length}{visibleDeployments.length !== deployments.length ? `/${deployments.length}` : ""})
                </div>
                <div style={{ fontSize: "11px", color: "var(--muted)" }}>Operational Deployed Nodes</div>
                  {productProfile() === "core" && essentials.length > 0 && essentials.length !== deployments.length && <button type="button" onClick={() => {
                    if (showAll && !essentials.some(d => d.id === selectedId)) setSelectedId(essentials[0].id);
                    setShowAll(!showAll);
                  }} style={{ color: "#00E5FF", background: "transparent", border: 0, padding: "5px 0", cursor: "pointer", fontSize: "11px" }}>{showAll ? "Show essentials" : `Show all ${deployments.length} agents`}</button>}
              </div>
              <Link
                href={`/app/w/${workspace.id}/workforce/catalogue`}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "4px",
                  padding: "5px 10px",
                  borderRadius: "6px",
                  background: "rgba(0, 229, 255, 0.12)",
                  border: "1px solid rgba(0, 229, 255, 0.3)",
                  color: "#00E5FF",
                  fontSize: "11px",
                  fontWeight: 600,
                  textDecoration: "none",
                }}
              >
                <Plus size={12} /> Deploy
              </Link>
            </div>

            {/* List */}
            <div style={{ flex: 1, overflowY: "auto", padding: "10px", display: "flex", flexDirection: "column", gap: "6px" }}>
              {visibleDeployments.map(d => {
                const isSelected = d.id === selectedId;
                const isPaused = d.status === "PAUSED";
                const color = d.visualSignature || "#00E5FF";
                const agentName = d.displayName || d.name;

                return (
                  <button
                    key={d.id}
                    onClick={() => {
                      setSelectedId(d.id);
                      setTestResult(null);
                    }}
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
                        ? `linear-gradient(135deg, ${color}15, rgba(14, 18, 28, 0.9))`
                        : "rgba(14, 18, 28, 0.5)",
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
                        <span style={{ fontSize: "12.5px", fontWeight: 600, color: "#f0ebfa", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {agentName}
                        </span>
                        <span
                          style={{
                            width: "6px",
                            height: "6px",
                            borderRadius: "50%",
                            background: isPaused ? "#f06292" : "#00E5FF",
                            boxShadow: isPaused ? "0 0 6px #f06292" : "0 0 6px #00E5FF",
                          }}
                        />
                      </div>
                      <div style={{ fontSize: "11px", color: "var(--muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginTop: "2px" }}>
                        {d.category} · {isPaused ? "Paused" : "Ready"}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* ──────────────── COLUMN 2: SELECTED WORKER & GRAPH (CENTER) ──────────────── */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
              borderRight: "1px solid rgba(255, 255, 255, 0.08)",
              background: "rgba(8, 11, 18, 0.85)",
            }}
          >
            {selectedAgent ? (
              <>
                {/* Agent Header Banner */}
                <div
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
                        <h2 style={{ fontSize: "18px", fontWeight: 700, color: "#f0ebfa", margin: 0 }}>
                          {selectedAgent.displayName || selectedAgent.name}
                        </h2>
                        <span
                          style={{
                            fontSize: "10px",
                            fontWeight: 700,
                            padding: "2px 8px",
                            borderRadius: "999px",
                            background: selectedAgent.status === "PAUSED" ? "rgba(240, 98, 146, 0.15)" : "rgba(0, 229, 255, 0.15)",
                            color: selectedAgent.status === "PAUSED" ? "#f06292" : "#00E5FF",
                            border: selectedAgent.status === "PAUSED" ? "1px solid rgba(240, 98, 146, 0.3)" : "1px solid rgba(0, 229, 255, 0.35)",
                          }}
                        >
                          {selectedAgent.status === "PAUSED" ? "PAUSED" : "OPERATIONAL"}
                        </span>
                      </div>
                      <p style={{ fontSize: "12px", color: "var(--muted)", margin: "4px 0 0" }}>
                        {selectedAgent.role}
                      </p>
                    </div>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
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
                      onClick={() => setRetireTarget(selectedAgent)}
                      style={{ color: "#fca5a5" }}
                    >
                      <Trash2 size={13} />
                    </NexusButton>
                  </div>
                </div>

                {/* Real Plugin Connection Graph Visualizer */}
                <div
                  style={{
                    padding: "16px 24px",
                    background: "rgba(12, 16, 26, 0.7)",
                    borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
                  }}
                >
                  <div style={{ fontSize: "11px", fontWeight: 700, color: "#a594fd", letterSpacing: "0.06em", marginBottom: "12px", display: "flex", alignItems: "center", gap: "6px" }}>
                    <Layers3 size={13} /> CONNECTED TOOL & PLUGIN TOPOLOGY
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap" }}>
                    {/* Worker Core Node */}
                    <div
                      style={{
                        padding: "8px 14px",
                        background: `${accentColor}18`,
                        border: `1px solid ${accentColor}66`,
                        borderRadius: "8px",
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                        color: accentColor,
                        fontWeight: 600,
                        fontSize: "12px",
                      }}
                    >
                      <Cpu size={14} />
                      <span>{selectedAgent.displayName || selectedAgent.name}</span>
                    </div>

                    <ArrowRight size={14} style={{ color: "var(--muted)" }} />

                    {/* Internal Tools Node */}
                    <div
                      style={{
                        padding: "8px 12px",
                        background: "rgba(0, 229, 255, 0.1)",
                        border: "1px solid rgba(0, 229, 255, 0.3)",
                        borderRadius: "8px",
                        display: "flex",
                        alignItems: "center",
                        gap: "6px",
                        color: "#00E5FF",
                        fontSize: "11px",
                      }}
                    >
                      <ShieldCheck size={13} />
                      <span>Internal Tools (5)</span>
                    </div>

                    {/* Connectors Nodes */}
                    {loadingConnectors ? (
                      <span style={{ fontSize: "11px", color: "var(--muted)" }}>Resolving connector access...</span>
                    ) : connectors.length > 0 ? (
                      connectors.map(c => (
                        <div
                          key={c.id}
                          style={{
                            padding: "8px 12px",
                            background: "rgba(149, 133, 240, 0.12)",
                            border: "1px solid rgba(149, 133, 240, 0.3)",
                            borderRadius: "8px",
                            display: "flex",
                            alignItems: "center",
                            gap: "6px",
                            color: "#c3b5ff",
                            fontSize: "11px",
                          }}
                        >
                          <Plug size={13} />
                          <span>{c.displayName || c.connectorName}</span>
                        </div>
                      ))
                    ) : (
                      <Link
                        href={`/app/w/${workspace.id}/connections`}
                        style={{
                          padding: "8px 12px",
                          background: "rgba(255, 255, 255, 0.04)",
                          border: "1px dashed rgba(255, 255, 255, 0.15)",
                          borderRadius: "8px",
                          display: "flex",
                          alignItems: "center",
                          gap: "6px",
                          color: "var(--muted)",
                          fontSize: "11px",
                          textDecoration: "none",
                        }}
                      >
                        <Plus size={12} /> Assign Plugin
                      </Link>
                    )}
                  </div>
                </div>

                {/* 6 Core Tabs Navigation */}
                <div
                  style={{
                    display: "flex",
                    borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
                    padding: "0 24px",
                    background: "rgba(10, 14, 22, 0.5)",
                    gap: "6px",
                  }}
                >
                  {TABS.map(tab => (
                    <button
                      key={tab}
                      onClick={() => setActiveTab(tab)}
                      style={{
                        padding: "12px 16px",
                        fontSize: "12px",
                        fontWeight: activeTab === tab ? 600 : 500,
                        color: activeTab === tab ? "#00E5FF" : "#9d9bb5",
                        background: "transparent",
                        border: "none",
                        borderBottom: activeTab === tab ? "2px solid #00E5FF" : "2px solid transparent",
                        cursor: "pointer",
                        transition: "all 0.15s ease",
                      }}
                    >
                      {tab}
                    </button>
                  ))}
                </div>

                {/* Tab Content Panel */}
                <div style={{ flex: 1, overflowY: "auto", padding: "24px" }}>
                  {/* ──────────────── TAB 1: DEDICATED TESTING & VERIFICATION PAGE ──────────────── */}
                  {activeTab === "Testing" && (
                    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
                      {/* Awesome-LLM Pattern Banner */}
                      <div
                        style={{
                          background: "rgba(0, 229, 255, 0.06)",
                          border: "1px solid rgba(0, 229, 255, 0.25)",
                          borderRadius: "10px",
                          padding: "14px 16px",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                        }}
                      >
                        <div>
                          <div style={{ fontSize: "11px", color: "#00E5FF", fontWeight: 700, letterSpacing: "0.06em", display: "flex", alignItems: "center", gap: "6px" }}>
                            <Sparkles size={13} /> AWESOME-LLM-APPS PATTERN
                          </div>
                          <div style={{ fontSize: "12.5px", color: "#f0ebfa", fontWeight: 600, marginTop: "2px" }}>
                            {getAgentTestConfig(selectedAgent.agentKey || (selectedAgent as any).agentDefinition?.key).awesomeLlmAppPattern}
                          </div>
                        </div>
                        <span title="These are example test prompts. Configure an AI provider to run live inference." style={{ fontSize: "10px", color: "#a9b6cc", background: "rgba(148, 163, 184, 0.12)", padding: "3px 8px", borderRadius: "4px", fontWeight: 700 }}>
                          TEST TEMPLATE
                        </span>
                      </div>

                      {/* Domain-Specific 1-Click Test Actions */}
                      <div>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
                          <h4 style={{ fontSize: "12px", fontWeight: 700, color: "#a594fd", margin: 0 }}>
                            SPECIALIZED 1-CLICK DIAGNOSTIC SUITE
                          </h4>
                          <span style={{ fontSize: "11px", color: "var(--muted)" }}>
                            Tailored to {selectedAgent.displayName || selectedAgent.name}
                          </span>
                        </div>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: "8px" }}>
                          {getAgentTestConfig(selectedAgent.agentKey || (selectedAgent as any).agentDefinition?.key).testActions.map((test) => (
                            <div
                              key={test.id}
                              style={{
                                background: "rgba(14, 18, 28, 0.7)",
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
                                <div style={{ fontSize: "12px", fontWeight: 600, color: "#00E5FF" }}>
                                  {test.label}
                                </div>
                                <div style={{ fontSize: "11px", color: "var(--muted)", marginTop: "2px" }}>
                                  {test.description}
                                </div>
                                <div style={{ fontSize: "11px", color: "#d5c9e2", marginTop: "4px", fontStyle: "italic" }}>
                                  "{test.prompt}"
                                </div>
                              </div>
                              <button
                                onClick={() => {
                                  setTestPrompt(test.prompt);
                                  void handleRunTest(test.prompt);
                                }}
                                disabled={testingAgent}
                                style={{
                                  padding: "6px 14px",
                                  borderRadius: "6px",
                                  background: "rgba(0, 229, 255, 0.14)",
                                  border: "1px solid rgba(0, 229, 255, 0.35)",
                                  color: "#00E5FF",
                                  fontSize: "11.5px",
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
                          background: "rgba(14, 18, 28, 0.7)",
                          border: "1px solid rgba(255, 255, 255, 0.08)",
                          borderRadius: "10px",
                          padding: "16px",
                        }}
                      >
                        <h4 style={{ fontSize: "12px", fontWeight: 700, color: "#f0ebfa", margin: "0 0 8px" }}>
                          Custom Directive Execution
                        </h4>
                        <div style={{ display: "flex", gap: "10px" }}>
                          <textarea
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
                              color: "#f0ebfa",
                              fontSize: "12px",
                              resize: "vertical",
                              fontFamily: "inherit",
                            }}
                          />
                          <button
                            onClick={() => void handleRunTest()}
                            disabled={testingAgent || !testPrompt.trim()}
                            style={{
                              padding: "0 18px",
                              borderRadius: "6px",
                              background: "rgba(0, 229, 255, 0.2)",
                              border: "1px solid rgba(0, 229, 255, 0.4)",
                              color: "#00E5FF",
                              fontSize: "12px",
                              fontWeight: 600,
                              cursor: "pointer",
                              display: "flex",
                              alignItems: "center",
                              gap: "6px",
                              height: "auto",
                            }}
                          >
                            {testingAgent ? <RefreshCw size={13} className="spin" /> : <Send size={13} />} Dispatch
                          </button>
                        </div>
                      </div>

                      {/* Live Execution Result Console */}
                      {testingAgent && (
                        <div style={{ padding: "20px", background: "rgba(0, 229, 255, 0.05)", border: "1px solid rgba(0, 229, 255, 0.2)", borderRadius: "8px", textAlign: "center", color: "#00E5FF", fontSize: "12px", display: "flex", alignItems: "center", justifyContent: "center", gap: "8px" }}>
                          <RefreshCw size={14} className="spin" />
                          <span>Routing through NEXUS Neural Engine & Second Brain Memory Mesh…</span>
                        </div>
                      )}

                      {testResult && !testingAgent && (
                        <div
                          style={{
                            background: "rgba(10, 14, 24, 0.85)",
                            border: testResult.success ? "1px solid rgba(0, 229, 255, 0.3)" : "1px solid rgba(240, 98, 146, 0.3)",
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
                                  color: testResult.success ? "#00E5FF" : "#f06292",
                                  background: testResult.success ? "rgba(0, 229, 255, 0.12)" : "rgba(240, 98, 146, 0.12)",
                                  padding: "3px 8px",
                                  borderRadius: "4px",
                                }}
                              >
                                {testResult.status}
                              </span>
                              <span style={{ fontSize: "11px", color: "var(--muted)" }}>
                                Latency: <strong style={{ color: "#00E5FF" }}>{testResult.latencyMs || 0}ms</strong>
                              </span>
                              <span style={{ fontSize: "10px", color: "#a594fd", background: "rgba(165, 148, 253, 0.1)", padding: "2px 6px", borderRadius: "4px" }}>
                                Memory Mesh Active
                              </span>
                            </div>
                            <button
                              onClick={() => {
                                if (testResult.content) {
                                  void navigator.clipboard.writeText(testResult.content);
                                  addToast({ title: "Copied Output", description: "Worker response copied to clipboard.", type: "info" });
                                }
                              }}
                              style={{ background: "transparent", border: "none", color: "#a594fd", fontSize: "11px", cursor: "pointer" }}
                            >
                              Copy Result
                            </button>
                          </div>

                          <div style={{ fontSize: "12px", color: "#b9e2f8", fontWeight: 600 }}>
                            {testResult.summary}
                          </div>

                          {testResult.content && (
                            <div
                              style={{
                                fontSize: "12px",
                                color: "#f0ebfa",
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
                              <div style={{ fontSize: "11px", fontWeight: 700, color: "#FFD600", marginBottom: "4px" }}>
                                CLARIFICATION REQUIRED:
                              </div>
                              <ul style={{ margin: 0, paddingLeft: "16px", fontSize: "11.5px", color: "#fef08a" }}>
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
                      {/* API Requirements for this Agent */}
                      <div
                        style={{
                          background: "rgba(14, 18, 28, 0.7)",
                          border: "1px solid rgba(255, 255, 255, 0.08)",
                          borderRadius: "10px",
                          padding: "18px",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
                          <Key size={16} style={{ color: "#00E5FF" }} />
                          <h4 style={{ fontSize: "13px", fontWeight: 700, color: "#f0ebfa", margin: 0 }}>
                            Agent API Credentials & Social Tokens
                          </h4>
                        </div>
                        <p style={{ fontSize: "12px", color: "var(--muted)", margin: "0 0 16px" }}>
                          Configure dedicated API keys for {selectedAgent.displayName || selectedAgent.name}. These settings override workspace defaults for this worker.
                        </p>

                        {getAgentTestConfig(selectedAgent.agentKey || (selectedAgent as any).agentDefinition?.key).apiKeysRequired &&
                        getAgentTestConfig(selectedAgent.agentKey || (selectedAgent as any).agentDefinition?.key).apiKeysRequired!.length > 0 ? (
                          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                            {getAgentTestConfig(selectedAgent.agentKey || (selectedAgent as any).agentDefinition?.key).apiKeysRequired!.map((reqKey) => {
                              const currentVal = agentConfigInputs[reqKey.id] || "";
                              return (
                                <div key={reqKey.id}>
                                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "4px" }}>
                                    <label style={{ fontSize: "12px", fontWeight: 600, color: "#d5c9e2" }}>
                                      {reqKey.label}
                                    </label>
                                    <span style={{ fontSize: "10.5px", color: currentVal ? "#69F0AE" : "var(--muted)" }}>
                                      {currentVal ? "Configured" : "Optional"}
                                    </span>
                                  </div>
                                  <NexusInput
                                    id={`agent-key-${reqKey.id}`}
                                    type={reqKey.isSecret ? "password" : "text"}
                                    placeholder={reqKey.placeholder}
                                    value={currentVal}
                                    onChange={(e) => setAgentConfigInputs((prev) => ({ ...prev, [reqKey.id]: e.target.value }))}
                                  />
                                  <span style={{ fontSize: "11px", color: "var(--muted)", display: "block", marginTop: "2px" }}>
                                    {reqKey.helperText}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div style={{ padding: "14px", background: "rgba(0, 229, 255, 0.05)", borderRadius: "6px", color: "#b9e2f8", fontSize: "12px" }}>
                            ℹ️ This specialist uses the workspace universal LLM engine and assigned system tool loop. No third-party API keys are required.
                          </div>
                        )}
                      </div>

                      {/* Reasoning Parameters & Boundaries */}
                      <div
                        style={{
                          background: "rgba(14, 18, 28, 0.7)",
                          border: "1px solid rgba(255, 255, 255, 0.08)",
                          borderRadius: "10px",
                          padding: "18px",
                          display: "flex",
                          flexDirection: "column",
                          gap: "16px",
                        }}
                      >
                        <h4 style={{ fontSize: "13px", fontWeight: 700, color: "#f0ebfa", margin: 0 }}>
                          Operational Boundaries & Reasoning Policy
                        </h4>

                        <div>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "6px" }}>
                            <label style={{ fontSize: "12px", fontWeight: 600, color: "#d5c9e2" }}>
                              Reasoning Temperature: {agentConfigInputs.temperature ?? 0.2}
                            </label>
                            <span style={{ fontSize: "11px", color: "var(--muted)" }}>
                              {(agentConfigInputs.temperature ?? 0.2) <= 0.3 ? "Deterministic" : "Creative Exploration"}
                            </span>
                          </div>
                          <input
                            type="range"
                            min="0"
                            max="1"
                            step="0.1"
                            value={agentConfigInputs.temperature ?? 0.2}
                            onChange={(e) => setAgentConfigInputs((prev) => ({ ...prev, temperature: parseFloat(e.target.value) }))}
                            style={{ width: "100%", accentColor: "#00E5FF" }}
                          />
                        </div>

                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                          <div style={{ padding: "10px", background: "rgba(0,0,0,0.3)", borderRadius: "6px" }}>
                            <div style={{ fontSize: "11px", fontWeight: 600, color: "#a594fd" }}>EXECUTION BOUNDARY</div>
                            <select
                              value={agentConfigInputs.autonomousBoundary ?? "draft_only"}
                              onChange={(e) => setAgentConfigInputs((prev) => ({ ...prev, autonomousBoundary: e.target.value }))}
                              style={{ width: "100%", marginTop: "6px", background: "rgba(10, 14, 24, 0.9)", border: "1px solid rgba(255,255,255,0.15)", color: "#f0ebfa", padding: "6px", borderRadius: "4px", fontSize: "11.5px" }}
                            >
                              <option value="draft_only">Level 0: Draft & Verification Only</option>
                              <option value="autonomous">Level 1: Autonomous Action Loop</option>
                            </select>
                          </div>

                          <div style={{ padding: "10px", background: "rgba(0,0,0,0.3)", borderRadius: "6px" }}>
                            <div style={{ fontSize: "11px", fontWeight: 600, color: "#a594fd" }}>SECOND BRAIN ACCESS</div>
                            <label style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "8px", fontSize: "12px", color: "#f0ebfa", cursor: "pointer" }}>
                              <input
                                type="checkbox"
                                checked={agentConfigInputs.enableMemoryMesh !== false}
                                onChange={(e) => setAgentConfigInputs((prev) => ({ ...prev, enableMemoryMesh: e.target.checked }))}
                              />
                              Query Tenancy Memory
                            </label>
                          </div>
                        </div>

                        <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "10px", marginTop: "8px" }}>
                          {agentConfigSuccess && (
                            <span style={{ fontSize: "12px", color: "#69F0AE", display: "flex", alignItems: "center", gap: "4px" }}>
                              <Check size={13} /> Settings Committed
                            </span>
                          )}
                          <NexusButton type="submit" variant="primary" size="sm" loading={savingAgentConfig}>
                            Save Worker Settings
                          </NexusButton>
                        </div>
                      </div>
                    </form>
                  )}

                  {activeTab === "Overview" && (
                    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
                      <div>
                        <h4 style={{ fontSize: "13px", fontWeight: 700, color: "#a594fd", marginBottom: "8px" }}>
                          ROLE & RESPONSIBILITIES
                        </h4>
                        <p style={{ fontSize: "13px", color: "#d5c9e2", lineHeight: "1.7", margin: 0 }}>
                          {selectedAgent.role}
                        </p>
                      </div>

                      <div>
                        <h4 style={{ fontSize: "13px", fontWeight: 700, color: "#a594fd", marginBottom: "10px" }}>
                          ASSIGNED CAPABILITIES
                        </h4>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                          {(Array.isArray(selectedAgent.capabilities) ? selectedAgent.capabilities : []).map((c: string, idx: number) => (
                            <span
                              key={idx}
                              style={{
                                padding: "4px 10px",
                                borderRadius: "6px",
                                background: "rgba(0, 229, 255, 0.08)",
                                border: "1px solid rgba(0, 229, 255, 0.2)",
                                color: "#00E5FF",
                                fontSize: "11.5px",
                              }}
                            >
                              {c}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div
                        style={{
                          background: "rgba(14, 18, 28, 0.7)",
                          border: "1px solid rgba(255, 255, 255, 0.08)",
                          borderRadius: "10px",
                          padding: "16px",
                        }}
                      >
                        <h4 style={{ fontSize: "13px", fontWeight: 700, color: "#f0ebfa", margin: "0 0 6px" }}>
                          Quick Diagnostic Verification
                        </h4>
                        <p style={{ fontSize: "12px", color: "var(--muted)", margin: "0 0 12px" }}>
                          Domain-specific 1-click test actions for {selectedAgent.displayName || selectedAgent.name}:
                        </p>
                        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                          {getAgentTestConfig(selectedAgent.agentKey || (selectedAgent as any).agentDefinition?.key).testActions.map((test) => (
                            <button
                              key={test.id}
                              onClick={() => {
                                setTestPrompt(test.prompt);
                                void handleRunTest(test.prompt);
                              }}
                              disabled={testingAgent}
                              style={{
                                padding: "6px 12px",
                                borderRadius: "6px",
                                background: "rgba(0, 229, 255, 0.12)",
                                border: "1px solid rgba(0, 229, 255, 0.3)",
                                color: "#00E5FF",
                                fontSize: "11.5px",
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
                      <div style={{ padding: "16px", background: "rgba(14, 18, 28, 0.7)", borderRadius: "10px", border: "1px solid rgba(255, 255, 255, 0.08)" }}>
                        <div style={{ fontSize: "13px", fontWeight: 600, color: "#f0ebfa", marginBottom: "4px" }}>
                          Model Routing Architecture
                        </div>
                        <p style={{ fontSize: "12px", color: "var(--muted)", margin: "0 0 12px" }}>
                          This agent inherits workspace intelligence policy with automated fallback and cryptographic key isolation.
                        </p>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", fontSize: "12px" }}>
                          <div style={{ padding: "10px", background: "rgba(0,0,0,0.3)", borderRadius: "6px" }}>
                            <div style={{ color: "var(--muted)", fontSize: "10.5px" }}>EFFECTIVE PROVIDER</div>
                            <div style={{ color: "#00E5FF", fontWeight: 600, marginTop: "2px" }}>Workspace Default</div>
                          </div>
                          <div style={{ padding: "10px", background: "rgba(0,0,0,0.3)", borderRadius: "6px" }}>
                            <div style={{ color: "var(--muted)", fontSize: "10.5px" }}>REASONING TEMPERATURE</div>
                            <div style={{ color: "#00E5FF", fontWeight: 600, marginTop: "2px" }}>0.2 (Deterministic)</div>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {activeTab === "Plugins" && (
                    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                        <div>
                          <div style={{ fontSize: "13px", fontWeight: 600, color: "#f0ebfa" }}>Authorized Plugins & Tools</div>
                          <div style={{ fontSize: "11px", color: "var(--muted)" }}>Connected accounts whose tools this agent's role can call</div>
                        </div>
                        <Link
                          href={`/app/w/${workspace.id}/connections`}
                          style={{
                            padding: "6px 12px",
                            borderRadius: "6px",
                            background: "rgba(0, 229, 255, 0.12)",
                            border: "1px solid rgba(0, 229, 255, 0.3)",
                            color: "#00E5FF",
                            fontSize: "11px",
                            textDecoration: "none",
                          }}
                        >
                          Manage Connections
                        </Link>
                      </div>

                      {connectors.length > 0 ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                          {connectors.map(c => (
                            <div
                              key={c.id}
                              style={{
                                padding: "12px 14px",
                                background: "rgba(14, 18, 28, 0.7)",
                                borderRadius: "8px",
                                border: "1px solid rgba(255, 255, 255, 0.08)",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                              }}
                            >
                              <div>
                                <div style={{ fontSize: "12.5px", fontWeight: 600, color: "#f0ebfa" }}>
                                  {c.displayName || c.connectorName}
                                </div>
                                <div style={{ fontSize: "11px", color: "var(--muted)" }}>
                                  {c.accountIdentifier || "Active connection"}
                                  {Array.isArray(c.toolKeys) ? ` · ${c.toolKeys.length} tool${c.toolKeys.length === 1 ? "" : "s"}` : ""}
                                </div>
                              </div>
                              <span style={{ fontSize: "10px", color: "#00E5FF", padding: "2px 8px", background: "rgba(0, 229, 255, 0.1)", borderRadius: "4px" }}>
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
                      <div style={{ fontSize: "13px", fontWeight: 600, color: "#f0ebfa" }}>Workspace Tenancy Memory</div>
                      <p style={{ fontSize: "12px", color: "var(--muted)", margin: 0 }}>
                        Records stored in this workspace are automatically queried and provided to this agent during reasoning.
                      </p>
                      <Link
                        href={`/app/w/${workspace.id}/ai`}
                        style={{
                          padding: "8px 12px",
                          borderRadius: "6px",
                          background: "rgba(149, 133, 240, 0.1)",
                          border: "1px solid rgba(149, 133, 240, 0.25)",
                          color: "#c3b5ff",
                          fontSize: "11px",
                          textDecoration: "none",
                          display: "inline-block",
                          width: "fit-content",
                        }}
                      >
                        Inspect Full Workspace Memory Mesh ↗
                      </Link>
                    </div>
                  )}

                  {activeTab === "Runs" && (
                    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                        <div>
                          <div style={{ fontSize: "13px", fontWeight: 600, color: "#f0ebfa" }}>Recent Worker Executions</div>
                          <p style={{ fontSize: "11px", color: "var(--muted)", margin: "2px 0 0" }}>
                            Real database audit trail records from <code style={{ color: "#00E5FF" }}>AgentRun</code> & <code style={{ color: "#00E5FF" }}>ToolExecution</code>.
                          </p>
                        </div>
                        <NexusButton
                          variant="secondary"
                          size="sm"
                          onClick={() => void fetchRuns()}
                          disabled={loadingRuns}
                          style={{ fontSize: "11px", padding: "4px 8px" }}
                        >
                          <RefreshCw size={12} className={loadingRuns ? "spin" : ""} /> Refresh
                        </NexusButton>
                      </div>

                      {loadingRuns && runs.length === 0 ? (
                        <div style={{ padding: "30px", textAlign: "center", color: "var(--muted)", fontSize: "12px" }}>
                          Loading execution audit trail…
                        </div>
                      ) : runs.length === 0 ? (
                        <div style={{ padding: "30px", textAlign: "center", color: "var(--muted)", fontSize: "12px", background: "rgba(14, 18, 28, 0.4)", borderRadius: "8px" }}>
                          No execution runs recorded yet. Use the Workflow Runner on the right to trigger tasks.
                        </div>
                      ) : (
                        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                          {runs.map((r: any) => {
                            let parsedContent = "";
                            try {
                              if (r.data) {
                                const parsed = typeof r.data === "string" ? JSON.parse(r.data) : r.data;
                                parsedContent = parsed.content || parsed.summary || "";
                              }
                            } catch {
                              parsedContent = "";
                            }

                            const isSuccess = r.status === "COMPLETED";

                            return (
                              <div
                                key={r.id}
                                style={{
                                  background: "rgba(14, 18, 28, 0.7)",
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
                                        color: isSuccess ? "#00E5FF" : "#f06292",
                                        padding: "2px 6px",
                                        background: isSuccess ? "rgba(0, 229, 255, 0.12)" : "rgba(240, 98, 146, 0.12)",
                                        borderRadius: "4px",
                                      }}
                                    >
                                      {r.status}
                                    </span>
                                    <span style={{ fontSize: "12px", fontWeight: 600, color: "#f0ebfa" }}>
                                      {r.input}
                                    </span>
                                  </div>
                                  <span style={{ fontSize: "10.5px", color: "var(--muted)" }}>
                                    {new Date(r.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                                  </span>
                                </div>

                                {r.summary && (
                                  <div style={{ fontSize: "11.5px", color: "#b9e2f8" }}>
                                    {r.summary}
                                  </div>
                                )}

                                {r.tools && r.tools.length > 0 && (
                                  <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "2px" }}>
                                    {r.tools.map((t: any) => (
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
                                      fontSize: "11px",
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
                          Retire Node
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
                </div>
              </>
            ) : null}
          </div>

          {/* ──────────────── COLUMN 3: LIVE TEST CONSOLE (RIGHT) ──────────────── */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              background: "rgba(10, 14, 22, 0.8)",
              overflow: "hidden",
            }}
          >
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
                <div style={{ fontSize: "12px", fontWeight: 700, color: "#00E5FF", letterSpacing: "0.06em", display: "flex", alignItems: "center", gap: "6px" }}>
                  <Terminal size={14} /> WORKFLOW RUNNER & DELIVERABLES
                </div>
                <div style={{ fontSize: "11px", color: "var(--muted)" }}>Commercial Autonomous Execution</div>
              </div>
            </div>

            <div style={{ flex: 1, overflowY: "auto", padding: "16px", display: "flex", flexDirection: "column", gap: "14px" }}>
              {/* Dynamic Agent Workflow Directives */}
              <div>
                <div style={{ fontSize: "10.5px", fontWeight: 600, color: "#a594fd", marginBottom: "8px" }}>
                  SPECIALIZED BUSINESS DIRECTIVES
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  {selectedAgent &&
                    getAgentTestConfig(selectedAgent.agentKey || (selectedAgent as any).agentDefinition?.key).workflowPresets.map((preset) => (
                      <button
                        key={preset.id}
                        onClick={() => {
                          setTestPrompt(preset.prompt);
                          void handleRunTest(preset.prompt);
                        }}
                        disabled={testingAgent}
                        style={{
                          padding: "8px 10px",
                          borderRadius: "6px",
                          background: "rgba(18, 24, 36, 0.7)",
                          border: "1px solid rgba(0, 229, 255, 0.2)",
                          color: "#b9e2f8",
                          fontSize: "11px",
                          textAlign: "left",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          cursor: "pointer",
                        }}
                      >
                        <span>{preset.title}</span>
                        <ArrowRight size={11} style={{ color: "#00E5FF" }} />
                      </button>
                    ))}
                </div>
              </div>

              {/* Input Area */}
              <div>
                <label style={{ display: "block", fontSize: "11px", color: "var(--muted)", marginBottom: "6px" }}>
                  Custom Business Workflow Directive
                </label>
                <textarea
                  value={testPrompt}
                  onChange={e => setTestPrompt(e.target.value)}
                  placeholder={`Direct ${selectedAgent ? selectedAgent.displayName || selectedAgent.name : "worker"} on a specific business deliverable…`}
                  rows={3}
                  style={{
                    width: "100%",
                    background: "rgba(8, 11, 18, 0.9)",
                    border: "1px solid rgba(0, 229, 255, 0.25)",
                    borderRadius: "8px",
                    padding: "10px",
                    color: "#f0ebfa",
                    fontSize: "12px",
                    resize: "none",
                    outline: "none",
                  }}
                />
                <NexusButton
                  variant="primary"
                  size="sm"
                  disabled={!testPrompt.trim() || testingAgent}
                  onClick={() => handleRunTest()}
                  style={{ width: "100%", marginTop: "8px" }}
                >
                  {testingAgent ? (
                    <>
                      <RefreshCw size={13} className="spin" />
                      <span>Executing Workflow…</span>
                    </>
                  ) : (
                    <>
                      <Zap size={13} />
                      <span>Execute Workflow Directive</span>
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
                      ? "1px solid rgba(0, 229, 255, 0.3)"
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
                        color: testResult.success ? "#00E5FF" : "#f06292",
                        padding: "2px 6px",
                        background: testResult.success ? "rgba(0, 229, 255, 0.12)" : "rgba(240, 98, 146, 0.12)",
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

                  <div style={{ fontSize: "12px", fontWeight: 600, color: "#f0ebfa" }}>
                    {testResult.summary}
                  </div>

                  <div
                    style={{
                      fontSize: "11.5px",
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
          </div>
        </div>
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
