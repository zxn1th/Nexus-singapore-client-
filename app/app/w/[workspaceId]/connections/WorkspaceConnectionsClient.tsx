"use client";

import { useEffect, useState, useMemo } from "react";
import {
  Plug,
  Search,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  ExternalLink,
  ShieldCheck,
  ShieldAlert,
  Key,
  Users,
  Lock,
  ArrowRight,
  Info,
  Sliders,
  Trash2,
  Globe,
  Database,
  Briefcase,
  Mail,
  Calendar,
  FolderGit2,
  MessageSquare,
  FileText,
  DollarSign,
  CloudSun,
  BookOpen,
  Copy,
  Check,
  Plus,
} from "lucide-react";
import Link from "next/link";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import WorkspaceSubpageHeader from "@/components/nexus/WorkspaceSubpageHeader";
import {
  NexusButton,
  NexusInput,
  NexusCheckbox,
  NexusDialog,
  NexusConfirmDialog,
  NexusScrollArea,
  useNexusToast,
} from "@/components/nexus/ui";
import { CONNECTOR_DOCS } from "@/lib/nexus/connectors/docs/connector-docs";
import { dedupeConnectionsByAccount } from "@/lib/nexus/connectors/connection-dedupe";

interface ConnectorDefinition {
  id: string;
  key: string;
  name: string;
  description: string;
  category: string;
  authType: string;
  status: "ACTIVE" | "BETA" | "COMING_SOON" | "DISABLED";
  iconKey?: string;
  docsUrl?: string;
  toolsCount: number;
  tools: Array<{
    key: string;
    name: string;
    description: string;
    actionClass: string;
    riskLevel: string;
  }>;
}

interface WorkspaceConnection {
  id: string;
  workspaceId: string;
  connectorKey: string;
  connectorName: string;
  category: string;
  authType: string;
  displayName: string;
  accountIdentifier?: string;
  status:
    | "CONNECTED"
    | "EXPIRED"
    | "REAUTH_REQUIRED"
    | "DISCONNECTED"
    | "ERROR"
    | "RATE_LIMITED"
    | "PERMISSION_REVOKED"
    | "CONFIGURATION_REQUIRED";
  lastVerifiedAt?: string;
  lastSuccessfulAt?: string;
  lastErrorCode?: string;
  lastErrorMessage?: string;
  scopes: string[];
  tools: Array<{
    key: string;
    name: string;
    description: string;
    actionClass: string;
    riskLevel: string;
  }>;
  agentPermissions: Array<{
    agentDeploymentId: string;
    agentName: string;
    agentKey: string;
    allowedToolKeys: string[];
    status: string;
  }>;
}

import type { AgentDeploymentViewModel } from "@/lib/workspaces/agent-types";
import { connectionHealth, type ConnectionHealthKind } from "@/lib/nexus/connectors/connection-health";

const RED_TONE = { background: "rgba(239, 68, 68, 0.15)", color: "#f87171", border: "1px solid rgba(239, 68, 68, 0.3)" };
/** Badge colours per connection state: green connected, amber busy, red for anything the user must fix. */
const HEALTH_TONE: Record<ConnectionHealthKind, { background: string; color: string; border: string }> = {
  connected: { background: "rgba(16, 185, 129, 0.15)", color: "#34d399", border: "1px solid rgba(16, 185, 129, 0.3)" },
  busy: { background: "rgba(245, 158, 11, 0.15)", color: "#fbbf24", border: "1px solid rgba(245, 158, 11, 0.3)" },
  error: RED_TONE,
  reconnect: RED_TONE,
  permission: RED_TONE,
  not_connected: { background: "rgba(255, 255, 255, 0.05)", color: "#94a3b8", border: "1px solid rgba(255, 255, 255, 0.08)" },
};

import { featureAvailable } from "@/lib/nexus/product-profile";

const CATEGORIES = [
  { id: "ALL", label: "All Integrations" },
  { id: "PRODUCTIVITY", label: "Productivity", icon: Calendar },
  { id: "TRAVEL", label: "Travel", icon: Globe },
  { id: "FINANCE", label: "Finance & Banking", icon: DollarSign },
  { id: "COMMUNICATION", label: "Communication", icon: Mail },
  { id: "COMMERCE", label: "Food, Lifestyle & Shopping", icon: Briefcase },
  { id: "STORAGE", label: featureAvailable("safety") ? "Construction & Project Systems" : "Files & Storage", icon: FolderGit2 },
  { id: "DEVELOPMENT", label: "Developer & Custom API", icon: FolderGit2 },
  { id: "PUBLIC_APIS", label: "Public Intelligence", icon: Globe },
];

/** Sample questions for the "Start here" strip; each opens the NEXUS chat with the question typed in. */
const TRY_IT_PROMPTS: Record<string, string> = {
  public_weather: "What's the weather in Singapore this afternoon?",
  public_fx: "Convert 100 SGD to Malaysian ringgit",
  public_browser: "Search the web for this year's CPF contribution rates",
  public_wikipedia: "Tell me about Gardens by the Bay",
  transit_rail_maps: "How do I get from Jurong East to Raffles Place by MRT?",
  grab_food: "Find chicken rice delivery near Tampines",
  grab_ride: "Get me ride links to Changi Airport Terminal 3",
  lifestyle_shopping: "Add milk, eggs and bread to my shopping list",
  travel_links: "Find hotels in Penang for 2 nights next weekend",
  shop_cart: "Find running shoes on allbirds.com",
  hdb_flat: "What is a 4-room HDB flat in Punggol worth?",
  site_safety: "Do a risk assessment for erecting a tubular scaffold",
  paynow_invoices: "Who hasn't paid me yet?",
};

/** No-login integrations that have their own page, opened from their card (path under /app/w/<id>/). */
const OPEN_PAGES: Record<string, string> = {
  site_safety: "safety",
  paynow_invoices: "invoices",
  lifestyle_shopping: "shopping",
};

/** Card order: works now, then connected, then ready to connect, and Coming Soon last. */
/** What each Google sign-in lets NEXUS do, in plain words, shown before the person signs in. */
const GOOGLE_PERMISSIONS: Record<string, string> = {
  google_gmail: "Reads your emails and writes replies as drafts. NEXUS never sends an email until you press Approve.",
  google_calendar: "Reads your calendar for your morning summary and adds events when you ask. Inviting other people or deleting an event always needs your approval.",
  google_drive: "Reads your Drive files so you can ask about them. Read-only: NEXUS can't change or delete anything.",
};

function cardRank(def: ConnectorDefinition, connections: WorkspaceConnection[]): number {
  if (def.status === "COMING_SOON") return 3;
  if (def.authType === "NO_AUTH") return 0;
  if (connections.some((c) => c.connectorKey === def.key && c.status === "CONNECTED")) return 1;
  return 2;
}

