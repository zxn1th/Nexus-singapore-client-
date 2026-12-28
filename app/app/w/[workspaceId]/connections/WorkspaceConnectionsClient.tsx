"use client";

import { useCallback, useEffect, useState, useMemo, useRef, type FormEvent } from "react";
import {
  Plug,
  Search,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  ShieldCheck,
  ArrowRight,
  Sliders,
  Trash2,
  Globe,
  Briefcase,
  Mail,
  Calendar,
  FolderGit2,
  DollarSign,
  CloudSun,
  BookOpen,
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
  useNexusToast,
} from "@/components/nexus/ui";
import { connectionFields } from "@/lib/nexus/connectors/connection-fields";
import styles from "./connections.module.css";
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

type StatusFilter = "ALL" | "CONNECTED" | "AVAILABLE" | "COMING_SOON";
type ConnectionStatusCheck = Pick<WorkspaceConnection, "id" | "status" | "accountIdentifier" | "lastVerifiedAt" | "lastSuccessfulAt">;

function cardRank(def: ConnectorDefinition, linked: boolean): number {
  if (def.status === "COMING_SOON") return 3;
  if (linked) return 0;
  if (def.authType !== "NO_AUTH") return 1;
  return 2;
}

async function readResponse<T>(response: Response, fallback: string): Promise<T> {
  const payload = await response.json().catch(() => null) as (T & { error?: string }) | null;
  if (!response.ok || !payload) throw new Error(payload?.error || fallback);
  return payload;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export default function WorkspaceConnectionsClient({
  workspace,
  localDesktop,
  connectedKey,
  oauthError,
}: {
  workspace: WorkspaceViewModel;
  localDesktop: boolean;
  connectedKey?: string;
  oauthError?: string;
}) {
  const { addToast } = useNexusToast();
  const [definitions, setDefinitions] = useState<ConnectorDefinition[]>([]);
  const [connections, setConnections] = useState<WorkspaceConnection[]>([]);
  const [deployments, setDeployments] = useState<AgentDeploymentViewModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [oauthWaiting, setOauthWaiting] = useState("");
  const oauthAbort = useRef<AbortController | null>(null);
  const canManage = workspace.role === "OWNER" || workspace.role === "ADMIN";
  const connectionsUrl = `/api/workspaces/${workspace.id}/connectors`;
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");

  // Modals state
  const [activeDialog, setActiveDialog] = useState<"CONNECT_KEY" | "CONNECT_OAUTH" | "PERMISSIONS" | null>(null);
  const [selectedDefinition, setSelectedDefinition] = useState<ConnectorDefinition | null>(null);
  const [selectedConnection, setSelectedConnection] = useState<WorkspaceConnection | null>(null);
  const [disconnectTarget, setDisconnectTarget] = useState<WorkspaceConnection | null>(null);

  // Form states
  const [credentialValues, setCredentialValues] = useState<Record<string, string>>({});
  const [displayNameInput, setDisplayNameInput] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState("");

  // Agent permissions state: { [deploymentId]: string[] (allowed tool keys) }
  const [agentToolSelections, setAgentToolSelections] = useState<Record<string, string[]>>({});

  const refreshConnections = useCallback(async (signal?: AbortSignal) => {
    const { connections: updated } = await readResponse<{ connections: WorkspaceConnection[] }>(
      await fetch(connectionsUrl, { signal }),
      "Connections could not be loaded."
    );
    if (!signal?.aborted) setConnections(updated);
  }, [connectionsUrl]);

  const fetchData = useCallback(async (signal?: AbortSignal) => {
    try {
      const [catalogue, workspaceConnections, workforce] = await Promise.all([
        fetch("/api/connectors", { signal }).then((response) =>
          readResponse<{ definitions: ConnectorDefinition[] }>(response, "The connector catalogue could not be loaded.")),
        fetch(connectionsUrl, { signal }).then((response) =>
          readResponse<{ connections: WorkspaceConnection[] }>(response, "Connections could not be loaded.")),
        canManage
          ? fetch(`/api/workspaces/${workspace.id}/workforce`, { signal }).then((response) =>
              readResponse<{ deployments: AgentDeploymentViewModel[] }>(response, "Workspace agents could not be loaded."))
          : null,
      ]);
      if (signal?.aborted) return;
      setDefinitions(catalogue.definitions);
      setConnections(workspaceConnections.connections);
      setDeployments(workforce?.deployments ?? []);
    } catch (error) {
      if (!signal?.aborted) setLoadError(errorMessage(error, "Integrations could not be loaded."));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [canManage, connectionsUrl, workspace.id]);

  function reloadIntegrations() {
    setLoading(true);
    setLoadError("");
    void fetchData();
  }

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) return fetchData(controller.signal);
    });
    return () => {
      controller.abort();
      oauthAbort.current?.abort();
    };
  }, [fetchData]);

  const linkedByConnector = useMemo(() => {
    const groups = new Map<string, WorkspaceConnection[]>();
    for (const connection of dedupeConnectionsByAccount(connections)) {
      if (connectionHealth(connection.status, connection.lastErrorCode).kind === "not_connected") continue;
      const accounts = groups.get(connection.connectorKey) ?? [];
      if (connection.status === "CONNECTED") accounts.unshift(connection);
      else accounts.push(connection);
      groups.set(connection.connectorKey, accounts);
    }
    return groups;
  }, [connections]);
  const activeCount = useMemo(
    () => Array.from(linkedByConnector.values()).flat().filter((connection) => connection.status === "CONNECTED").length,
    [linkedByConnector]
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return definitions.filter((definition) => {
      if (selectedCategory !== "ALL" && definition.category !== selectedCategory) return false;
      const searchable = `${definition.name} ${definition.description} ${definition.key}`.toLowerCase();
      if (query && !searchable.includes(query)) return false;
      const linked = linkedByConnector.has(definition.key);
      const upcoming = definition.status === "COMING_SOON";
      if (statusFilter === "CONNECTED") return linked;
      if (statusFilter === "AVAILABLE") return !linked && !upcoming && definition.status !== "DISABLED";
      if (statusFilter === "COMING_SOON") return upcoming;
      return true;
    }).sort((a, b) => cardRank(a, linkedByConnector.has(a.key)) - cardRank(b, linkedByConnector.has(b.key)));
  }, [definitions, linkedByConnector, selectedCategory, search, statusFilter]);

  // "Start here": connectors that work the moment NEXUS is installed, each with a sample question.
  const instantConnectors = useMemo(
    () =>
      definitions.filter(
        (d) => d.authType === "NO_AUTH" && d.status !== "COMING_SOON" && TRY_IT_PROMPTS[d.key]
      ).slice(0, 3),
    [definitions]
  );
  const showStartHere = !loading && instantConnectors.length > 0 && !search.trim() && selectedCategory === "ALL" && statusFilter === "ALL";

  const credentialFields = selectedDefinition
    ? connectionFields(selectedDefinition.key, selectedDefinition.authType === "OAUTH2")
    : [];
  const closeDialog = () => {
    if (actionLoading) return;
    setCredentialValues({});
    setFeedbackMessage("");
    setActiveDialog(null);
  };

  // Handle open connect dialog
  const handleOpenConnect = (def: ConnectorDefinition, previous?: WorkspaceConnection) => {
    setSelectedDefinition(def);
    setDisplayNameInput(previous?.displayName ?? def.name);
    setCredentialValues(previous?.accountIdentifier ? { endpoint: previous.accountIdentifier } : {});
    setFeedbackMessage("");

    if (def.authType === "OAUTH2") {
      setActiveDialog("CONNECT_OAUTH");
    } else {
      setActiveDialog("CONNECT_KEY");
    }
  };

  const handleSubmitApiKey = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedDefinition || actionLoading) return;
    setActionLoading(true);
    setFeedbackMessage("");

    try {
      const credentials: Record<string, string> = {};
      const config: Record<string, string> = {};
      for (const field of credentialFields) {
        const value = credentialValues[field.fieldKey]?.trim();
        if (!value) {
          if (field.optional) continue;
          throw new Error(`Enter ${field.label.toLowerCase()}.`);
        }
        (field.config ? config : credentials)[field.fieldKey] = value;
      }

      const result = await readResponse<{ message?: string }>(
        await fetch(connectionsUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            connectorKey: selectedDefinition.key,
            displayName: displayNameInput.trim() || selectedDefinition.name,
            credentials,
            config,
          }),
        }),
        "Connection could not be verified."
      );

      setCredentialValues({});
      setActiveDialog(null);
      addToast({ type: "success", title: `${selectedDefinition.name} connected`, description: result.message });
      await refreshConnections().catch(() => setLoadError("The connection was saved. Refresh to see its current status."));
    } catch (error) {
      setFeedbackMessage(errorMessage(error, "Connection could not be verified."));
    } finally {
      setActionLoading(false);
    }
  };

  const stopOAuthWait = () => {
    oauthAbort.current?.abort();
    setOauthWaiting("");
  };

  const handleStartOAuth = async () => {
    if (!selectedDefinition || actionLoading) return;
    const definition = selectedDefinition;
    stopOAuthWait();
    const controller = new AbortController();
    oauthAbort.current = controller;
    setActionLoading(true);
    setFeedbackMessage("");

    try {
      const query = new URLSearchParams({ workspaceId: workspace.id, format: "json" });
      const { authorizationUrl } = await readResponse<{ authorizationUrl: string }>(
        await fetch(`/api/connectors/oauth/authorize/${definition.key}?${query}`, { signal: controller.signal }),
        "Could not start sign-in."
      );
      if (!localDesktop) {
        window.location.assign(authorizationUrl);
        return;
      }

      // Electron routes external windows to the system browser. A detached window has
      // no handle to inspect, so use workspace connection status to follow the result.
      window.open(authorizationUrl, "_blank", "noopener,noreferrer");
      setActiveDialog(null);
      setOauthWaiting(definition.name);

      const previousChecks = new Map(connections.map((connection) => [connection.id, connection.lastSuccessfulAt]));
      const deadline = Date.now() + 4 * 60 * 1000;
      const statusUrl = `${connectionsUrl}?statusFor=${encodeURIComponent(definition.key)}`;
      const poll = async () => {
        if (controller.signal.aborted) return;
        try {
          const { connections: checked } = await readResponse<{ connections: ConnectionStatusCheck[] }>(
            await fetch(statusUrl, { signal: controller.signal }),
            "Could not check sign-in."
          );
          if (controller.signal.aborted) return;
          const updated = checked.find((connection) => connection.status === "CONNECTED" && connection.lastSuccessfulAt &&
            previousChecks.get(connection.id) !== connection.lastSuccessfulAt);
          if (updated) {
            await refreshConnections(controller.signal);
            if (controller.signal.aborted) return;
            setOauthWaiting("");
            addToast({ type: "success", title: `${definition.name} connected`, description: updated.accountIdentifier });
            return;
          }
        } catch {
          // Temporary disconnections can recover before the timeout.
        }
        if (controller.signal.aborted) return;
        if (Date.now() < deadline) {
          schedulePoll();
        } else {
          setOauthWaiting("");
          addToast({ type: "info", title: "Still waiting for sign-in", description: "Check the result in your browser, then refresh Integrations." });
        }
      };
      let timer: number;
      const schedulePoll = () => { timer = window.setTimeout(() => void poll(), 3000); };
      controller.signal.addEventListener("abort", () => window.clearTimeout(timer), { once: true });
      schedulePoll();
    } catch (error) {
      if (!controller.signal.aborted) setFeedbackMessage(errorMessage(error, "Sign-in could not start."));
    } finally {
      if (!controller.signal.aborted) setActionLoading(false);
    }
  };

  // Open manage & permissions dialog
  const handleOpenPermissions = (conn: WorkspaceConnection) => {
    setSelectedConnection(conn);
    // Initialize selections from current connection
    const map: Record<string, string[]> = {};
    for (const p of conn.agentPermissions) {
      if (p.status === "ACTIVE") map[p.agentDeploymentId] = p.allowedToolKeys;
    }
    setAgentToolSelections(map);
    setFeedbackMessage("");
    setActiveDialog("PERMISSIONS");
  };

  const permissionUpdates = selectedConnection ? deployments.flatMap((deployment) => {
    const existing = selectedConnection.agentPermissions.find((permission) => permission.agentDeploymentId === deployment.id);
    const before = existing?.status === "ACTIVE" ? existing.allowedToolKeys : [];
    const proposed = agentToolSelections[deployment.id];
    return proposed && (existing?.status !== "ACTIVE" || before.length !== proposed.length || before.some((key) => !proposed.includes(key)))
      ? [{ agentDeploymentId: deployment.id, allowedToolKeys: proposed }]
      : [];
  }) : [];

  const handleSavePermissions = async () => {
    if (!selectedConnection || !permissionUpdates.length || actionLoading) return;
    setActionLoading(true);
    setFeedbackMessage("");

    try {
      await readResponse(
        await fetch(`${connectionsUrl}/${selectedConnection.id}/permissions`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ updates: permissionUpdates }),
        }),
        "Failed to update permissions."
      );
      setActiveDialog(null);
      addToast({ type: "success", title: "Permissions saved" });
      await refreshConnections().catch(() => setLoadError("Permissions were saved. Refresh to see the latest changes."));
    } catch (error) {
      setFeedbackMessage(errorMessage(error, "Failed to update permissions."));
    } finally {
      setActionLoading(false);
    }
  };

  // Test connection live
  const handleTestConnection = async (connectionId: string) => {
    setActionLoading(true);
    try {
      const data = await readResponse<{ result?: { success: boolean; message?: string; error?: string } }>(
        await fetch(`${connectionsUrl}/${connectionId}/test`, { method: "POST" }),
        "Connection test could not be completed."
      );
      if (data.result?.success) {
        addToast({ type: "success", title: "Connector verified", description: data.result.message || "The connection is healthy." });
      } else {
        addToast({ type: "error", title: "Verification failed", description: data.result?.error || "NEXUS could not verify this connection." });
      }
      await refreshConnections();
    } catch (error) {
      addToast({ type: "error", title: "Connection test unavailable", description: errorMessage(error, "Please try again.") });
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
      await refreshConnections().catch(() => setLoadError("The connector was disconnected. Refresh to see the latest status."));
    } catch (error) {
      addToast({ type: "error", title: "Disconnect failed", description: errorMessage(error, "Please try again.") });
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

      <main className={styles.content}>
        <header className={styles.header}>
          <div>
            <h1><Plug size={23} aria-hidden="true" /> Integrations</h1>
            <p>Connect accounts and choose which tools your agents can use.</p>
          </div>
          <Link href={`/app/w/${workspace.id}/connections/docs`} className="nexus-btn nexus-btn-secondary nexus-btn-sm">
            <span className="nexus-btn-content"><BookOpen size={15} /> Setup guides</span>
          </Link>
        </header>

        {oauthError && <p className={styles.feedback} role="alert">{oauthError}</p>}
        {connectedKey && !oauthError && (
          <p className={styles.success} role="status">
            <CheckCircle2 size={16} aria-hidden="true" />
            {definitions.find((definition) => definition.key === connectedKey)?.name ?? "Account"} connected.
          </p>
        )}
        {oauthWaiting && (
          <div className={styles.notice}>
            <div role="status"><RefreshCw size={15} aria-hidden="true" /> Finish signing in to {oauthWaiting} in your browser.</div>
            <NexusButton size="sm" variant="ghost" onClick={stopOAuthWait}>Stop checking</NexusButton>
          </div>
        )}
        {!canManage && <p className={styles.notice}>A workspace owner or admin can connect accounts and change agent access.</p>}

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
              Try an integration without an account
            </div>
            <div style={{ fontSize: "12px", color: "#94a3b8", margin: "4px 0 12px" }}>
              Open a sample question in chat.
            </div>
            <div className={styles.sampleGrid}>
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

        <div className={styles.toolbar}>
          <div className={styles.searchControls}>
            <NexusInput
              type="search"
              aria-label="Search integrations"
              placeholder="Search integrations"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              leftIcon={<Search size={16} aria-hidden="true" />}
            />
            <select className={styles.select} aria-label="Connection status" value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}>
              <option value="ALL">All statuses</option>
              <option value="CONNECTED">Linked accounts</option>
              <option value="AVAILABLE">Ready to use</option>
              <option value="COMING_SOON">Coming soon</option>
            </select>
            <NexusButton variant="secondary" size="sm" aria-label="Refresh integrations" title="Refresh integrations"
              disabled={loading} onClick={reloadIntegrations}>
              <RefreshCw size={16} />
            </NexusButton>
          </div>
          <div className={styles.categories} role="group" aria-label="Integration categories">
            {CATEGORIES.map((category) => (
              <button key={category.id} type="button" aria-pressed={selectedCategory === category.id}
                onClick={() => setSelectedCategory(category.id)}>{category.label}</button>
            ))}
          </div>
          {!loading && !loadError && (
            <p className={styles.results}>{filtered.length} integrations · {activeCount} connected {activeCount === 1 ? "account" : "accounts"}</p>
          )}
        </div>

        {/* Connectors Grid */}
        {loadError ? (
          <section className={styles.empty} aria-label="Integrations unavailable">
            <p role="alert">{loadError}</p>
            <NexusButton size="sm" onClick={reloadIntegrations}>Try again</NexusButton>
          </section>
        ) : loading ? (
          <div className={styles.empty} role="status">
            <RefreshCw className="animate-spin" size={22} />
            Loading integrations…
          </div>
        ) : filtered.length === 0 ? (
          <section className={styles.empty} aria-label="No results">
            <p>No integrations match your filters.</p>
            <NexusButton size="sm" onClick={() => {
              setSearch("");
              setSelectedCategory("ALL");
              setStatusFilter("ALL");
            }}>Clear filters</NexusButton>
          </section>
        ) : (
          <div className={styles.grid}>
            {filtered.map((def) => {
              const accounts = linkedByConnector.get(def.key) ?? [];
              const activeConn = accounts[0];
              const health = activeConn ? connectionHealth(activeConn.status, activeConn.lastErrorCode) : null;
              const isConnected = Boolean(health?.usable);
              const isReauth = Boolean(health?.needsReconnect);
              const tone = HEALTH_TONE[health?.kind ?? "not_connected"];
              const isComingSoon = def.status === "COMING_SOON" || def.status === "DISABLED";
              const isMcp = def.key === "mcp_server";
              const isNoAuth = def.authType === "NO_AUTH" && !isComingSoon;

              const IconComponent = getCategoryIcon(def.category);

              return (
                <div
                  key={def.id}
                  className={styles.card}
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
                    <div className={styles.cardHeading}>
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
                          <h2 className={styles.cardTitle}>{def.name}</h2>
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
                          Ready to use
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

                    <p style={{ color: "#94a3b8", fontSize: "13px", lineHeight: "1.5", marginBottom: "14px" }}>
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

                    {accounts.slice(1).map((account) => (
                      <div className={styles.account} key={account.id}>
                        <div>
                          <span>{account.accountIdentifier || account.displayName}</span>
                          <small>{connectionHealth(account.status, account.lastErrorCode).label}</small>
                        </div>
                        {canManage && <NexusButton variant="ghost" size="sm" onClick={() => handleOpenPermissions(account)}>
                          Manage
                        </NexusButton>}
                      </div>
                    ))}
                    {!isComingSoon && <p className={styles.results}>
                      {def.toolsCount} {def.toolsCount === 1 ? "tool" : "tools"} · {def.authType === "OAUTH2" ? "Account sign-in" : def.authType === "NO_AUTH" ? "No account needed" : "API credentials"}
                    </p>}
                  </div>

                  {/* Card Actions */}
                  <div className={styles.cardActions}>
                    {isConnected && canManage ? (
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
                          title="Test connection"
                          aria-label={`Test ${def.name} connection`}
                        >
                          <RefreshCw size={13} />
                        </NexusButton>
                        {(def.authType === "OAUTH2" || isMcp) && (
                          <NexusButton variant="ghost" size="sm" onClick={() => handleOpenConnect(def)}>
                            <Plus size={13} style={{ marginRight: "4px" }} aria-hidden="true" />
                            {isMcp ? "Add server" : "Add account"}
                          </NexusButton>
                        )}
                      </>
                    ) : isReauth && canManage ? (
                      <>
                        <NexusButton variant="primary" size="sm" onClick={() => handleOpenConnect(def, isMcp ? activeConn : undefined)}>
                          <RefreshCw size={13} aria-hidden="true" /> Reconnect
                        </NexusButton>
                        <NexusButton variant="secondary" size="sm" onClick={() => activeConn && handleOpenPermissions(activeConn)}>
                          Manage
                        </NexusButton>
                      </>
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
                      TRY_IT_PROMPTS[def.key] ? <Link
                        href={`/app/w/${workspace.id}?ask=${encodeURIComponent(TRY_IT_PROMPTS[def.key])}`}
                        className="nexus-btn nexus-btn-primary nexus-btn-sm"
                      ><span className="nexus-btn-content">Try in chat</span></Link> : null
                    ) : canManage ? (
                      <NexusButton
                        variant="primary"
                        size="sm"
                        style={{ flex: 1 }}
                        onClick={() => handleOpenConnect(def)}
                      >
                        Connect
                      </NexusButton>
                    ) : null}

                    {CONNECTOR_DOCS[def.key] && <Link
                      href={`/app/w/${workspace.id}/connections/docs?connector=${def.key}`}
                      className="nexus-btn nexus-btn-ghost nexus-btn-sm"
                      aria-label={`${def.name} setup guide`}
                    ><span className="nexus-btn-content"><BookOpen size={13} /> Guide</span></Link>}
                  </div>
                </div>
              );
            })}
          </div>
        )}


        <NexusDialog
          open={activeDialog === "CONNECT_KEY"}
          onClose={closeDialog}
          title={`Connect ${selectedDefinition?.name || "service"}`}
          description="NEXUS verifies your credentials before saving them to this workspace."
        >
          <form className={styles.form} onSubmit={handleSubmitApiKey}>
            <NexusInput
              id="connector-display-name"
              label="Connection name"
              value={displayNameInput}
              maxLength={100}
              onChange={(event) => setDisplayNameInput(event.target.value)}
              disabled={actionLoading}
            />
            {credentialFields.map((field) => (
              <NexusInput
                key={`${selectedDefinition?.key}-${field.fieldKey}`}
                id={`connector-field-${field.fieldKey}`}
                label={field.optional ? `${field.label} (optional)` : field.label}
                helperText={field.helpText}
                type={field.secret ? "password" : "text"}
                placeholder={field.placeholder}
                value={credentialValues[field.fieldKey] ?? ""}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                required={!field.optional}
                disabled={actionLoading}
                onChange={(event) => setCredentialValues((values) => ({ ...values, [field.fieldKey]: event.target.value }))}
              />
            ))}
            {feedbackMessage && <p className={styles.feedback} role="alert">{feedbackMessage}</p>}
            <div className={styles.formActions}>
              {selectedDefinition && CONNECTOR_DOCS[selectedDefinition.key] && (
                <Link href={`/app/w/${workspace.id}/connections/docs?connector=${selectedDefinition.key}`}
                  className="nexus-btn nexus-btn-ghost nexus-btn-sm" target="_blank" rel="noopener noreferrer">
                  <span className="nexus-btn-content"><BookOpen size={14} aria-hidden="true" /> Setup guide</span>
                </Link>
              )}
              <NexusButton variant="secondary" onClick={closeDialog} disabled={actionLoading}>Cancel</NexusButton>
              <NexusButton type="submit" variant="primary" loading={actionLoading}>Verify and connect</NexusButton>
            </div>
          </form>
        </NexusDialog>


        <NexusDialog
          open={activeDialog === "CONNECT_OAUTH"}
          onClose={closeDialog}
          title={`Connect ${selectedDefinition?.name || "account"}`}
          description="Sign in with the provider, then review the permissions it requests."
        >
          <div className={styles.form}>
            <div className={styles.oauthDetails}>
              <h3>What NEXUS can access</h3>
              <p>{selectedDefinition?.key === "instagram"
                ? "Use an Instagram Business or Creator account. NEXUS can read posts, comments and DMs. Publishing and replies require approval."
                : selectedDefinition?.key === "microsoft_365"
                  ? "NEXUS can read your profile, Outlook mail and calendar, and OneDrive files. Some work accounts require IT admin approval."
                  : (selectedDefinition && GOOGLE_PERMISSIONS[selectedDefinition.key])
                    || "The provider lists the permissions this integration needs before you approve the connection."}</p>
              <p><ShieldCheck size={15} aria-hidden="true" /> NEXUS stores the provider token for this workspace. Your password stays with the provider.</p>
            </div>
            {feedbackMessage && <p className={styles.feedback} role="alert">{feedbackMessage}</p>}
            <div className={styles.formActions}>
              <NexusButton variant="ghost" size="sm" disabled={actionLoading} onClick={() => {
                setCredentialValues({});
                setFeedbackMessage("");
                setActiveDialog("CONNECT_KEY");
              }}>Use an access token</NexusButton>
              <NexusButton variant="secondary" onClick={closeDialog} disabled={actionLoading}>Cancel</NexusButton>
              <NexusButton variant="primary" onClick={handleStartOAuth} loading={actionLoading}
                iconRight={<ArrowRight size={15} />}>Continue to {selectedDefinition?.name}</NexusButton>
            </div>
          </div>
        </NexusDialog>


        <NexusDialog
          open={activeDialog === "PERMISSIONS" && !disconnectTarget}
          onClose={closeDialog}
          title={`Manage ${selectedConnection?.displayName || "Connection"}`}
          description="Manage the tools available to each deployed agent. Actions that require approval will still ask you first."
        >
          <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
            {/* Connection Overview Header */}
            <div
              className={styles.notice}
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
                <div style={{ color: "#94a3b8" }}>Account</div>
                <div style={{ color: "#f8fafc" }}>{selectedConnection?.accountIdentifier || "Primary"}</div>
              </div>
              <div>
                <div style={{ color: "#64748b" }}>Last Verified</div>
                <div style={{ color: "#94a3b8" }}>
                  {selectedConnection?.lastVerifiedAt
                    ? new Date(selectedConnection.lastVerifiedAt).toLocaleString()
                    : "Never"}
                </div>
              </div>
            </div>

            {/* Agent Assignments List */}
            <div>
              <div style={{ fontSize: "14px", fontWeight: "600", color: "#f8fafc", marginBottom: "6px" }}>
                Agent access
              </div>
              <p style={{ fontSize: "12px", color: "#64748b", margin: "0 0 14px" }}>
                {selectedConnection?.connectorKey === "mcp_server"
                  ? "Grant each agent the MCP tools it needs. Tool calls wait for your approval."
                  : "Choose which tools each agent can use. Agents with workspace defaults use the standard tool policy."}
              </p>

              {deployments.length === 0 ? (
                <div style={{ padding: "20px", textAlign: "center", color: "#64748b", fontSize: "13px" }}>
                  No deployed agents in this workspace. Deploy agents from Workforce first.
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "14px", maxHeight: "320px", overflowY: "auto" }}>
                  {deployments.map((dep) => {
                    const selection = agentToolSelections[dep.id];
                    const currentTools = selection ?? [];
                    const currentPermission = selectedConnection?.agentPermissions.find((permission) => permission.agentDeploymentId === dep.id);
                    const status = selection ? (currentTools.length ? "Custom access" : "Blocked")
                      : currentPermission?.status === "REVOKED" ? "Revoked"
                      : selectedConnection?.connectorKey === "mcp_server" ? "No access" : "Workspace defaults";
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
                        <div className={styles.permissionsHeading}>
                          <div>
                            <span style={{ fontSize: "13px", fontWeight: "600", color: "#f8fafc" }}>
                              {dep.displayName || dep.name}
                            </span>
                            <span style={{ fontSize: "11px", color: "#64748b", marginLeft: "8px" }}>
                              {status}
                            </span>
                          </div>
                          <div className={styles.formActions}>
                            <NexusButton size="sm" variant="ghost" disabled={actionLoading || currentTools.length === allTools.length}
                              onClick={() => setAgentToolSelections((current) => ({ ...current, [dep.id]: allTools.map((tool) => tool.key) }))}>
                              Allow all
                            </NexusButton>
                            <NexusButton size="sm" variant="ghost" disabled={actionLoading || status === "Blocked" || status === "Revoked"}
                              onClick={() => setAgentToolSelections((current) => ({ ...current, [dep.id]: [] }))}>
                              Block all
                            </NexusButton>
                          </div>
                        </div>

                        {/* Tools Checkboxes */}
                        <div className={styles.permissionsGrid}>
                          {allTools.map((t) => {
                            const checked = currentTools.includes(t.key);
                            return (
                              <div key={t.key} style={{ padding: "2px 0" }}>
                                <NexusCheckbox
                                  checked={checked}
                                  disabled={actionLoading}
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

            {feedbackMessage && <p className={styles.feedback} role="alert">{feedbackMessage}</p>}

            {/* Modal Actions */}
            <div className={styles.formActions}>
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
                <NexusButton variant="secondary" onClick={closeDialog} disabled={actionLoading}>
                  Close
                </NexusButton>
                <NexusButton variant="primary" onClick={handleSavePermissions} disabled={!permissionUpdates.length} loading={actionLoading}>
                  Save permissions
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

      </main>
    </div>
  );
}
