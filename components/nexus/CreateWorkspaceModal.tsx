"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Building2, Globe, ShieldCheck } from "lucide-react";
import { useNexus } from "@/lib/nexus/store";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import {
  NexusDialog,
  NexusButton,
  NexusInput,
  NexusTextarea,
  NexusSelect,
} from "./ui";
import {
  REGION_OPTIONS,
  TIMEZONE_OPTIONS,
  CURRENCY_OPTIONS,
  LOCALE_OPTIONS,
  getDefaultsForRegion,
} from "@/lib/config/regions";

export default function CreateWorkspaceModal() {
  const router = useRouter();
  const open = useNexus(s => s.createWorkspaceOpen);
  const setOpen = useNexus(s => s.setCreateWorkspaceOpen);
  const enterWorkspace = useNexus(s => s.enterWorkspace);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [region, setRegion] = useState("SG");
  const [timezone, setTimezone] = useState("Asia/Singapore");
  const [currency, setCurrency] = useState("SGD");
  const [locale, setLocale] = useState("en-SG");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (loading) return;
    setError(null);
    setOpen(false);
  };

  const handleRegionChange = (newRegion: string) => {
    setRegion(newRegion);
    const defaults = getDefaultsForRegion(newRegion);
    setTimezone(defaults.timezone);
    setCurrency(defaults.currency);
    setLocale(defaults.locale);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    if (!name.trim()) {
      setError("Please enter a business name.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || undefined,
          region,
          timezone,
          currency,
          locale,
        }),
      });

      const data = (await res.json()) as { error?: string; workspace?: WorkspaceViewModel };

      if (!res.ok) {
        throw new Error(data.error || "Failed to create business workspace.");
      }

      if (data.workspace) {
        const workspace = data.workspace;
        useNexus.setState((state) => ({
          workspaces: [...state.workspaces.filter((item) => item.id !== workspace.id), workspace],
        }));
        if (enterWorkspace(workspace.id)) router.push(`/app/w/${encodeURIComponent(workspace.id)}`);
      }
      setOpen(false);
      setName("");
      setDescription("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <NexusDialog
      open={open}
      onClose={close}
      size="md"
      title="Create a business workspace"
      description="Choose a workspace name and regional defaults."
      footer={
        <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end", width: "100%" }}>
          <NexusButton variant="secondary" onClick={close} disabled={loading}>
            Cancel
          </NexusButton>
          <NexusButton
            variant="primary"
            type="submit"
            form="new-workspace-form"
            loading={loading}
            disabled={!name.trim()}
          >
            Create workspace
          </NexusButton>
        </div>
      }
    >
      <form id="new-workspace-form" onSubmit={handleSubmit}>
        {error && (
          <div
            className="auth-error-banner"
            role="alert"
            style={{
              background: "rgba(239, 68, 68, 0.12)",
              border: "1px solid rgba(239, 68, 68, 0.3)",
              borderRadius: "6px",
              padding: "10px 14px",
              color: "#fca5a5",
              fontSize: "12px",
              marginBottom: "16px",
            }}
          >
            {error}
          </div>
        )}

        <NexusInput
          label="Workspace name"
          placeholder="e.g. NEXUS Business Pte. Ltd."
          value={name}
          onChange={e => setName(e.target.value)}
          leftIcon={<Building2 size={16} />}
          required
          autoFocus
          maxLength={100}
          disabled={loading}
        />

        <NexusTextarea
          label="Description (optional)"
          placeholder="Enterprise operations and customer intelligence."
          value={description}
          onChange={e => setDescription(e.target.value)}
          rows={2}
          maxLength={500}
          disabled={loading}
        />

        <div className="nexus-workspace-fields">
          <NexusSelect
            label="Region"
            value={region}
            onChange={handleRegionChange}
            options={REGION_OPTIONS}
            searchable
            disabled={loading}
          />

          <NexusSelect
            label="Timezone"
            value={timezone}
            onChange={setTimezone}
            options={TIMEZONE_OPTIONS}
            searchable
            disabled={loading}
          />
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "14px", marginBottom: "16px" }}>
          <NexusSelect
            label="Currency"
            value={currency}
            onChange={setCurrency}
            options={CURRENCY_OPTIONS}
            searchable
            disabled={loading}
          />

          <NexusSelect
            label="Locale"
            value={locale}
            onChange={setLocale}
            options={LOCALE_OPTIONS}
            searchable
            disabled={loading}
          />
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "10px 14px",
            background: "rgba(149, 133, 240, 0.06)",
            border: "1px solid rgba(149, 133, 240, 0.16)",
            borderRadius: "6px",
            fontSize: "12px",
            color: "#a494ba",
            marginTop: "12px",
          }}
        >
          <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <ShieldCheck size={14} style={{ color: "var(--color-success)" }} /> Strict Tenant Isolation
          </span>
          <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <Globe size={14} style={{ color: "var(--color-warning)" }} /> {timezone}
          </span>
        </div>
      </form>
    </NexusDialog>
  );
}
