"use client";
import { errorMessage } from "@/lib/error-message";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Archive,
  Building2,
  Check,
  ChevronRight,
  Cpu,
  ExternalLink,
  Key,
  LockKeyhole,
} from "lucide-react";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import WorkspaceSubpageHeader from "@/components/nexus/WorkspaceSubpageHeader";
import { useAuth } from "@/components/auth/AuthProvider";
import { useNexus } from "@/lib/nexus/store";
import {
  NexusButton,
  NexusInput,
  NexusTextarea,
  NexusSelect,
  NexusConfirmDialog,
  useNexusToast,
} from "@/components/nexus/ui";
import {
  REGION_OPTIONS,
  TIMEZONE_OPTIONS,
  CURRENCY_OPTIONS,
  LOCALE_OPTIONS,
  getDefaultsForRegion,
} from "@/lib/config/regions";

export default function WorkspaceSettingsClient({
  workspace: initialWorkspace,
}: {
  workspace: WorkspaceViewModel;
}) {
  const router = useRouter();
  const { addToast } = useNexusToast();
  const [workspace, setWorkspace] = useState<WorkspaceViewModel>(initialWorkspace);
  const [name, setName] = useState(workspace.name);
  const [description, setDescription] = useState(workspace.description || "");
  const [region, setRegion] = useState(workspace.region);
  const [timezone, setTimezone] = useState(workspace.timezone);
  const [currency, setCurrency] = useState(workspace.currency);
  const [locale, setLocale] = useState(workspace.locale);

  const { user } = useAuth();
  const canEdit = ["OWNER", "ADMIN"].includes(workspace.role);
  const [keyError, setKeyError] = useState(false);

  // Agent API Keys Vault state
  const [agentKeyStatuses, setAgentKeyStatuses] = useState<Array<{
    key: string;
    label: string;
    category: string;
    helper: string;
    isConfigured: boolean;
    maskedValue: string;
  }>>([]);
  const [agentKeyInputs, setAgentKeyInputs] = useState<Record<string, string>>({});
  const [savingAgentKeys, setSavingAgentKeys] = useState(false);
  const [agentKeysSuccess, setAgentKeysSuccess] = useState(false);
  const [activeKeyCategory, setActiveKeyCategory] = useState<string>("Social Media");

  const loadAgentKeys = useCallback((signal?: AbortSignal) => {
    if (!canEdit) return;
    fetch(`/api/workspaces/${workspace.id}/settings/agent-keys`, { signal })
      .then(async res => {
        if (!res.ok) throw Error();
        const data = await res.json() as { keys: typeof agentKeyStatuses };
        if (!Array.isArray(data.keys)) throw Error();
        if (!signal?.aborted) {
          setAgentKeyStatuses(data.keys);
          setKeyError(false);
        }
      })
      .catch(() => { if (!signal?.aborted) setKeyError(true); });
  }, [workspace.id, canEdit]);

  useEffect(() => {
    const controller = new AbortController();
    loadAgentKeys(controller.signal);
    return () => controller.abort();
  }, [loadAgentKeys]);

  const [savingGeneral, setSavingGeneral] = useState(false);
  const [savingRegional, setSavingRegional] = useState(false);
  const [generalSuccess, setGeneralSuccess] = useState(false);
  const [regionalSuccess, setRegionalSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Archive modal state
  const [confirmArchiveOpen, setConfirmArchiveOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);

  const isPersonal = workspace.type === "PERSONAL";
  const isOwner = workspace.role === "OWNER";

  const handleSaveAgentKeys = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAgentKeys(true);
    setAgentKeysSuccess(false);
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/settings/agent-keys`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keys: agentKeyInputs }),
      });
      const data: { error?: string } = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save agent API keys.");
      setAgentKeysSuccess(true);
      setAgentKeyInputs({});
      loadAgentKeys();
      addToast({
        type: "success",
        title: "Keys saved",
        description: "Saved to workspace storage.",
      });
    } catch (err) {
      addToast({ type: "error", title: "Key Save Failed", description: errorMessage(err) });
    } finally {
      setSavingAgentKeys(false);
    }
  };

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSavingGeneral(true);
    setError(null);
    setGeneralSuccess(false);

    try {
      const res = await fetch(`/api/workspaces/${workspace.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || null,
        }),
      });

      const data = (await res.json()) as { error?: string; workspace?: WorkspaceViewModel };
      if (!res.ok) throw new Error(data.error || "Failed to update workspace.");

      if (data.workspace) setWorkspace(data.workspace);
      setGeneralSuccess(true);
      addToast({
        type: "success",
        title: "Identity Saved",
        description: `Workspace identity updated to ${name.trim()}.`,
      });
      await useNexus.getState().loadWorkspaces();
      setTimeout(() => setGeneralSuccess(false), 4000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error saving changes.";
      setError(msg);
      addToast({ type: "error", title: "Update Failed", description: msg });
    } finally {
      setSavingGeneral(false);
    }
  };

  const handleSaveRegional = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRegional(true);
    setError(null);
    setRegionalSuccess(false);

    try {
      const res = await fetch(`/api/workspaces/${workspace.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          region,
          timezone,
          currency,
          locale,
        }),
      });

      const data = (await res.json()) as { error?: string; workspace?: WorkspaceViewModel };
      if (!res.ok) throw new Error(data.error || "Failed to update regional settings.");

      if (data.workspace) setWorkspace(data.workspace);
      setRegionalSuccess(true);
      addToast({
        type: "success",
        title: "Regional Defaults Saved",
        description: "Localization parameters committed to neural cluster.",
      });
      await useNexus.getState().loadWorkspaces();
      setTimeout(() => setRegionalSuccess(false), 4000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error saving settings.";
      setError(msg);
      addToast({ type: "error", title: "Regional Update Failed", description: msg });
    } finally {
      setSavingRegional(false);
    }
  };

  const handleArchive = async () => {
    setArchiving(true);
    setError(null);

    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/archive`, {
        method: "POST",
      });

      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to archive workspace.");

      addToast({
        type: "info",
        title: "Workspace Archived",
        description: `${workspace.name} has been archived.`,
      });
      await useNexus.getState().loadWorkspaces();
      useNexus.getState().enterWorkspace(null);
      router.push("/app");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error archiving workspace.";
      setError(msg);
      addToast({ type: "error", title: "Archival Failed", description: msg });
      setArchiving(false);
      setConfirmArchiveOpen(false);
    }
  };

  return (
    <div className="workspace-subpage-shell">
      {/* Sticky Top Header Navigation */}
      <WorkspaceSubpageHeader workspace={workspace} activeTab="settings" />

      {/* Main Content Container */}
      <div className="workspace-subpage-container narrow">
        {/* Hero Section */}
        <div className="workspace-subpage-hero">
          <div className="hero-eyebrow">
            <span className="hero-eyebrow-dot" />
            <span>Preferences</span>
          </div>
          <h1 className="hero-title">Workspace Settings</h1>
          <p className="hero-subtitle">
            Manage the name, region and connections for <strong>{workspace.name}</strong>.
          </p>
        </div>

        {error && (
          <div style={{ background: "rgba(239, 68, 68, 0.12)", border: "1px solid rgba(239, 68, 68, 0.3)", borderRadius: "8px", padding: "12px 16px", color: "#fca5a5", fontSize: "13px", marginBottom: "24px" }} role="alert">
            {error}
          </div>
        )}

        {/* AI & LLM Engine Configuration Banner */}
        <div
          style={{
            background: "rgba(149, 133, 240, 0.08)",
            border: "1px solid rgba(149, 133, 240, 0.25)",
            borderRadius: "12px",
            padding: "16px 20px",
            marginBottom: "24px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "16px",
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <Cpu size={22} style={{ color: "#b4a2f5", flexShrink: 0 }} />
            <div>
              <strong style={{ fontSize: "14px", color: "#fff", display: "block", marginBottom: "2px" }}>
                AI providers
              </strong>
              <span style={{ fontSize: "12px", color: "rgba(255, 255, 255, 0.6)" }}>
                Connect a model and test its response.
              </span>
            </div>
          </div>
          <Link
            href={`/app/w/${workspace.id}/ai`}
            className="subpage-3d-button"
            style={{ fontSize: "12px", padding: "6px 14px", flexShrink: 0 }}
          >
            <span>Open AI Setup</span>
            <ChevronRight size={12} />
          </Link>
        </div>

        <section className="workspace-member-section" style={{ marginBottom: "24px" }}>
          <h2 style={{ fontSize: 17 }}>Google connections</h2>
          <p className="body-copy" style={{ marginBlock: 10 }}>
            An installation administrator manages the Google OAuth credentials for all workspaces.
            Connect your own Gmail, Calendar and Drive accounts in Integrations.
          </p>
          <div className="nexus-page-message-actions">
            <Link className="control secondary" href={`/app/w/${workspace.id}/connections`}>Integrations <ExternalLink size={14} /></Link>
            {user.isAdmin && <Link className="control secondary" href="/app/settings#google-connections">Manage server credentials <ExternalLink size={14} /></Link>}
          </div>
        </section>

      {keyError && <p role="alert">Couldn’t load agent keys. <button className="control" onClick={() => loadAgentKeys()}>Try again</button></p>}
      {canEdit && agentKeyStatuses.length > 0 && (
      <div className="auth-surface glass" style={{ width: "100%", marginBottom: "24px", padding: "24px", border: "1px solid rgba(0, 229, 255, 0.2)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <Key size={20} style={{ color: "#00E5FF" }} />
            <h2 style={{ fontSize: "18px", margin: 0, color: "#ebe3f5" }}>
              Stored API keys
            </h2>
          </div>
          <span style={{ fontSize: "11px", color: "#00E5FF", background: "rgba(0, 229, 255, 0.1)", border: "1px solid rgba(0, 229, 255, 0.25)", padding: "3px 8px", borderRadius: "12px", fontWeight: 600 }}>
            {agentKeyStatuses.filter(item => item.isConfigured).length} saved
          </span>
        </div>
        <p style={{ fontSize: "12px", color: "#a494ba", margin: "0 0 16px", lineHeight: "1.6" }}>
          Store keys for {workspace.name}. Saving a key here does not activate an integration or grant an agent access. Use Integrations to connect accounts and manage permissions.
        </p>

        {/* Category Filter Tabs */}
        <div style={{ display: "flex", gap: "8px", marginBottom: "18px", borderBottom: "1px solid rgba(255, 255, 255, 0.08)", paddingBottom: "10px", flexWrap: "wrap" }}>
          {["Social Media", "Research & Web", "Financial & VC", "Engineering"].map(cat => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveKeyCategory(cat)}
              style={{
                padding: "6px 14px",
                borderRadius: "6px",
                background: activeKeyCategory === cat ? "rgba(0, 229, 255, 0.15)" : "rgba(255, 255, 255, 0.04)",
                border: activeKeyCategory === cat ? "1px solid rgba(0, 229, 255, 0.4)" : "1px solid rgba(255, 255, 255, 0.08)",
                color: activeKeyCategory === cat ? "#00E5FF" : "#a494ba",
                fontSize: "12px",
                fontWeight: activeKeyCategory === cat ? 700 : 500,
                cursor: "pointer",
                transition: "all 0.2s ease",
              }}
            >
              {cat}
            </button>
          ))}
        </div>

        <form onSubmit={handleSaveAgentKeys}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", marginBottom: "20px" }}>
            {agentKeyStatuses
              .filter(k => k.category === activeKeyCategory)
              .map(item => {
                const currentVal = agentKeyInputs[item.key] ?? "";
                return (
                  <div
                    key={item.key}
                    style={{
                      background: "rgba(10, 14, 24, 0.6)",
                      border: "1px solid rgba(255, 255, 255, 0.07)",
                      borderRadius: "8px",
                      padding: "14px",
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "space-between",
                    }}
                  >
                    <div>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "6px" }}>
                        <span style={{ fontSize: "12px", fontWeight: 600, color: "#f0ebfa" }}>
                          {item.label}
                        </span>
                        {item.isConfigured ? (
                          <span style={{ fontSize: "10px", color: "#69F0AE", background: "rgba(105, 240, 174, 0.12)", padding: "2px 6px", borderRadius: "4px", fontWeight: 700 }}>
                            SAVED ({item.maskedValue})
                          </span>
                        ) : (
                          <span style={{ fontSize: "10px", color: "#fca5a5", background: "rgba(239, 68, 68, 0.12)", padding: "2px 6px", borderRadius: "4px", fontWeight: 600 }}>
                            NOT SAVED
                          </span>
                        )}
                      </div>
                      <p style={{ fontSize: "11px", color: "var(--muted)", margin: "0 0 10px", lineHeight: "1.4" }}>
                        {item.helper}
                      </p>
                    </div>

                    <NexusInput
                      id={`key-${item.key}`}
                      type="password"
                      value={currentVal}
                      onChange={e => { setAgentKeysSuccess(false); setAgentKeyInputs(prev => ({ ...prev, [item.key]: e.target.value })); }}
                      placeholder={item.isConfigured ? "•••••••••••••••••••• (leave blank to keep current)" : `Enter ${item.label}`}
                      disabled={!canEdit || savingAgentKeys}
                      style={{ fontSize: "12px" }}
                    />
                  </div>
                );
              })}
          </div>

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ fontSize: "11.5px", color: "#a594fd" }}>
              Leave fields blank to keep stored keys.
            </span>
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              {agentKeysSuccess && (
                <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", color: "#69F0AE", fontSize: "12px" }}>
                  <Check size={14} /> Keys saved
                </span>
              )}
              {canEdit && (
                <NexusButton type="submit" variant="primary" size="sm" disabled={!Object.values(agentKeyInputs).some(value => value.trim())} loading={savingAgentKeys}>
                  Save Agent Keys
                </NexusButton>
              )}
            </div>
          </div>
        </form>
      </div>
      )}

      {/* General Settings */}
      <div className="auth-surface glass" style={{ width: "100%", marginBottom: "24px", padding: "24px" }}>
        <h2 style={{ fontSize: "18px", margin: "0 0 6px", color: "#ebe3f5" }}>General Identity</h2>
        <p style={{ fontSize: "12px", color: "#a494ba", margin: "0 0 20px" }}>
          Workspace naming and identity representation across neural scene and command docks.
        </p>

        <form onSubmit={handleSaveGeneral}>
          <div style={{ marginBottom: "16px" }}>
            <NexusInput
              id="settings-name"
              label="Workspace Display Name"
              type="text"
              value={name}
              onChange={e => setName(e.target.value)}
              maxLength={100}
              required
              disabled={!canEdit || savingGeneral}
              leftIcon={<Building2 size={16} />}
            />
          </div>

          <div style={{ marginBottom: "16px" }}>
            <NexusTextarea
              id="settings-desc"
              label="Description"
              value={description}
              onChange={e => setDescription(e.target.value)}
              rows={2}
              maxLength={500}
              disabled={!canEdit || savingGeneral}
            />
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", marginBottom: "20px", fontSize: "12px", color: "#9b8dae" }}>
            <div style={{ background: "rgba(12, 11, 20, 0.6)", padding: "10px 14px", borderRadius: "4px", border: "1px solid rgba(180, 166, 211, 0.1)" }}>
              <span style={{ display: "block", color: "#8c7e9f", marginBottom: "2px", fontSize: "11px", letterSpacing: "0.08em", textTransform: "uppercase" }}>Type</span>
              <strong style={{ color: isPersonal ? "#789fc4" : "#a88be8" }}>{workspace.type}</strong>
            </div>
            <div style={{ background: "rgba(12, 11, 20, 0.6)", padding: "10px 14px", borderRadius: "4px", border: "1px solid rgba(180, 166, 211, 0.1)" }}>
              <span style={{ display: "block", color: "#8c7e9f", marginBottom: "2px", fontSize: "11px", letterSpacing: "0.08em", textTransform: "uppercase" }}>Slug Identifier</span>
              <span style={{ color: "#ebe3f5", fontFamily: "monospace", fontSize: "12px" }}>{workspace.slug}</span>
            </div>
          </div>

          {canEdit && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "10px" }}>
              {generalSuccess && (
                <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", color: "#8ee0b0", fontSize: "12px" }}>
                  <Check size={14} /> Identity Saved
                </span>
              )}
              <NexusButton type="submit" variant="primary" loading={savingGeneral} disabled={!name.trim()}>
                Save Identity
              </NexusButton>
            </div>
          )}
        </form>
      </div>

      {/* Regional Operational Settings */}
      <div className="auth-surface glass" style={{ width: "100%", marginBottom: "24px", padding: "24px" }}>
        <h2 style={{ fontSize: "18px", margin: "0 0 6px", color: "#ebe3f5" }}>Regional Operating Defaults</h2>
        <p style={{ fontSize: "12px", color: "#a494ba", margin: "0 0 20px" }}>
          Operational localization parameters. Configured for Asian and global multi-region enterprise environments.
        </p>

        <form onSubmit={handleSaveRegional}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", marginBottom: "20px" }}>
            <NexusSelect
              id="reg-region"
              label="Region"
              value={region}
              onChange={val => {
                setRegion(val);
                const defaults = getDefaultsForRegion(val);
                setTimezone(defaults.timezone);
                setCurrency(defaults.currency);
                setLocale(defaults.locale);
              }}
              options={REGION_OPTIONS}
              searchable
              disabled={!canEdit || savingRegional}
            />

            <NexusSelect
              id="reg-tz"
              label="Timezone"
              value={timezone}
              onChange={val => setTimezone(val)}
              options={TIMEZONE_OPTIONS}
              searchable
              disabled={!canEdit || savingRegional}
            />

            <NexusSelect
              id="reg-currency"
              label="Operational Currency"
              value={currency}
              onChange={val => setCurrency(val)}
              options={CURRENCY_OPTIONS}
              searchable
              disabled={!canEdit || savingRegional}
            />

            <NexusSelect
              id="reg-locale"
              label="Locale"
              value={locale}
              onChange={val => setLocale(val)}
              options={LOCALE_OPTIONS}
              searchable
              disabled={!canEdit || savingRegional}
            />
          </div>

          {canEdit && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "10px" }}>
              {regionalSuccess && (
                <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", color: "#8ee0b0", fontSize: "12px" }}>
                  <Check size={14} /> Regional Saved
                </span>
              )}
              <NexusButton type="submit" variant="primary" loading={savingRegional}>
                Save Regional Defaults
              </NexusButton>
            </div>
          )}
        </form>
      </div>

      {/* Danger Zone / Archiving */}
      <div className="auth-surface glass" style={{ width: "100%", padding: "24px", borderColor: isPersonal ? "rgba(181,162,212,0.18)" : "rgba(239, 68, 68, 0.25)" }}>
        <h2 style={{ fontSize: "18px", margin: "0 0 6px", color: isPersonal ? "#ebe3f5" : "#fca5a5" }}>
          Security & Lifecycle
        </h2>
        {isPersonal ? (
          <div style={{ display: "flex", alignItems: "center", gap: "12px", color: "#a494ba", fontSize: "13px" }}>
            <LockKeyhole size={18} style={{ color: "#789fc4" }} />
            <span>
              Your <strong>Personal Workspace</strong> is the permanent root tenant for your private intelligence and cannot be archived or deleted.
            </span>
          </div>
        ) : (
          <div>
            <p style={{ fontSize: "12px", color: "#a494ba", margin: "0 0 16px" }}>
              Archiving removes this workspace from the active 3D neural scene and restricts direct operations. Data is preserved safely and can be restored by the owner.
            </p>
            {isOwner ? (
              <NexusButton
                type="button"
                variant="danger"
                onClick={() => setConfirmArchiveOpen(true)}
                icon={<Archive size={14} />}
              >
                Archive Business Workspace
              </NexusButton>
            ) : (
              <p style={{ fontSize: "12px", color: "#8c7e9f" }}>
                Only the workspace OWNER may archive this business.
              </p>
            )}
          </div>
        )}
      </div>

      {/* Close workspace-subpage-container */}
      </div>

      {/* Fully Centered NEXUS Confirm Dialog (Section 23, 24, 30) */}
      <NexusConfirmDialog
        isOpen={confirmArchiveOpen}
        onClose={() => !archiving && setConfirmArchiveOpen(false)}
        onConfirm={handleArchive}
        title={`Archive ${workspace.name}?`}
        eyebrow="CONFIRM ARCHIVAL"
        description={`This will safely deactivate ${workspace.name} and remove its cluster from your global 3D neural universe. No application records will be deleted.`}
        confirmText="Archive Workspace"
        cancelText="Cancel"
        variant="danger"
        loading={archiving}
      />
    </div>
  );
}
