"use client";

import { startPageRequest } from "@/components/nexus/start-page-request";

import { errorMessage } from "@/lib/error-message";
import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import {
  Activity,
  ChevronRight,
  Cpu,
  Database,
  Plus,
  RefreshCw,
  Save,
  Search,
  Server,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import type { ClientAISettingsViewModel } from "@/lib/ai/store";
import type { ConnectionTestResult, ModelDescriptor } from "@/lib/ai/types";
import type { SafeConnectionViewModel } from "@/lib/ai/connection.service";
import WorkspaceSubpageHeader from "@/components/nexus/WorkspaceSubpageHeader";
import {
  NexusButton,
  NexusInput,
  NexusDialog,
  NexusConfirmDialog,
  useNexusToast,
} from "@/components/nexus/ui";

interface WorkspaceAIClientProps {
  workspace: WorkspaceViewModel;
  initialSettings: ClientAISettingsViewModel;
  currentUserId: string;
}

interface StoredMemoryViewModel {
  id: string;
  content: string;
  summary?: string;
  scope: string;
  type: string;
  importance: string;
  score?: number;
  createdAt: string;
}

const PROVIDER_TYPES = [
  { type: "OPENAI", name: "OpenAI", desc: "Frontier GPT-4o & o1 models for complex tool reasoning", defaultModel: "gpt-4o-mini" },
  { type: "ANTHROPIC", name: "Anthropic", desc: "Claude 3.5 Sonnet / Haiku with native tool use", defaultModel: "claude-opus-5-5" },
  { type: "OPENROUTER", name: "OpenRouter", desc: "Universal gateway to 200+ models with dynamic listing", defaultModel: "meta-llama/llama-3.1-70b-instruct" },
  { type: "NVIDIA", name: "NVIDIA NIM", desc: "Free developer access to Nemotron, Kimi and DeepSeek", defaultModel: "nvidia/nemotron-3-super-120b-a12b" },
  { type: "OLLAMA", name: "Local Ollama", desc: "100% private, offline inference running on localhost", defaultModel: "llama3.1:latest", defaultUrl: "http://127.0.0.1:11434" },
  { type: "OPENAI_COMPATIBLE", name: "OpenAI-Compatible / Custom", desc: "vLLM, LM Studio, Groq, Cerebras, or custom base URL", defaultModel: "custom-model", defaultUrl: "http://127.0.0.1:8000/v1" },
  { type: "GEMINI", name: "Google Gemini", desc: "Free tier with a Google account; Flash models", defaultModel: "gemini-3.6-flash" },
];

export default function WorkspaceAIClient({
  workspace,
}: WorkspaceAIClientProps) {
  const { addToast } = useNexusToast();

  // Active sub-tab in AI settings
  const [activeTab, setActiveTab] = useState<"providers" | "local" | "memory" | "quick">("providers");

  // Multi-Provider Connections
  const [connections, setConnections] = useState<SafeConnectionViewModel[]>([]);
  const [loadingConnections, setLoadingConnections] = useState(true);

  // Add/Edit Provider Dialog
  const [dialogOpen, setDialogOpen] = useState(false);
  const [connName, setConnName] = useState("");
  const [connType, setConnType] = useState<string>("OPENAI");
  const [connApiKey, setConnApiKey] = useState("");
  const [connBaseUrl, setConnBaseUrl] = useState("");
  const [connModel, setConnModel] = useState("gpt-4o-mini");
  const [connIsDefault, setConnIsDefault] = useState(false);
  const [testingInDialog, setTestingInDialog] = useState(false);
  const [dialogTestResult, setDialogTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [savingConn, setSavingConn] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SafeConnectionViewModel | null>(null);
  const [deletingConnection, setDeletingConnection] = useState(false);
  const [discoveredModels, setDiscoveredModels] = useState<Array<{ id: string; displayName?: string }>>([]);
  const [discoveringModels, setDiscoveringModels] = useState(false);

  const dialogVersion = useRef(0);
  const dialogBusy = testingInDialog || discoveringModels || savingConn;

  // Local AI Diagnostics
  const [localChecking, setLocalChecking] = useState(false);
  const [localEndpoint, setLocalEndpoint] = useState("http://127.0.0.1:11434");
  const [localStatus, setLocalStatus] = useState<{
    connected: boolean;
    latencyMs?: number;
    models?: Array<{ id: string; displayName?: string; supportsTools?: boolean }>;
    error?: string;
  } | null>(null);

  // Memory Explorer
  const [memories, setMemories] = useState<StoredMemoryViewModel[]>([]);
  const [memoryQuery, setMemoryQuery] = useState("");
  const [loadingMemories, setLoadingMemories] = useState(true);
  const [newMemoryContent, setNewMemoryContent] = useState("");
  const newMemoryType = "BUSINESS_CONTEXT";
  const [savingMemory, setSavingMemory] = useState(false);



  // Fetch connections on load
  const loadConnections = useCallback(async (signal?: AbortSignal) => {
    if (!signal) setLoadingConnections(true);
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/ai/providers`, { signal });
      const data: { connections?: SafeConnectionViewModel[] } = await res.json();
      if (!signal?.aborted && res.ok && data.connections) {
        setConnections(data.connections);
      }
    } catch (err) {
      if (!signal?.aborted) console.error("Failed to load providers:", err);
    } finally {
      if (!signal?.aborted) setLoadingConnections(false);
    }
  }, [workspace.id]);

  // Fetch memories on load
  const loadMemories = useCallback(async (query = "", signal?: AbortSignal) => {
    if (!signal) setLoadingMemories(true);
    try {
      const url = query
        ? `/api/workspaces/${workspace.id}/ai/memory?q=${encodeURIComponent(query)}`
        : `/api/workspaces/${workspace.id}/ai/memory`;
      const res = await fetch(url, { signal });
      const data: { memories?: StoredMemoryViewModel[] } = await res.json();
      if (!signal?.aborted && res.ok && data.memories) {
        setMemories(data.memories);
      }
    } catch (err) {
      if (!signal?.aborted) console.error("Failed to load memories:", err);
    } finally {
      if (!signal?.aborted) setLoadingMemories(false);
    }
  }, [workspace.id]);

  useEffect(() => {
    return startPageRequest(signal => {
      void loadConnections(signal);
      void loadMemories("", signal);
    });
  }, [loadConnections, loadMemories]);

  const invalidateProbe = (resetModels = true) => {
    dialogVersion.current += 1;
    setDialogTestResult(null);
    if (resetModels) setDiscoveredModels([]);
  };

  const handleOpenAddDialog = () => {
    setConnName("");
    setConnType("OPENAI");
    setConnApiKey("");
    setConnBaseUrl("");
    setConnModel("gpt-4o-mini");
    setConnIsDefault(connections.length === 0);
    invalidateProbe();
    setDialogOpen(true);
  };

  const handleProviderTypeChange = (type: string) => {
    if (type !== connType) setConnApiKey("");
    setConnType(type);
    const preset = PROVIDER_TYPES.find((p) => p.type === type);
    if (preset) {
      setConnModel(preset.defaultModel);
      setConnBaseUrl(preset.defaultUrl || "");
      if (!connName || PROVIDER_TYPES.some((p) => p.name === connName)) {
        setConnName(preset.name);
      }
    }
    invalidateProbe();
  };

  const handleTestInDialog = async () => {
    const version = dialogVersion.current;
    setTestingInDialog(true);
    setDialogTestResult(null);
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/ai/providers/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerType: connType,
          apiKey: connApiKey.trim() || undefined,
          baseUrl: connBaseUrl.trim() || undefined,
          defaultModel: connModel.trim() || undefined,
        }),
      });
      const data: { result?: ConnectionTestResult; error?: string } = await res.json();
      if (version !== dialogVersion.current) return;
      if (res.ok && data.result) {
        setDialogTestResult({
          success: data.result.success,
          message: data.result.success
            ? data.result.message || "Connection successful."
            : data.result.error || "Connection test failed.",
        });
      } else {
        setDialogTestResult({ success: false, message: data.error || "Connection test failed." });
      }
    } catch (err) {
      if (version !== dialogVersion.current) return;
      setDialogTestResult({ success: false, message: errorMessage(err, "Network test failed.") });
    } finally {
      setTestingInDialog(false);
    }
  };

  const handleFetchModels = async () => {
    invalidateProbe();
    const version = dialogVersion.current;
    setDiscoveringModels(true);
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/ai/providers/models`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerType: connType,
          apiKey: connApiKey.trim() || undefined,
          baseUrl: connBaseUrl.trim() || undefined,
        }),
      });
      const data: { models?: ModelDescriptor[]; error?: string } = await res.json();
      if (version !== dialogVersion.current) return;
      if (!res.ok) throw new Error(data.error || "Could not retrieve models from the provider.");
      if (data.models && data.models.length > 0) {
        setDiscoveredModels(data.models);
        setConnModel(data.models[0].id);
        addToast({
          type: "success",
          title: "Models Discovered",
          description: `Retrieved ${data.models.length} model(s) from provider.`,
        });
      } else {
        addToast({
          type: "info",
          title: "Discovery Complete",
          description: "No dynamic models returned. You can enter the Model ID manually.",
        });
      }
    } catch (err) {
      if (version !== dialogVersion.current) return;
      addToast({ type: "error", title: "Discovery Failed", description: errorMessage(err) });
    } finally {
      setDiscoveringModels(false);
    }
  };

  const handleSaveConnection = async () => {
    if (!connName.trim()) {
      addToast({ type: "error", title: "Name Required", description: "Please provide a connection name." });
      return;
    }
    if (connType === "GEMINI" && (!connApiKey.trim() || !connModel.trim())) {
      addToast({ type: "error", title: "Missing details", description: "Enter a Gemini API key and model." });
      return;
    }
    setSavingConn(true);
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/ai/providers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: connName.trim(),
          providerType: connType,
          apiKey: connApiKey.trim() || undefined,
          baseUrl: connBaseUrl.trim() || undefined,
          defaultModel: connModel.trim() || undefined,
          isDefault: connIsDefault,
          verifyBeforeSave: connIsDefault && connType === "GEMINI",
        }),
      });
      const data: { error?: string } = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save provider.");

      addToast({
        type: "success",
        title: "Provider Saved",
        description: `Configured ${connName} securely with AES-256-GCM encryption.`,
      });
      setDialogOpen(false);
      loadConnections();
    } catch (err) {
      addToast({ type: "error", title: "Save Failed", description: errorMessage(err) });
    } finally {
      setSavingConn(false);
    }
  };

  const handleDeleteConnection = async () => {
    if (!deleteTarget) return;
    setDeletingConnection(true);
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/ai/providers/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to remove provider.");
      addToast({ type: "info", title: "Provider Removed", description: `${deleteTarget.name} has been removed from this workspace.` });
      setDeleteTarget(null);
      loadConnections();
    } catch (err) {
      addToast({ type: "error", title: "Delete Failed", description: errorMessage(err) });
    } finally {
      setDeletingConnection(false);
    }
  };

  const handleTestExistingConnection = async (id: string) => {
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/ai/providers/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ connectionId: id }),
      });
      const data: { result?: ConnectionTestResult; error?: string } = await res.json();
      if (res.ok && data.result) {
        if (data.result.success) {
          addToast({
            type: "success",
            title: "Connection Verified",
            description: data.result.message || "Connection successful.",
          });
        } else {
          addToast({
            type: "error",
            title: "Connection Failed",
            description: data.result.error || "Could not reach provider.",
          });
        }
        loadConnections();
      } else {
        throw new Error(data.error || "Connection test failed.");
      }
    } catch (err) {
      addToast({ type: "error", title: "Test Failed", description: errorMessage(err) });
    }
  };

  // Run Local Ollama Diagnostics
  const handleCheckLocalOllama = async () => {
    setLocalChecking(true);
    setLocalStatus(null);
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/ai/providers/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerType: "OLLAMA",
          baseUrl: localEndpoint,
        }),
      });
      const data: { result?: ConnectionTestResult; error?: string } = await res.json();

      // Also discover models
      const modelsRes = await fetch(`/api/workspaces/${workspace.id}/ai/providers/models`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerType: "OLLAMA",
          baseUrl: localEndpoint,
        }),
      });
      const modelsData: { models?: ModelDescriptor[] } = await modelsRes.json();

      if (res.ok && data.result) {
        setLocalStatus({
          connected: data.result.success,
          latencyMs: data.result.latencyMs,
          models: modelsData.models || [],
          error: data.result.error,
        });
      } else {
        setLocalStatus({ connected: false, error: data.error || "Ollama unreachable." });
      }
    } catch (err) {
      setLocalStatus({ connected: false, error: errorMessage(err, "Failed to reach local endpoint.") });
    } finally {
      setLocalChecking(false);
    }
  };

  // Add Memory Record
  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemoryContent.trim()) return;
    setSavingMemory(true);
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/ai/memory`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: newMemoryContent.trim(),
          type: newMemoryType,
          scope: "WORKSPACE",
        }),
      });
      const data: { error?: string } = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save memory.");

      addToast({
        type: "success",
        title: "Memory Recorded",
        description: "Stored in persistent local workspace memory.",
      });
      setNewMemoryContent("");
      loadMemories(memoryQuery);
    } catch (err) {
      addToast({ type: "error", title: "Memory Save Failed", description: errorMessage(err) });
    } finally {
      setSavingMemory(false);
    }
  };

  // Delete Memory Record
  const handleDeleteMemory = async (id: string) => {
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/ai/memory?id=${id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        addToast({ type: "info", title: "Memory Removed", description: "Record removed." });
        loadMemories(memoryQuery);
      }
    } catch (err) {
      addToast({ type: "error", title: "Delete Failed", description: errorMessage(err) });
    }
  };

  return (
    <div className="workspace-subpage-shell">
      <WorkspaceSubpageHeader workspace={workspace} activeTab="ai" />

      <div className="workspace-subpage-container narrow">
        {/* First-timer banner: shown until a provider has passed its test */}
        {!loadingConnections && !connections.some((c) => c.status === "CONNECTED") && (
          <Link
            href={`/app/w/${workspace.id}/setup`}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
              flexWrap: "wrap",
              padding: "14px 18px",
              marginBottom: "24px",
              borderRadius: "12px",
              background: "rgba(78, 205, 196, 0.1)",
              border: "1px solid rgba(78, 205, 196, 0.35)",
              color: "#fff",
              textDecoration: "none",
            }}
          >
            <span style={{ display: "flex", alignItems: "center", gap: "10px", fontSize: "14px", fontWeight: 600 }}>
              <Sparkles size={16} color="#4ecdc4" />
              New to AI keys? Use the 2-minute guide
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: "4px", fontSize: "13px", fontWeight: 600, color: "#4ecdc4" }}>
              Start the guide
              <ChevronRight size={14} />
            </span>
          </Link>
        )}

        {/* Hero Section */}
        <div className="workspace-subpage-hero">
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "16px", flexWrap: "wrap" }}>
            <div>
              <div className="hero-eyebrow">
                <span className="hero-eyebrow-dot" />
                <span>AI Setup</span>
              </div>
              <h1 className="hero-title">AI Providers & Memory</h1>
              <p className="hero-subtitle">
                Connect a model, test its response and manage memory for <strong>{workspace.name}</strong>.
              </p>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <NexusButton
                size="sm"
                variant="primary"
                onClick={handleOpenAddDialog}
                icon={<Plus size={14} />}
              >
                Add Provider
              </NexusButton>
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="provider-switcher" role="group" aria-label="AI settings"
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
            marginBottom: "24px",
            paddingBottom: "8px",
          }}
        >
          <button
            aria-pressed={activeTab === "providers"}
            onClick={() => setActiveTab("providers")}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              padding: "8px 16px",
              borderRadius: "8px",
              background: activeTab === "providers" ? "rgba(78, 205, 196, 0.15)" : "transparent",
              color: activeTab === "providers" ? "#4ecdc4" : "rgba(255, 255, 255, 0.6)",
              border: activeTab === "providers" ? "1px solid rgba(78, 205, 196, 0.3)" : "1px solid transparent",
              fontWeight: 600,
              fontSize: "13px",
              cursor: "pointer",
            }}
          >
            <Server size={14} />
            Providers ({connections.length})
          </button>

          <button
            aria-pressed={activeTab === "local"}
            onClick={() => setActiveTab("local")}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              padding: "8px 16px",
              borderRadius: "8px",
              background: activeTab === "local" ? "rgba(92, 169, 230, 0.15)" : "transparent",
              color: activeTab === "local" ? "#5ca9e6" : "rgba(255, 255, 255, 0.6)",
              border: activeTab === "local" ? "1px solid rgba(92, 169, 230, 0.3)" : "1px solid transparent",
              fontWeight: 600,
              fontSize: "13px",
              cursor: "pointer",
            }}
          >
            <Cpu size={14} />
            Ollama
          </button>

          <button
            aria-pressed={activeTab === "memory"}
            onClick={() => setActiveTab("memory")}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              padding: "8px 16px",
              borderRadius: "8px",
              background: activeTab === "memory" ? "rgba(180, 162, 245, 0.15)" : "transparent",
              color: activeTab === "memory" ? "#b4a2f5" : "rgba(255, 255, 255, 0.6)",
              border: activeTab === "memory" ? "1px solid rgba(180, 162, 245, 0.3)" : "1px solid transparent",
              fontWeight: 600,
              fontSize: "13px",
              cursor: "pointer",
            }}
          >
            <Database size={14} />
            Memory ({memories.length})
          </button>
        </div>

        {/* TAB 1: CONFIGURED PROVIDERS */}
        {activeTab === "providers" && (
          <div>
            {loadingConnections ? (
              <div style={{ padding: "40px", textAlign: "center", color: "rgba(255, 255, 255, 0.4)" }}>
                Loading provider connections...
              </div>
            ) : connections.length === 0 ? (
              <div
                style={{
                  background: "rgba(14, 15, 24, 0.5)",
                  border: "1px dashed rgba(255, 255, 255, 0.15)",
                  borderRadius: "16px",
                  padding: "48px 24px",
                  textAlign: "center",
                }}
              >
                <div style={{ color: "rgba(255, 255, 255, 0.3)", marginBottom: "16px" }}>
                  <Server size={42} style={{ margin: "0 auto" }} />
                </div>
                <h3 style={{ fontSize: "16px", fontWeight: 600, color: "#fff", marginBottom: "8px" }}>
                  No Dedicated Providers Configured
                </h3>
                <p style={{ fontSize: "13px", color: "rgba(255, 255, 255, 0.5)", maxWidth: "460px", margin: "0 auto 20px" }}>
                  Connect your OpenAI, Anthropic, OpenRouter, NVIDIA, or Local Ollama instance. Your API keys are encrypted server-side with AES-256-GCM and never exposed to the client.
                </p>
                <NexusButton onClick={handleOpenAddDialog} icon={<Plus size={14} />}>
                  Connect First AI Provider
                </NexusButton>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                {connections.map((conn) => {
                  const statusColor =
                    conn.status === "CONNECTED"
                      ? "#4ecdc4"
                      : conn.status === "INVALID_KEY" || conn.status === "UNREACHABLE"
                      ? "#f87171"
                      : "#dfb271";

                  return (
                    <div
                      key={conn.id}
                      className={`nexus-provider-card ${conn.isDefault ? "is-default" : ""}`}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "16px",
                        flexWrap: "wrap",
                      }}
                    >
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "6px" }}>
                          <span style={{ fontWeight: 700, fontSize: "15px", color: "#fff" }}>
                            {conn.name}
                          </span>
                          <span
                            style={{
                              fontSize: "10px",
                              fontWeight: 700,
                              padding: "2px 8px",
                              borderRadius: "4px",
                              background: "rgba(255, 255, 255, 0.08)",
                              color: "rgba(255, 255, 255, 0.7)",
                              textTransform: "uppercase",
                            }}
                          >
                            {conn.providerType}
                          </span>
                          {conn.isDefault && (
                            <span
                              style={{
                                fontSize: "10px",
                                fontWeight: 700,
                                padding: "2px 8px",
                                borderRadius: "4px",
                                background: "rgba(78, 205, 196, 0.15)",
                                color: "#4ecdc4",
                                border: "1px solid rgba(78, 205, 196, 0.3)",
                              }}
                            >
                              WORKSPACE DEFAULT
                            </span>
                          )}
                        </div>

                        <div style={{ display: "flex", alignItems: "center", gap: "14px", fontSize: "12px", color: "rgba(255, 255, 255, 0.5)" }}>
                          <span>
                            Model: <strong style={{ color: "#fff" }}>{conn.models[0]?.modelId || "Auto"}</strong>
                          </span>
                          {conn.maskedKey && (
                            <span>
                              Key: <code style={{ color: "#dfb271" }}>{conn.maskedKey}</code>
                            </span>
                          )}
                          {conn.baseUrl && (
                            <span>
                              Base URL: <code style={{ color: "#b4a2f5" }}>{conn.baseUrl}</code>
                            </span>
                          )}
                        </div>

                        {conn.lastErrorMessage && (
                          <div style={{ marginTop: "6px", fontSize: "11px", color: "#f87171" }}>
                            {conn.lastErrorMessage}
                          </div>
                        )}
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                        <span
                          className="nexus-provider-status"
                          style={{
                            color: statusColor,
                            border: `1px solid ${statusColor}44`,
                          }}
                        >
                          <span
                            className={`status-dot ${conn.status === "CONNECTED" ? "connected" : ""}`}
                            style={{
                              background: statusColor,
                            }}
                          />
                          {conn.status}
                        </span>

                        <NexusButton
                          size="sm"
                          variant="secondary"
                          onClick={() => handleTestExistingConnection(conn.id)}
                          icon={<Activity size={12} />}
                        >
                          Test
                        </NexusButton>

                        <NexusButton
                          size="sm"
                          variant="danger"
                              onClick={() => setDeleteTarget(conn)}
                          icon={<Trash2 size={12} />}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: LOCAL AI / OLLAMA */}
        {activeTab === "local" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
            <div
              style={{
                background: "rgba(14, 15, 24, 0.6)",
                border: "1px solid rgba(255, 255, 255, 0.08)",
                borderRadius: "16px",
                padding: "24px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "8px" }}>
                <Cpu size={20} color="#5ca9e6" />
                <h3 style={{ fontSize: "16px", fontWeight: 600, color: "#fff" }}>
                  Local Runtime Reachability
                </h3>
              </div>
              <p style={{ fontSize: "13px", color: "rgba(255, 255, 255, 0.6)", marginBottom: "18px" }}>
                NEXUS supports fully local and private model inference using Ollama or any local OpenAI-compatible endpoint. No API keys or external internet connectivity required.
              </p>

              <div style={{ display: "flex", gap: "10px", marginBottom: "16px" }}>
                <div style={{ flex: 1 }}>
                  <NexusInput
                    label="Local Ollama Host / Port"
                    value={localEndpoint}
                    onChange={(e) => setLocalEndpoint(e.target.value)}
                    placeholder="http://127.0.0.1:11434"
                  />
                </div>
                <div style={{ alignSelf: "flex-end" }}>
                  <NexusButton
                    onClick={handleCheckLocalOllama}
                    disabled={localChecking}
                    icon={localChecking ? <RefreshCw size={14} className="spin" /> : <Activity size={14} />}
                  >
                    {localChecking ? "Testing..." : "Detect Local AI"}
                  </NexusButton>
                </div>
              </div>

              {localStatus && (
                <div
                  style={{
                    background: localStatus.connected ? "rgba(78, 205, 196, 0.08)" : "rgba(248, 113, 113, 0.08)",
                    border: `1px solid ${localStatus.connected ? "rgba(78, 205, 196, 0.3)" : "rgba(248, 113, 113, 0.3)"}`,
                    borderRadius: "12px",
                    padding: "16px",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
                    <span
                      style={{
                        fontSize: "12px",
                        fontWeight: 700,
                        color: localStatus.connected ? "#4ecdc4" : "#f87171",
                      }}
                    >
                      {localStatus.connected ? "LOCAL RUNTIME DETECTED" : "OFFLINE / UNREACHABLE"}
                    </span>
                    {localStatus.latencyMs !== undefined && (
                      <span style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.5)" }}>
                        ({localStatus.latencyMs}ms response)
                      </span>
                    )}
                  </div>

                  {localStatus.connected ? (
                    <div>
                      <p style={{ fontSize: "12px", color: "rgba(255, 255, 255, 0.7)", marginBottom: "8px" }}>
                        Installed Models ({localStatus.models?.length || 0}):
                      </p>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                        {localStatus.models?.map((m) => (
                          <span
                            key={m.id}
                            style={{
                              background: "rgba(255, 255, 255, 0.08)",
                              padding: "4px 8px",
                              borderRadius: "6px",
                              fontSize: "11px",
                              fontFamily: "monospace",
                              color: "#fff",
                            }}
                          >
                            {m.id} {m.supportsTools ? "⚡ (Tools Supported)" : ""}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p style={{ fontSize: "12px", color: "#f87171" }}>
                      {localStatus.error || "Ensure Ollama is started locally (`ollama serve`)."}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div
              style={{
                background: "rgba(14, 15, 24, 0.4)",
                border: "1px solid rgba(255, 255, 255, 0.06)",
                borderRadius: "16px",
                padding: "20px 24px",
              }}
            >
              <h4 style={{ fontSize: "14px", fontWeight: 600, color: "#fff", marginBottom: "8px" }}>
                Quick Ollama Setup
              </h4>
              <p style={{ fontSize: "12px", color: "rgba(255, 255, 255, 0.6)", lineHeight: "1.6" }}>
                1. Download Ollama from <strong>ollama.com</strong>.<br />
                2. Run <code>ollama pull llama3.1</code> (recommended for native tool calling).<br />
                3. Click &quot;Detect Local AI&quot; above or add it as a provider to route commands locally.
              </p>
            </div>
          </div>
        )}

        {/* TAB 3: LOCAL SCOPED MEMORY */}
        {activeTab === "memory" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
            {/* Memory Search & New Record */}
            <div
              style={{
                background: "rgba(14, 15, 24, 0.6)",
                border: "1px solid rgba(255, 255, 255, 0.08)",
                borderRadius: "16px",
                padding: "20px 24px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "16px" }}>
                <NexusInput
                  placeholder="Search stored workspace memories..."
                  value={memoryQuery}
                  onChange={(e) => {
                    setMemoryQuery(e.target.value);
                    loadMemories(e.target.value);
                  }}
                  leftIcon={<Search size={14} />}
                />
              </div>

              <form onSubmit={handleAddMemory} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <NexusInput
                  placeholder="Remember: e.g. 'Our fiscal year begins in April' or 'Invoices require approval above 5,000 SGD'"
                  value={newMemoryContent}
                  onChange={(e) => setNewMemoryContent(e.target.value)}
                />
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.4)" }}>
                    Stored locally in SQLite with strict workspace tenancy. Filtered against secrets.
                  </span>
                  <NexusButton
                    type="submit"
                    size="sm"
                    disabled={savingMemory || !newMemoryContent.trim()}
                    icon={<Save size={12} />}
                  >
                    {savingMemory ? "Saving..." : "Save Memory"}
                  </NexusButton>
                </div>
              </form>
            </div>

            {/* Memory Items List */}
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {loadingMemories ? (
                <div style={{ padding: "30px", textAlign: "center", color: "rgba(255, 255, 255, 0.4)" }}>
                  Searching local memory...
                </div>
              ) : memories.length === 0 ? (
                <div
                  style={{
                    padding: "36px",
                    textAlign: "center",
                    border: "1px dashed rgba(255, 255, 255, 0.1)",
                    borderRadius: "12px",
                    color: "rgba(255, 255, 255, 0.4)",
                    fontSize: "13px",
                  }}
                >
                  No persistent memories stored yet. Agents record important facts as you collaborate.
                </div>
              ) : (
                memories.map((m) => (
                  <div
                    key={m.id}
                    style={{
                      background: "rgba(14, 15, 24, 0.5)",
                      border: "1px solid rgba(255, 255, 255, 0.08)",
                      borderRadius: "12px",
                      padding: "14px 18px",
                      display: "flex",
                      alignItems: "flex-start",
                      justifyContent: "space-between",
                      gap: "12px",
                    }}
                  >
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "6px" }}>
                        <span
                          style={{
                            fontSize: "10px",
                            fontWeight: 700,
                            padding: "2px 6px",
                            borderRadius: "4px",
                            background: "rgba(180, 162, 245, 0.15)",
                            color: "#b4a2f5",
                          }}
                        >
                          {m.scope}
                        </span>
                        <span
                          style={{
                            fontSize: "10px",
                            fontWeight: 700,
                            padding: "2px 6px",
                            borderRadius: "4px",
                            background: "rgba(255, 255, 255, 0.06)",
                            color: "rgba(255, 255, 255, 0.6)",
                          }}
                        >
                          {m.type}
                        </span>
                        <span style={{ fontSize: "10px", color: "rgba(255, 255, 255, 0.4)" }}>
                          {new Date(m.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                      <p style={{ fontSize: "13px", color: "#fff", lineHeight: "1.5" }}>
                        {m.content}
                      </p>
                    </div>

                    <NexusButton
                      size="sm"
                      variant="ghost"
                      onClick={() => handleDeleteMemory(m.id)}
                      icon={<Trash2 size={12} color="#f87171" />}
                    />
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Centered Add Provider Dialog */}
      <NexusDialog
        isOpen={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title="Connect AI Provider"
        eyebrow="UNIVERSAL RUNTIME SETUP"
        description="Add a provider connection. Credentials are encrypted server-side with AES-256-GCM."
        size="lg"
        footer={
          <div style={{ display: "flex", justifyContent: "space-between", width: "100%", alignItems: "center" }}>
            <NexusButton
              variant="secondary"
              size="sm"
              onClick={handleTestInDialog}
              disabled={dialogBusy}
              icon={testingInDialog ? <RefreshCw size={12} className="spin" /> : <Activity size={12} />}
            >
              {testingInDialog ? "Testing..." : "Test Connection"}
            </NexusButton>

            <div style={{ display: "flex", gap: "8px" }}>
              <NexusButton variant="ghost" size="sm" onClick={() => setDialogOpen(false)}>
                Cancel
              </NexusButton>
              <NexusButton
                size="sm"
                onClick={handleSaveConnection}
                disabled={dialogBusy}
                icon={<Save size={12} />}
              >
                {savingConn ? "Saving..." : "Save Provider"}
              </NexusButton>
            </div>
          </div>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div>
            <label style={{ fontSize: "12px", fontWeight: 600, color: "rgba(255, 255, 255, 0.7)", marginBottom: "6px", display: "block" }}>
              Provider Type
            </label>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: "8px" }}>
              {PROVIDER_TYPES.map((pt) => (
                <button
                  key={pt.type}
                  type="button"
                  onClick={() => handleProviderTypeChange(pt.type)}
                  style={{
                    padding: "8px 10px",
                    borderRadius: "8px",
                    background: connType === pt.type ? "rgba(78, 205, 196, 0.15)" : "rgba(255, 255, 255, 0.04)",
                    border: `1px solid ${connType === pt.type ? "rgba(78, 205, 196, 0.4)" : "rgba(255, 255, 255, 0.08)"}`,
                    color: connType === pt.type ? "#4ecdc4" : "#fff",
                    fontSize: "12px",
                    fontWeight: 600,
                    cursor: "pointer",
                    textAlign: "center",
                  }}
                >
                  {pt.name}
                </button>
              ))}
            </div>
          </div>

          <NexusInput
            label="Connection Name"
            placeholder="e.g. OpenAI Production, Ollama Local"
            value={connName}
            onChange={(e) => setConnName(e.target.value)}
          />

          {connType !== "OLLAMA" && (
            <NexusInput
              label="API Key"
              type="password"
              placeholder="Paste secret key (will be encrypted)"
              value={connApiKey}
              onChange={(e) => { invalidateProbe(); setConnApiKey(e.target.value); }}
            />
          )}

          {(connType === "OLLAMA" || connType === "OPENAI_COMPATIBLE" || connType === "NVIDIA" || connType === "CUSTOM") && (
            <NexusInput
              label="Base URL"
              placeholder={connType === "OLLAMA" ? "http://127.0.0.1:11434" : "https://..."}
              value={connBaseUrl}
              onChange={(e) => { invalidateProbe(); setConnBaseUrl(e.target.value); }}
            />
          )}

          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
              <label style={{ fontSize: "12px", fontWeight: 600, color: "rgba(255, 255, 255, 0.7)" }}>
                Selected Model
              </label>
              <button
                type="button"
                onClick={handleFetchModels}
                disabled={dialogBusy}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "#4ecdc4",
                  fontSize: "11px",
                  fontWeight: 600,
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: "4px",
                }}
              >
                <RefreshCw size={10} className={discoveringModels ? "spin" : ""} />
                {discoveringModels ? "Discovering..." : "Discover Models"}
              </button>
            </div>

            {discoveredModels.length > 0 ? (
              <select
                value={connModel}
                onChange={(e) => { invalidateProbe(false); setConnModel(e.target.value); }}
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  background: "rgba(255, 255, 255, 0.05)",
                  border: "1px solid rgba(255, 255, 255, 0.15)",
                  color: "#fff",
                  fontSize: "13px",
                }}
              >
                {discoveredModels.map((m) => (
                  <option key={m.id} value={m.id} style={{ background: "#111" }}>
                    {m.displayName || m.id}
                  </option>
                ))}
              </select>
            ) : (
              <NexusInput
                placeholder="Model ID, e.g. gpt-4o-mini, llama3.1"
                value={connModel}
                onChange={(e) => { invalidateProbe(false); setConnModel(e.target.value); }}
              />
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <input
              type="checkbox"
              id="isDefaultCheckbox"
              checked={connIsDefault}
              onChange={(e) => setConnIsDefault(e.target.checked)}
              style={{ cursor: "pointer" }}
            />
            <label htmlFor="isDefaultCheckbox" style={{ fontSize: "12px", color: "rgba(255, 255, 255, 0.8)", cursor: "pointer" }}>
              Set as workspace default provider
            </label>
          </div>

          {connType === "GEMINI" && (
            <p style={{ margin: 0, fontSize: "12px", color: "#c4cad2" }}>
              {discoveredModels.length === 0 && "The preset is a suggestion. Discover models to see what your key can access. "}
              Testing or saving a default sends a short text request to this model. Tool calls are checked separately during use.
            </p>
          )}
          {dialogTestResult && (
            <div
              style={{
                padding: "10px 14px",
                borderRadius: "8px",
                background: dialogTestResult.success ? "rgba(78, 205, 196, 0.1)" : "rgba(248, 113, 113, 0.1)",
                border: `1px solid ${dialogTestResult.success ? "rgba(78, 205, 196, 0.3)" : "rgba(248, 113, 113, 0.3)"}`,
                fontSize: "12px",
                color: dialogTestResult.success ? "#4ecdc4" : "#f87171",
              }}
            >
              {dialogTestResult.message}
            </div>
          )}
        </div>
      </NexusDialog>

      <NexusConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => !deletingConnection && setDeleteTarget(null)}
        onConfirm={handleDeleteConnection}
        title={deleteTarget ? `Remove ${deleteTarget.name}?` : "Remove AI provider?"}
        eyebrow="REMOVE PROVIDER CONNECTION"
        description="This removes the encrypted provider credentials for this workspace. Agents using this provider will need another configured runtime before they can respond."
        confirmText="Remove provider"
        cancelText="Keep provider"
        variant="danger"
        loading={deletingConnection}
      />
    </div>
  );
}