export default function WorkspaceConnectionsClient({
  workspace,
}: {
  workspace: WorkspaceViewModel;
}) {
  const { addToast } = useNexusToast();
  const [definitions, setDefinitions] = useState<ConnectorDefinition[]>([]);
  const [connections, setConnections] = useState<WorkspaceConnection[]>([]);
  const [deployments, setDeployments] = useState<AgentDeploymentViewModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "CONNECTED" | "AVAILABLE" | "COMING_SOON">("ALL");

  // Modals state
  const [activeDialog, setActiveDialog] = useState<"CONNECT_KEY" | "CONNECT_OAUTH" | "PERMISSIONS" | null>(null);
  const [selectedDefinition, setSelectedDefinition] = useState<ConnectorDefinition | null>(null);
  const [selectedConnection, setSelectedConnection] = useState<WorkspaceConnection | null>(null);
  const [disconnectTarget, setDisconnectTarget] = useState<WorkspaceConnection | null>(null);
  const [docsModalConnectorKey, setDocsModalConnectorKey] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Form states
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [displayNameInput, setDisplayNameInput] = useState("");
  const [configInput, setConfigInput] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Agent permissions state: { [deploymentId]: string[] (allowed tool keys) }
  const [agentToolSelections, setAgentToolSelections] = useState<Record<string, string[]>>({});

  const fetchData = async () => {
    setLoading(true);
    try {
      const [defsRes, connsRes, depsRes] = await Promise.all([
        fetch("/api/connectors"),
        fetch(`/api/workspaces/${workspace.id}/connectors`),
        fetch(`/api/workspaces/${workspace.id}/workforce`),
      ]);

      if (defsRes.ok) {
        const defsData = (await defsRes.json()) as any;
        setDefinitions(defsData.definitions || []);
      }
      if (connsRes.ok) {
        const connsData = (await connsRes.json()) as any;
        setConnections(connsData.connections || []);
      }
      if (depsRes.ok) {
        const depsData = (await depsRes.json()) as any;
        setDeployments(depsData.deployments || []);
      }
    } catch (err) {
      console.error("Failed to load connectors:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [workspace.id]);

  // Derived metrics
  // Older reconnects left duplicate rows for one account; count each account once
  const activeCount = dedupeConnectionsByAccount(connections).filter((c) => c.status === "CONNECTED").length;
  const totalToolsCount = useMemo(() => {
    const connectedKeys = new Set(
      connections.filter((c) => c.status === "CONNECTED").map((c) => c.connectorKey)
    );
    return definitions
      .filter((d) => connectedKeys.has(d.key) || d.authType === "NO_AUTH")
      .reduce((sum, d) => sum + d.toolsCount, 0);
  }, [connections, definitions]);

  // Filtered definitions
  const filtered = useMemo(() => {
    return definitions.filter((def) => {
      // Category filter
      if (selectedCategory !== "ALL" && def.category !== selectedCategory) return false;

      // Search filter
      if (search.trim()) {
        const q = search.toLowerCase();
        const matches =
          def.name.toLowerCase().includes(q) ||
          def.description.toLowerCase().includes(q) ||
          def.key.toLowerCase().includes(q);
        if (!matches) return false;
      }

      // Status filter
      const activeConn = connections.find(
        (c) => c.connectorKey === def.key && c.status === "CONNECTED"
      );
      const isOpenAndActive = def.authType === "NO_AUTH" && def.status !== "COMING_SOON";
      if (statusFilter === "CONNECTED" && !activeConn && !isOpenAndActive) return false;
      if (statusFilter === "AVAILABLE" && (activeConn || def.status === "COMING_SOON")) return false;
      if (statusFilter === "COMING_SOON" && def.status !== "COMING_SOON") return false;

      return true;
    }).sort((a, b) => cardRank(a, connections) - cardRank(b, connections));
  }, [definitions, connections, selectedCategory, search, statusFilter]);

  // "Start here": connectors that work the moment NEXUS is installed, each with a sample question.
  const instantConnectors = useMemo(
    () =>
      definitions.filter(
        (d) => d.authType === "NO_AUTH" && d.status !== "COMING_SOON" && TRY_IT_PROMPTS[d.key]
      ),
    [definitions]
  );
  const showStartHere = !loading && instantConnectors.length > 0 && !search.trim() && selectedCategory === "ALL" && statusFilter === "ALL";

  // Handle open connect dialog
  const handleOpenConnect = (def: ConnectorDefinition) => {
    setSelectedDefinition(def);
    setDisplayNameInput(def.name);
    setApiKeyInput("");
    setConfigInput("");
    setFeedbackMessage(null);

    if (def.authType === "OAUTH2") {
      setActiveDialog("CONNECT_OAUTH");
    } else {
      setActiveDialog("CONNECT_KEY");
    }
  };

  // Submit API key connection
  const handleSubmitApiKey = async () => {
    if (!selectedDefinition) return;
    setActionLoading(true);
    setFeedbackMessage(null);

    try {
      let configObj: Record<string, any> | undefined;
      if (configInput.trim()) {
        try {
          configObj = JSON.parse(configInput);
        } catch {
          setFeedbackMessage({ type: "error", text: "Configuration must be valid JSON." });
          setActionLoading(false);
          return;
        }
      }

      const res = await fetch(`/api/workspaces/${workspace.id}/connectors`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          connectorKey: selectedDefinition.key,
          displayName: displayNameInput || selectedDefinition.name,
          credentials: { apiKey: apiKeyInput },
          config: configObj,
        }),
      });

      const data = (await res.json()) as any;
      if (!res.ok) {
        throw new Error(data.error || "Connection test failed.");
      }

      setFeedbackMessage({ type: "success", text: data.message || "Connected successfully!" });
      await fetchData();
      setTimeout(() => {
        setActiveDialog(null);
      }, 1000);
    } catch (err: any) {
      setFeedbackMessage({ type: "error", text: err.message });
    } finally {
      setActionLoading(false);
    }
  };

  // Start OAuth Authorization. The sign-in happens in the system browser (the desktop app opens
  // new windows there), so this page waits for the new connection to appear and refreshes itself.
  const handleStartOAuth = async () => {
    if (!selectedDefinition) return;
    const def = selectedDefinition;
    const before = new Set(connections.filter((c) => c.connectorKey === def.key).map((c) => c.id));
    setActionLoading(true);
    try {
      const res = await fetch(`/api/connectors/oauth/authorize/${def.key}?workspaceId=${workspace.id}&format=json`);
      const data = (await res.json().catch(() => ({}))) as any;
      if (!res.ok || !data.authorizationUrl) throw new Error(data.error || "Could not start the sign-in.");
      const opened = window.open(data.authorizationUrl, "_blank", "noopener");
      if (!opened) window.location.href = data.authorizationUrl; // pop-up blocked: same tab (web version)
      setActiveDialog(null);
      addToast({ type: "info", title: `Finish signing in to ${def.name}`, description: "Complete the sign-in in your browser. This page updates by itself when the account is connected." });
      const startedAt = Date.now();
      const WAIT_MS = 4 * 60 * 1000;
      const poll = async () => {
        try {
          const r = await fetch(`/api/workspaces/${workspace.id}/connectors`);
          if (r.ok) {
            const body = (await r.json()) as any;
            const fresh = (body.connections || []).find(
              (c: WorkspaceConnection) => c.connectorKey === def.key && !before.has(c.id) && connectionHealth(c.status, c.lastErrorCode).kind !== "not_connected"
            );
            if (fresh) {
              await fetchData();
              addToast({ type: "success", title: `${def.name} connected`, description: fresh.accountIdentifier ? `Account: ${fresh.accountIdentifier}` : undefined });
              return;
            }
          }
        } catch {
          // network hiccup: keep waiting
        }
        if (Date.now() - startedAt < WAIT_MS) setTimeout(() => void poll(), 3000);
      };
      setTimeout(() => void poll(), 3000);
    } catch (err: any) {
      addToast({ type: "error", title: "Sign-in could not start", description: err?.message || String(err) });
    } finally {
      setActionLoading(false);
    }
  };

  // Open manage & permissions dialog
  const handleOpenPermissions = (conn: WorkspaceConnection) => {
    setSelectedConnection(conn);
    // Initialize selections from current connection
    const map: Record<string, string[]> = {};
    for (const p of conn.agentPermissions) {
      map[p.agentDeploymentId] = p.allowedToolKeys;
    }
    setAgentToolSelections(map);
    setFeedbackMessage(null);
    setActiveDialog("PERMISSIONS");
  };

  // Save agent permissions
  const handleSavePermissions = async () => {
    if (!selectedConnection) return;
    setActionLoading(true);
    setFeedbackMessage(null);

    try {
      // Update permissions for each deployed agent
      await Promise.all(
        deployments.map(async (dep) => {
          const keys = agentToolSelections[dep.id] || [];
          return fetch(`/api/workspaces/${workspace.id}/connectors/${selectedConnection.id}/permissions`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              agentDeploymentId: dep.id,
              allowedToolKeys: keys,
            }),
          });
        })
      );

      setFeedbackMessage({ type: "success", text: "Agent tool permissions updated successfully." });
      await fetchData();
      setTimeout(() => {
        setActiveDialog(null);
      }, 900);
    } catch (err: any) {
      setFeedbackMessage({ type: "error", text: err.message || "Failed to update permissions." });
    } finally {
      setActionLoading(false);
    }
  };

  // Test connection live
  const handleTestConnection = async (connectionId: string) => {
    setActionLoading(true);
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/connectors/${connectionId}/test`, {
        method: "POST",
      });
      const data = (await res.json()) as any;
      if (data.result?.success) {
        addToast({ type: "success", title: "Connector verified", description: data.result.message || "The connection is healthy." });
      } else {
        addToast({ type: "error", title: "Verification failed", description: data.result?.error || "NEXUS could not verify this connection." });
      }
      await fetchData();
    } catch (err: any) {
      addToast({ type: "error", title: "Connection test unavailable", description: err.message || "Please try again." });
    } finally {
      setActionLoading(false);
    }
  };

  // Disconnect connection
  const handleDisconnect = async () => {
    if (!disconnectTarget) return;
    setActionLoading(true);
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/connectors/${disconnectTarget.id}/disconnect`, {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "NEXUS could not disconnect this connector.");
      setDisconnectTarget(null);
      setActiveDialog(null);
      addToast({ type: "info", title: "Connector disconnected", description: `${disconnectTarget.displayName} credentials have been removed from this workspace.` });
      await fetchData();
    } catch (err: any) {
      addToast({ type: "error", title: "Disconnect failed", description: err.message || "Please try again." });
    } finally {
      setActionLoading(false);
    }
  };

  const getCategoryIcon = (category: string) => {
    switch (category) {
      case "COMMUNICATION":
        return Mail;
      case "PRODUCTIVITY":
        return Calendar;
      case "TRAVEL":
        return Globe;
      case "COMMERCE":
        return Briefcase;
      case "STORAGE":
        return FolderGit2;
      case "DEVELOPMENT":
        return FolderGit2;
      case "FINANCE":
        return DollarSign;
      case "PUBLIC_APIS":
        return CloudSun;
      default:
        return Plug;
    }
  };

  return (
    <div className="workspace-subpage-layout">
      <WorkspaceSubpageHeader workspace={workspace} activeTab="connections" />

      <main className="subpage-content" style={{ padding: "28px 36px", maxWidth: "1400px", margin: "0 auto" }}>
        {/* Top Header Banner */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "28px" }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "8px" }}>
              <div
                style={{
                  width: "36px",
                  height: "36px",
                  borderRadius: "10px",
                  background: "rgba(168, 85, 247, 0.15)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#c084fc",
                }}
              >
                <Plug size={20} />
              </div>
              <h1 style={{ fontSize: "24px", fontWeight: "600", color: "#f8fafc", margin: 0 }}>
                Connector OS & External Integrations
              </h1>
            </div>
            <p style={{ color: "#94a3b8", fontSize: "14px", margin: 0, maxWidth: "700px" }}>
              Secure bridge connecting deployed neural agents to real external APIs, databases, and communication channels.
              Zero shared keys. AES-256-GCM encrypted credentials.
            </p>
          </div>

          {/* Security & Stat Badges */}
          <div style={{ display: "flex", gap: "16px" }}>
            <div
              style={{
                background: "rgba(15, 23, 42, 0.6)",
                border: "1px solid rgba(255, 255, 255, 0.08)",
                borderRadius: "12px",
                padding: "12px 20px",
                textAlign: "center",
              }}
            >
              <div style={{ fontSize: "20px", fontWeight: "700", color: "#38bdf8" }}>{activeCount}</div>
              <div style={{ fontSize: "11px", color: "#64748b", textTransform: "uppercase", letterSpacing: "0.5px" }}>
                Active Connections
              </div>
            </div>

            <div
              style={{
                background: "rgba(15, 23, 42, 0.6)",
                border: "1px solid rgba(255, 255, 255, 0.08)",
                borderRadius: "12px",
                padding: "12px 20px",
                textAlign: "center",
              }}
            >
              <div style={{ fontSize: "20px", fontWeight: "700", color: "#a855f7" }}>{totalToolsCount}</div>
              <div style={{ fontSize: "11px", color: "#64748b", textTransform: "uppercase", letterSpacing: "0.5px" }}>
                Permitted Tools
              </div>
            </div>

            <div
              style={{
                background: "rgba(16, 185, 129, 0.08)",
                border: "1px solid rgba(16, 185, 129, 0.2)",
                borderRadius: "12px",
                padding: "12px 18px",
                display: "flex",
                alignItems: "center",
                gap: "10px",
              }}
            >
              <ShieldCheck size={22} color="#10b981" />
              <div style={{ textAlign: "left" }}>
                <div style={{ fontSize: "12px", fontWeight: "600", color: "#10b981" }}>AES-256-GCM</div>
                <div style={{ fontSize: "10px", color: "#64748b" }}>Workspace Isolated</div>
              </div>
            </div>

            <Link href={`/app/w/${workspace.id}/connections/docs`} style={{ textDecoration: "none" }}>
              <NexusButton variant="secondary" style={{ height: "46px", padding: "0 18px", display: "flex", alignItems: "center", gap: "8px" }}>
                <BookOpen size={16} color="#38bdf8" />
                <span style={{ fontSize: "13px", fontWeight: "600" }}>Setup Guides & API Keys</span>
              </NexusButton>
            </Link>
          </div>
        </div>

        {showStartHere && (
          <section
            aria-labelledby="start-here-title"
            style={{
              marginBottom: "24px",
              background: "rgba(16, 185, 129, 0.06)",
              border: "1px solid rgba(16, 185, 129, 0.2)",
              borderRadius: "12px",
              padding: "16px 18px",
            }}
          >
            <div id="start-here-title" style={{ fontSize: "14px", fontWeight: 700, color: "#f8fafc" }}>
              Start here: these work now, no login needed
            </div>
            <div style={{ fontSize: "12px", color: "#94a3b8", margin: "4px 0 12px" }}>
              Press Try it and NEXUS opens the chat with a sample question. Change it if you like, then press Enter.
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: "8px" }}>
              {instantConnectors.map((def) => (
                <Link
                  key={def.key}
                  href={`/app/w/${workspace.id}?ask=${encodeURIComponent(TRY_IT_PROMPTS[def.key])}`}
                  title={TRY_IT_PROMPTS[def.key]}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "8px",
                    padding: "10px 12px",
                    borderRadius: "10px",
                    background: "rgba(15, 23, 42, 0.6)",
                    border: "1px solid rgba(255, 255, 255, 0.08)",
                    textDecoration: "none",
                    color: "#e2e8f0",
                    fontSize: "12px",
                    fontWeight: 600,
                  }}
                >
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{def.name}</span>
                  <span style={{ color: "#10b981", flexShrink: 0 }}>Try it →</span>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Search & Filter Toolbar */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "16px",
            marginBottom: "24px",
            background: "rgba(15, 23, 42, 0.4)",
            padding: "12px 16px",
            borderRadius: "12px",
            border: "1px solid rgba(255, 255, 255, 0.06)",
          }}
        >
          {/* Categories */}
          <div style={{ display: "flex", gap: "8px", overflowX: "auto", paddingBottom: "4px" }}>
            {CATEGORIES.map((cat) => {
              const active = selectedCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  onClick={() => setSelectedCategory(cat.id)}
                  style={{
                    padding: "6px 14px",
                    borderRadius: "8px",
                    fontSize: "12px",
                    fontWeight: active ? "600" : "400",
                    background: active ? "rgba(168, 85, 247, 0.2)" : "rgba(255, 255, 255, 0.03)",
                    color: active ? "#e2e8f0" : "#94a3b8",
                    border: active ? "1px solid rgba(168, 85, 247, 0.4)" : "1px solid rgba(255, 255, 255, 0.05)",
                    cursor: "pointer",
                    whiteSpace: "nowrap",
                    display: "flex",
                    alignItems: "center",
                    gap: "6px",
                    transition: "all 0.15s ease",
                  }}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>

          {/* Search bar */}
          <div style={{ position: "relative", width: "260px" }}>
            <NexusInput
              placeholder="Search connectors..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              leftIcon={<Search size={14} color="#64748b" />}
            />
          </div>
        </div>

        {/* Connectors Grid */}
        {loading ? (
          <div style={{ textAlign: "center", padding: "80px 0", color: "#64748b" }}>
            <RefreshCw className="animate-spin" size={28} style={{ margin: "0 auto 12px" }} />
            <div>Loading verified connectors...</div>
          </div>
        ) : filtered.length === 0 ? (
          <div
            style={{
              textAlign: "center",
              padding: "80px 0",
              background: "rgba(15, 23, 42, 0.3)",
              borderRadius: "16px",
              border: "1px dashed rgba(255, 255, 255, 0.1)",
            }}
          >
            <p style={{ color: "#94a3b8", fontSize: "15px", margin: 0 }}>No connectors match your search or filter.</p>
          </div>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(360px, 1fr))",
              gap: "20px",
            }}
          >
            {filtered.map((def) => {
              const activeConn = connections.find(
                (c) => c.connectorKey === def.key && connectionHealth(c.status, c.lastErrorCode).kind !== "not_connected"
              );
              const health = activeConn ? connectionHealth(activeConn.status, activeConn.lastErrorCode) : null;
              const isConnected = Boolean(health?.usable);
              const isReauth = Boolean(health?.needsReconnect);
              const tone = HEALTH_TONE[health?.kind ?? "not_connected"];
              const isComingSoon = def.status === "COMING_SOON";
              const isNoAuth = def.authType === "NO_AUTH" && !isComingSoon;

              const IconComponent = getCategoryIcon(def.category);

              return (
                <div
                  key={def.id}
                  style={{
                    background: isConnected
                      ? "linear-gradient(180deg, rgba(30, 41, 59, 0.6) 0%, rgba(15, 23, 42, 0.8) 100%)"
                      : "rgba(15, 23, 42, 0.4)",
                    border: isConnected || isReauth ? tone.border : "1px solid rgba(255, 255, 255, 0.08)",
                    borderRadius: "14px",
                    padding: "20px",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    position: "relative",
                    transition: "transform 0.15s ease, border-color 0.15s ease",
                  }}
                >
                  {/* Card Header */}
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "14px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                        <div
                          style={{
                            width: "42px",
                            height: "42px",
                            borderRadius: "10px",
                            background: isConnected
                              ? "rgba(16, 185, 129, 0.15)"
                              : isComingSoon
                              ? "rgba(100, 116, 139, 0.15)"
                              : "rgba(168, 85, 247, 0.15)",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            color: isConnected ? "#10b981" : isComingSoon ? "#64748b" : "#c084fc",
                          }}
                        >
                          <IconComponent size={22} />
                        </div>
                        <div>
                          <div style={{ fontSize: "16px", fontWeight: "600", color: "#f8fafc" }}>{def.name}</div>
                          <div style={{ fontSize: "11px", color: "#64748b", textTransform: "uppercase" }}>
                            {def.category}
                          </div>
                        </div>
                      </div>

                      {/* Status Badge */}
                      {isConnected || isReauth ? (
                        <div
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "5px",
                            padding: "4px 10px",
                            borderRadius: "20px",
                            fontSize: "11px",
                            fontWeight: "600",
                            ...tone,
                          }}
                        >
                          {health?.kind === "connected" ? <CheckCircle2 size={12} /> : <AlertCircle size={12} />}
                          {health?.label}
                        </div>
                      ) : isNoAuth ? (
                        <div
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "5px",
                            padding: "4px 10px",
                            borderRadius: "20px",
                            fontSize: "11px",
                            fontWeight: "600",
                            background: "rgba(56, 189, 248, 0.15)",
                            color: "#38bdf8",
                            border: "1px solid rgba(56, 189, 248, 0.3)",
                          }}
                        >
                          <Globe size={12} />
                          Public / Active
                        </div>
                      ) : isComingSoon ? (
                        <div
                          style={{
                            padding: "4px 10px",
                            borderRadius: "20px",
                            fontSize: "11px",
                            fontWeight: "500",
                            background: "rgba(100, 116, 139, 0.15)",
                            color: "#94a3b8",
                            border: "1px solid rgba(100, 116, 139, 0.2)",
                          }}
                        >
                          Coming Soon
                        </div>
                      ) : (
                        <div
                          style={{
                            padding: "4px 10px",
                            borderRadius: "20px",
                            fontSize: "11px",
                            fontWeight: "500",
                            background: "rgba(255, 255, 255, 0.05)",
                            color: "#94a3b8",
                            border: "1px solid rgba(255, 255, 255, 0.08)",
                          }}
                        >
                          Available
                        </div>
                      )}
                    </div>

                    <p style={{ color: "#94a3b8", fontSize: "13px", lineHeight: "1.5", marginBottom: "14px", minHeight: "40px" }}>
                      {def.description}
                    </p>

                    {/* Account Info or Tools List */}
                    {activeConn && (
                      <div
                        style={{
                          background: "rgba(0, 0, 0, 0.25)",
                          padding: "8px 12px",
                          borderRadius: "8px",
                          marginBottom: "14px",
                          fontSize: "12px",
                          color: "#cbd5e1",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                        }}
                      >
                        <span style={{ color: "#64748b" }}>Account:</span>
                        <span style={{ fontWeight: "500", color: "#38bdf8" }}>
                          {activeConn.accountIdentifier || activeConn.displayName}
                        </span>
                      </div>
                    )}
                    {activeConn?.lastErrorMessage && health?.kind !== "connected" && (
                      <p style={{ color: tone.color, fontSize: "12px", lineHeight: "1.4", margin: "0 0 14px" }}>
                        {activeConn.lastErrorMessage}
                      </p>
                    )}

                    <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12px", color: "#64748b", marginBottom: "16px" }}>
                      <span>{def.toolsCount} built-in tools</span>
                      <span>•</span>
                      <span>{def.authType === "OAUTH2" ? "OAuth 2.0 PKCE" : def.authType === "NO_AUTH" ? "No Auth / Open" : "Encrypted Secret"}</span>
                    </div>
                  </div>

                  {/* Card Actions */}
                  <div style={{ display: "flex", gap: "8px", paddingTop: "12px", borderTop: "1px solid rgba(255, 255, 255, 0.05)" }}>
                    {isConnected ? (
                      <>
                        <NexusButton
                          variant="secondary"
                          size="sm"
                          style={{ flex: 1 }}
                          onClick={() => activeConn && handleOpenPermissions(activeConn)}
                        >
                          <Sliders size={13} style={{ marginRight: "6px" }} />
                          Permissions
                        </NexusButton>
                        <NexusButton
                          variant="ghost"
                          size="sm"
                          onClick={() => activeConn && handleTestConnection(activeConn.id)}
                          disabled={actionLoading}
                          title="Test Connection"
                        >
                          <RefreshCw size={13} />
                        </NexusButton>
                        {def.authType === "OAUTH2" && (
                          <NexusButton
                            variant="ghost"
                            size="sm"
                            onClick={() => handleOpenConnect(def)}
                            title={`Connect another ${def.name} account`}
                          >
                            <Plus size={13} style={{ marginRight: "4px" }} />
                            Add account
                          </NexusButton>
                        )}
                      </>
                    ) : isReauth ? (
                      <NexusButton
                        variant="primary"
                        size="sm"
                        style={{ flex: 1, background: "#ef4444" }}
                        onClick={() => handleOpenConnect(def)}
                      >
                        <RefreshCw size={13} style={{ marginRight: "6px" }} />
                        Reconnect
                      </NexusButton>
                    ) : isComingSoon ? (
                      <NexusButton variant="secondary" size="sm" style={{ flex: 1 }} disabled>
                        Coming Soon
                      </NexusButton>
                    ) : isNoAuth && OPEN_PAGES[def.key] ? (
                      <Link
                        href={`/app/w/${workspace.id}/${OPEN_PAGES[def.key]}`}
                        className="nexus-btn nexus-btn-primary nexus-btn-sm"
                        style={{ flex: 1, textDecoration: "none", justifyContent: "center" }}
                      >
                        <span className="nexus-btn-content">Open</span>
                      </Link>
                    ) : isNoAuth ? (
                      <div style={{ flex: 1, fontSize: "12px", color: "#38bdf8", textAlign: "center", padding: "6px 0" }}>
                        Active for all authorized agents
                      </div>
                    ) : (
                      <NexusButton
                        variant="primary"
                        size="sm"
                        style={{ flex: 1 }}
                        onClick={() => handleOpenConnect(def)}
                      >
                        Connect
                      </NexusButton>
                    )}

                    <NexusButton
                      variant="ghost"
                      size="sm"
                      title="View setup guide & how to get API keys"
                      onClick={() => setDocsModalConnectorKey(def.key)}
                    >
                      <BookOpen size={13} style={{ marginRight: "4px" }} />
                      Guide
                    </NexusButton>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ---------------------------------------------------- */}
        {/* CENTERED DIALOG: CONNECT API KEY / TOKEN */}
        {/* ---------------------------------------------------- */}
        <NexusDialog
          open={activeDialog === "CONNECT_KEY"}
          onClose={() => setActiveDialog(null)}
          title={`Connect ${selectedDefinition?.name || "Service"}`}
          description="Enter your authorized integration token or API key. All keys are encrypted server-side with AES-256-GCM."
        >
          <div style={{ display: "flex", flexDirection: "column", gap: "16px", padding: "4px 0" }}>
            <div>
              <label style={{ display: "block", fontSize: "12px", color: "#94a3b8", marginBottom: "6px" }}>
                Connection Display Name
              </label>
              <NexusInput
                value={displayNameInput}
                onChange={(e) => setDisplayNameInput(e.target.value)}
                placeholder="e.g. Production GitHub or Marketing Slack"
              />
            </div>

            <div>
              <label style={{ display: "block", fontSize: "12px", color: "#94a3b8", marginBottom: "6px" }}>
                API Token / Access Key
              </label>
              <NexusInput
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="Paste external API token or secret..."
                leftIcon={<Key size={14} color="#64748b" />}
              />
            </div>

            {selectedDefinition?.key === "xero" && (
              <div>
                <label style={{ display: "block", fontSize: "12px", color: "#94a3b8", marginBottom: "6px" }}>
                  Tenant ID / Organization (Optional)
                </label>
                <NexusInput
                  value={configInput}
                  onChange={(e) => setConfigInput(e.target.value)}
                  placeholder='{"tenantId": "..."}'
                />
              </div>
            )}

            {feedbackMessage && (
              <div
                style={{
                  padding: "10px 14px",
                  borderRadius: "8px",
                  fontSize: "12px",
                  background: feedbackMessage.type === "success" ? "rgba(16, 185, 129, 0.15)" : "rgba(239, 68, 68, 0.15)",
                  color: feedbackMessage.type === "success" ? "#34d399" : "#f87171",
                  border: `1px solid ${feedbackMessage.type === "success" ? "rgba(16, 185, 129, 0.3)" : "rgba(239, 68, 68, 0.3)"}`,
                }}
              >
                {feedbackMessage.text}
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "12px" }}>
              <NexusButton variant="secondary" onClick={() => setActiveDialog(null)}>
                Cancel
              </NexusButton>
              <NexusButton
                variant="primary"
                onClick={handleSubmitApiKey}
                disabled={!apiKeyInput.trim() || actionLoading}
              >
                {actionLoading ? <RefreshCw className="animate-spin" size={14} /> : "Test & Connect"}
              </NexusButton>
            </div>
          </div>
        </NexusDialog>

        {/* ---------------------------------------------------- */}
        {/* CENTERED DIALOG: CONNECT OAUTH 2.0 */}
        {/* ---------------------------------------------------- */}
        <NexusDialog
          open={activeDialog === "CONNECT_OAUTH"}
          onClose={() => setActiveDialog(null)}
          title={`Authorize ${selectedDefinition?.name || "Service"}`}
          description={
            selectedDefinition?.key === "instagram"
              ? "Your browser goes through nexusaios.space to Instagram's own login. Log in with the account NEXUS should post from and tap Allow."
              : "NEXUS uses official OAuth 2.0 with PKCE and minimum required scopes."
          }
        >
          <div style={{ display: "flex", flexDirection: "column", gap: "16px", padding: "4px 0" }}>
            <div
              style={{
                background: "rgba(15, 23, 42, 0.6)",
                padding: "14px",
                borderRadius: "10px",
                border: "1px solid rgba(255, 255, 255, 0.08)",
              }}
            >
              <div style={{ fontSize: "13px", fontWeight: "600", color: "#f8fafc", marginBottom: "8px" }}>
                Requested Permissions:
              </div>
              {selectedDefinition?.key === "instagram" ? (
                <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "12px", color: "#94a3b8", lineHeight: "1.6" }}>
                  <li>Needs a Business or Creator account. Personal accounts can&apos;t be connected.</li>
                  <li>Reads your profile, posts, comments and DMs.</li>
                  <li>Publishes posts and reels, replies to comments and answers DMs, each only after you approve it in Approvals.</li>
                  <li>Your password stays with Instagram. NEXUS keeps only a token, encrypted on this PC, and keeps it current automatically.</li>
                </ul>
              ) : selectedDefinition?.key === "microsoft_365" ? (
                <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "12px", color: "#94a3b8", lineHeight: "1.6" }}>
                  <li>Reads your profile, mail, calendar and OneDrive files.</li>
                  <li>Read-only: NEXUS can&apos;t send, change or delete anything in your Microsoft account.</li>
                  <li>Your password stays with Microsoft. NEXUS keeps only a token, encrypted on this PC, and renews it automatically.</li>
                  <li>Some company accounts need their IT admin to approve NEXUS first.</li>
                </ul>
              ) : selectedDefinition && GOOGLE_PERMISSIONS[selectedDefinition.key] ? (
                <>
                  <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "12px", color: "#94a3b8", lineHeight: "1.6" }}>
                    <li>{GOOGLE_PERMISSIONS[selectedDefinition.key]}</li>
                    <li>Your password stays with Google. NEXUS keeps only a token, encrypted on this PC, and renews it automatically.</li>
                  </ul>
                  <div
                    role="note"
                    style={{ marginTop: "10px", padding: "10px 12px", borderRadius: "8px", background: "rgba(251,191,36,0.08)", border: "1px solid rgba(251,191,36,0.3)", fontSize: "12px", color: "#fde68a", lineHeight: "1.6" }}
                  >
                    <b>Google may say &ldquo;Google hasn&apos;t verified this app&rdquo;.</b> That&apos;s normal while NEXUS is new.
                    Tap <b>Advanced</b>, then <b>Go to NX AI OS (unsafe)</b>, then <b>Continue</b>. Google shows NEXUS under the name <b>NX AI OS</b>.
                  </div>
                </>
              ) : (
                <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "12px", color: "#94a3b8", lineHeight: "1.6" }}>
                  <li>Read-only inspection for safe searches and message retrieval</li>
                  <li>Draft creation for preparing emails/documents (no autonomous send without approval)</li>
                  <li>Tokens refreshed automatically server-side; zero raw keys exposed to browser</li>
                </ul>
              )}
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                fontSize: "12px",
                color: "#64748b",
              }}
            >
              <ShieldCheck size={16} color="#10b981" />
              <span>Workspace-scoped connection. Other workspaces cannot access these credentials.</span>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", marginTop: "12px", flexWrap: "wrap" }}>
              <NexusButton
                variant="ghost"
                size="sm"
                title="For people who already have an access token from the provider's developer tools"
                onClick={() => {
                  setApiKeyInput("");
                  setActiveDialog("CONNECT_KEY");
                }}
              >
                <Key size={13} style={{ marginRight: "6px" }} />
                Paste a token instead
              </NexusButton>
              <div style={{ display: "flex", gap: "10px" }}>
                <NexusButton variant="secondary" onClick={() => setActiveDialog(null)}>
                  Cancel
                </NexusButton>
                <NexusButton variant="primary" onClick={handleStartOAuth}>
                  Connect Securely with {selectedDefinition?.name} <ArrowRight size={14} style={{ marginLeft: "6px" }} />
                </NexusButton>
              </div>
            </div>
          </div>
        </NexusDialog>

        {/* ---------------------------------------------------- */}
        {/* CENTERED DIALOG: AGENT TOOL PERMISSIONS (DEFAULT DENY) */}
        {/* ---------------------------------------------------- */}
        <NexusDialog
          open={activeDialog === "PERMISSIONS"}
          onClose={() => setActiveDialog(null)}
          title={`Manage ${selectedConnection?.displayName || "Connection"}`}
          description="Assign tool permissions per deployed agent. Only explicitly enabled agents can invoke external tools."
        >
          <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
            {/* Connection Overview Header */}
            <div
              style={{
                background: "rgba(15, 23, 42, 0.6)",
                padding: "12px 16px",
                borderRadius: "10px",
                fontSize: "12px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div>
                <div style={{ color: "#64748b" }}>Status</div>
                <div
                  style={{
                    color: HEALTH_TONE[connectionHealth(selectedConnection?.status, selectedConnection?.lastErrorCode).kind].color,
                    fontWeight: "600",
                  }}
                >
                  {connectionHealth(selectedConnection?.status, selectedConnection?.lastErrorCode).label}
                </div>
              </div>
              <div>
                <div style={{ color: "#64748b" }}>Account Identifier</div>
                <div style={{ color: "#f8fafc" }}>{selectedConnection?.accountIdentifier || "Primary"}</div>
              </div>
              <div>
                <div style={{ color: "#64748b" }}>Last Verified</div>
                <div style={{ color: "#94a3b8" }}>
                  {selectedConnection?.lastVerifiedAt
                    ? new Date(selectedConnection.lastVerifiedAt).toLocaleTimeString()
                    : "Never"}
                </div>
              </div>
            </div>

            {/* Agent Assignments List */}
            <div>
              <div style={{ fontSize: "14px", fontWeight: "600", color: "#f8fafc", marginBottom: "6px" }}>
                Agent Access Matrix (Default Deny)
              </div>
              <p style={{ fontSize: "12px", color: "#64748b", margin: "0 0 14px" }}>
                Select which deployed agents in this workspace are permitted to call each tool.
              </p>

              {deployments.length === 0 ? (
                <div style={{ padding: "20px", textAlign: "center", color: "#64748b", fontSize: "13px" }}>
                  No deployed agents in this workspace. Deploy agents from Workforce first.
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "14px", maxHeight: "320px", overflowY: "auto" }}>
                  {deployments.map((dep) => {
                    const currentTools = agentToolSelections[dep.id] || [];
                    const allTools = selectedConnection?.tools || [];

                    const toggleTool = (toolKey: string) => {
                      setAgentToolSelections((prev) => {
                        const existing = prev[dep.id] || [];
                        const next = existing.includes(toolKey)
                          ? existing.filter((k) => k !== toolKey)
                          : [...existing, toolKey];
                        return { ...prev, [dep.id]: next };
                      });
                    };

                    const toggleAll = () => {
                      setAgentToolSelections((prev) => {
                        const existing = prev[dep.id] || [];
                        const next = existing.length === allTools.length ? [] : allTools.map((t) => t.key);
                        return { ...prev, [dep.id]: next };
                      });
                    };

                    return (
                      <div
                        key={dep.id}
                        style={{
                          background: "rgba(255, 255, 255, 0.02)",
                          border: "1px solid rgba(255, 255, 255, 0.06)",
                          borderRadius: "10px",
                          padding: "12px 14px",
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
                          <div>
                            <span style={{ fontSize: "13px", fontWeight: "600", color: "#f8fafc" }}>
                              {dep.displayName || dep.name}
                            </span>
                            <span style={{ fontSize: "11px", color: "#64748b", marginLeft: "8px" }}>
                              ({dep.agentKey})
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={toggleAll}
                            style={{
                              background: "none",
                              border: "none",
                              color: "#a855f7",
                              fontSize: "11px",
                              cursor: "pointer",
                            }}
                          >
                            {currentTools.length === allTools.length ? "Deselect All" : "Select All"}
                          </button>
                        </div>

                        {/* Tools Checkboxes */}
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                          {allTools.map((t) => {
                            const checked = currentTools.includes(t.key);
                            return (
                              <div key={t.key} style={{ padding: "2px 0" }}>
                                <NexusCheckbox
                                  checked={checked}
                                  onChange={() => toggleTool(t.key)}
                                  label={<span style={{ fontSize: "12px", color: checked ? "#f8fafc" : "#94a3b8" }}>{t.name}</span>}
                                />
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {feedbackMessage && (
              <div
                style={{
                  padding: "10px 14px",
                  borderRadius: "8px",
                  fontSize: "12px",
                  background: feedbackMessage.type === "success" ? "rgba(16, 185, 129, 0.15)" : "rgba(239, 68, 68, 0.15)",
                  color: feedbackMessage.type === "success" ? "#34d399" : "#f87171",
                }}
              >
                {feedbackMessage.text}
              </div>
            )}

            {/* Modal Actions */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "12px" }}>
              <NexusButton
                variant="ghost"
                size="sm"
                style={{ color: "#ef4444" }}
                onClick={() => selectedConnection && setDisconnectTarget(selectedConnection)}
                disabled={actionLoading}
              >
                <Trash2 size={13} style={{ marginRight: "6px" }} />
                Disconnect Connection
              </NexusButton>

              <div style={{ display: "flex", gap: "10px" }}>
                <NexusButton variant="secondary" onClick={() => setActiveDialog(null)}>
                  Close
                </NexusButton>
                <NexusButton variant="primary" onClick={handleSavePermissions} disabled={actionLoading}>
                  {actionLoading ? <RefreshCw className="animate-spin" size={14} /> : "Save Permissions"}
                </NexusButton>
              </div>
            </div>
          </div>
        </NexusDialog>

        <NexusConfirmDialog
          open={Boolean(disconnectTarget)}
          onClose={() => !actionLoading && setDisconnectTarget(null)}
          onConfirm={handleDisconnect}
          title={disconnectTarget ? `Disconnect ${disconnectTarget.displayName}?` : "Disconnect connector?"}
          eyebrow="REMOVE CONNECTOR ACCESS"
          description="NEXUS will revoke agent permissions and wipe the encrypted credentials held for this workspace. You can reconnect it later."
          confirmText="Disconnect connector"
          cancelText="Keep connected"
          variant="danger"
          loading={actionLoading}
        />

        {/* ---------------------------------------------------- */}
        {/* CENTERED DIALOG: INTERACTIVE CONNECTOR SETUP GUIDE   */}
        {/* ---------------------------------------------------- */}
        {docsModalConnectorKey && CONNECTOR_DOCS[docsModalConnectorKey] && (() => {
          const doc = CONNECTOR_DOCS[docsModalConnectorKey];
          return (
            <NexusDialog
              open={Boolean(docsModalConnectorKey)}
              onClose={() => setDocsModalConnectorKey(null)}
              title={`${doc.name} Setup Guide`}
              description={doc.overview}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: "20px", maxHeight: "65vh", overflowY: "auto", paddingRight: "4px" }}>
                {/* External Portal Link & Quick Info */}
                <div
                  style={{
                    background: "rgba(30, 41, 59, 0.4)",
                    border: "1px solid rgba(255, 255, 255, 0.08)",
                    borderRadius: "10px",
                    padding: "14px 16px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: "10px",
                  }}
                >
                  <div>
                    <div style={{ fontSize: "11px", color: "#64748b", textTransform: "uppercase" }}>Authentication Protocol</div>
                    <div style={{ fontSize: "13px", fontWeight: "600", color: "#38bdf8" }}>{doc.authType} ({doc.category})</div>
                  </div>
                  {doc.portalUrl && (
                    <a
                      href={doc.portalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ textDecoration: "none" }}
                    >
                      <NexusButton variant="secondary" size="sm">
                        Open {doc.portalName}
                        <ExternalLink size={12} style={{ marginLeft: "6px" }} />
                      </NexusButton>
                    </a>
                  )}
                </div>

                {/* Redirect URI if OAuth */}
                {doc.redirectUriProd && (
                  <div style={{ background: "rgba(0, 0, 0, 0.3)", borderRadius: "8px", padding: "12px", border: "1px solid rgba(56, 189, 248, 0.2)" }}>
                    <div style={{ fontSize: "11px", fontWeight: "600", color: "#38bdf8", marginBottom: "4px" }}>
                      Authorized OAuth Redirect URI (Callback URL)
                    </div>
                    <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                      <code style={{ fontSize: "12px", color: "#f8fafc", background: "rgba(0,0,0,0.4)", padding: "4px 8px", borderRadius: "4px", flex: 1, overflowX: "auto" }}>
                        {doc.redirectUriProd}
                      </code>
                      <NexusButton
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          navigator.clipboard.writeText(doc.redirectUriProd!);
                          setCopiedCode("modal_redirect");
                          setTimeout(() => setCopiedCode(null), 2000);
                        }}
                      >
                        {copiedCode === "modal_redirect" ? <Check size={13} color="#34d399" /> : <Copy size={13} />}
                      </NexusButton>
                    </div>
                  </div>
                )}

                {/* Setup Steps */}
                <div>
                  <div style={{ fontSize: "13px", fontWeight: "600", color: "#f1f5f9", marginBottom: "10px", display: "flex", alignItems: "center", gap: "6px" }}>
                    <BookOpen size={14} color="#38bdf8" />
                    How to get your API Credentials:
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                    {doc.quickSteps.map((step, idx) => (
                      <div
                        key={idx}
                        style={{
                          background: "rgba(0, 0, 0, 0.2)",
                          border: "1px solid rgba(255, 255, 255, 0.05)",
                          borderRadius: "8px",
                          padding: "12px 14px",
                        }}
                      >
                        <div style={{ fontSize: "13px", fontWeight: "600", color: "#e2e8f0", marginBottom: "4px" }}>
                          {step.title}
                        </div>
                        <div style={{ fontSize: "12px", color: "#94a3b8", lineHeight: "1.5" }}>
                          {step.description}
                        </div>
                        {step.codeSnippet && (
                          <div style={{ marginTop: "8px", position: "relative" }}>
                            <pre style={{ background: "rgba(0, 0, 0, 0.5)", padding: "8px 10px", borderRadius: "6px", fontSize: "11px", color: "#34d399", margin: 0, overflowX: "auto" }}>
                              {step.codeSnippet}
                            </pre>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Required Scopes */}
                {doc.requiredScopes.length > 0 && (
                  <div>
                    <div style={{ fontSize: "13px", fontWeight: "600", color: "#f1f5f9", marginBottom: "8px" }}>
                      Required Scopes & Permissions:
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                      {doc.requiredScopes.map((s) => (
                        <span
                          key={s}
                          style={{
                            background: "rgba(16, 185, 129, 0.1)",
                            border: "1px solid rgba(16, 185, 129, 0.2)",
                            color: "#34d399",
                            padding: "3px 8px",
                            borderRadius: "4px",
                            fontSize: "11px",
                            fontFamily: "monospace",
                          }}
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Supported AI Tools */}
                <div>
                  <div style={{ fontSize: "13px", fontWeight: "600", color: "#f1f5f9", marginBottom: "8px" }}>
                    Tools Granted to Authorized AI Agents:
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                    {doc.supportedTools.map((t) => (
                      <div key={t.key} style={{ background: "rgba(0,0,0,0.2)", padding: "8px 10px", borderRadius: "6px", border: "1px solid rgba(255,255,255,0.04)" }}>
                        <div style={{ fontSize: "12px", fontWeight: "600", color: "#c084fc" }}>{t.name}</div>
                        <div style={{ fontSize: "11px", color: "#64748b" }}>{t.description}</div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Verification Tip */}
                <div style={{ fontSize: "12px", color: "#93c5fd", background: "rgba(56, 189, 248, 0.08)", padding: "10px 12px", borderRadius: "8px", border: "1px solid rgba(56, 189, 248, 0.2)" }}>
                  <strong>How NEXUS Verifies: </strong> {doc.testingTip}
                </div>
              </div>

              {/* Dialog Footer */}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "16px", paddingTop: "12px", borderTop: "1px solid rgba(255, 255, 255, 0.08)" }}>
                <Link href={`/app/w/${workspace.id}/connections/docs`} style={{ textDecoration: "none" }}>
                  <NexusButton variant="ghost" size="sm">
                    Open Full Documentation Page
                    <ExternalLink size={12} style={{ marginLeft: "6px" }} />
                  </NexusButton>
                </Link>

                <div style={{ display: "flex", gap: "10px" }}>
                  <NexusButton variant="secondary" onClick={() => setDocsModalConnectorKey(null)}>
                    Close
                  </NexusButton>
                  {(() => {
                    const matchedDef = definitions.find((d) => d.key === doc.key);
                    const isAlreadyConnected = connections.some((c) => c.connectorKey === doc.key && c.status === "CONNECTED");
                    if (!matchedDef || isAlreadyConnected || matchedDef.authType === "NO_AUTH") return null;
                    return (
                      <NexusButton
                        variant="primary"
                        onClick={() => {
                          setDocsModalConnectorKey(null);
                          handleOpenConnect(matchedDef);
                        }}
                      >
                        Connect {matchedDef.name} Now
                      </NexusButton>
                    );
                  })()}
                </div>
              </div>
            </NexusDialog>
          );
        })()}
      </main>
    </div>
  );
}
