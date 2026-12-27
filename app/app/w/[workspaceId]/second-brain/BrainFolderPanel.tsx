"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, FolderOpen, FolderSync, RefreshCw } from "lucide-react";
import { NexusButton, useNexusToast } from "@/components/nexus/ui";

interface FolderFile {
  relPath: string;
  status: "SYNCED" | "FAILED" | "SKIPPED" | string;
  errorMessage: string | null;
  sizeBytes: number;
  syncedAt: string;
}

interface FolderStatus {
  enabled: boolean;
  folderPath: string;
  isDefault: boolean;
  exists: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
  synced: number;
  failed: number;
  skipped: number;
  files: FolderFile[];
  available: boolean;
}

const POLL_MS = 30000;
const panel = { background: "rgba(15, 23, 42, 0.6)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "14px", padding: "18px" };
const inputStyle = {
  background: "rgba(2, 6, 23, 0.6)",
  border: "1px solid rgba(255,255,255,0.12)",
  borderRadius: "8px",
  color: "#e2e8f0",
  fontSize: "13px",
  padding: "7px 10px",
  flex: 1,
  minWidth: "260px",
};

async function readReply(res: Response): Promise<FolderStatus> {
  const data = (await res.json().catch(() => ({}))) as FolderStatus & { error?: string };
  if (!res.ok) throw new Error(res.status === 403 ? "Only the workspace owner or an admin can change the folder." : data.error || "NEXUS couldn't do that. Try again.");
  return data;
}

function messageOf(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

function when(iso: string | null): string {
  if (!iso) return "not yet";
  const d = new Date(iso);
  return d.toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** The watched "NEXUS Brain" folder: drop documents in it and they appear in the Second Brain. */
export default function BrainFolderPanel({ workspaceId, onSynced }: { workspaceId: string; onSynced?: () => void }) {
  const { addToast } = useNexusToast();
  const base = `/api/workspaces/${workspaceId}/second-brain/folder`;
  const [status, setStatus] = useState<FolderStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [pathInput, setPathInput] = useState("");
  const [pathError, setPathError] = useState<string | null>(null);

  const load = useCallback(
    () =>
      fetch(base, { cache: "no-store" })
        .then(readReply)
        .then((next) => {
          setStatus(next);
          setLoadError(null);
        })
        .catch((err: unknown) => setLoadError(messageOf(err, "Couldn't load the folder status."))),
    [base]
  );

  useEffect(() => {
    let cancelled = false;
    fetch(base, { cache: "no-store" })
      .then(readReply)
      .then((next) => !cancelled && setStatus(next))
      .catch((err: unknown) => !cancelled && setLoadError(messageOf(err, "Couldn't load the folder status.")));
    const timer = setInterval(() => void load(), POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [base, load]);

  const send = async (body: Record<string, unknown>, done?: string) => {
    setBusy(true);
    try {
      const next = await readReply(await fetch(base, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
      setStatus(next);
      if (done) addToast({ type: "success", title: done });
      onSynced?.();
      return true;
    } catch (err) {
      const message = messageOf(err, "NEXUS couldn't do that. Try again.");
      if (body.folderPath !== undefined) setPathError(message);
      else addToast({ type: "error", title: "Not done", description: message });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const openFolder = async () => {
    try {
      const res = await fetch(`${base}/open`, { method: "POST" });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error || "Couldn't open the folder.");
    } catch (err) {
      addToast({ type: "error", title: "Couldn't open the folder", description: messageOf(err, "Couldn't open the folder.") });
    }
  };

  const savePath = async (value: string | null) => {
    setPathError(null);
    if (await send({ folderPath: value }, "Folder changed")) setEditing(false);
  };

  if (loadError && !status) {
    return (
      <div style={{ ...panel, color: "#f87171", fontSize: "13px", display: "flex", gap: "8px", alignItems: "center" }}>
        <AlertCircle size={14} /> {loadError}
      </div>
    );
  }
  if (!status) return null;

  const problems = status.files.filter((f) => f.status !== "SYNCED");
  return (
    <section style={panel} aria-label="NEXUS Brain folder">
      <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", alignItems: "flex-start" }}>
        <div style={{ minWidth: 0 }}>
          <h3 style={{ margin: 0, fontSize: "15px", fontWeight: 600, color: "#f8fafc", display: "flex", alignItems: "center", gap: "8px" }}>
            <FolderSync size={16} color="#00e5ff" /> NEXUS Brain folder
          </h3>
          <p style={{ margin: "4px 0 0", fontSize: "12.5px", color: "#94a3b8", maxWidth: "640px", lineHeight: 1.5 }}>
            Drop documents in this folder and NEXUS adds them to your Second Brain while it&apos;s running. Change a file and it&apos;s read again; delete it and it&apos;s
            removed here too. NEXUS only reads the folder and never changes your files.
          </p>
        </div>
        {status.available && (
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            {status.enabled && (
              <>
                <NexusButton variant="ghost" size="sm" icon={<FolderOpen size={13} />} onClick={() => void openFolder()}>
                  Open folder
                </NexusButton>
                <NexusButton variant="ghost" size="sm" loading={busy} icon={<RefreshCw size={13} />} onClick={() => void send({ syncNow: true }, "Folder synced")}>
                  Sync now
                </NexusButton>
              </>
            )}
            <NexusButton variant={status.enabled ? "ghost" : "primary"} size="sm" loading={busy} onClick={() => void send({ enabled: !status.enabled }, status.enabled ? "Stopped watching the folder" : "Watching the folder")}>
              {status.enabled ? "Stop watching" : "Start watching"}
            </NexusButton>
          </div>
        )}
      </div>

      {!status.available ? (
        <p style={{ margin: "12px 0 0", fontSize: "13px", color: "#94a3b8" }}>The NEXUS Brain folder works in the NEXUS desktop app on your PC.</p>
      ) : (
        <div style={{ marginTop: "14px", display: "grid", gap: "10px" }}>
          <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", fontSize: "13px" }}>
            <span style={{ color: "#64748b" }}>Folder</span>
            {editing ? (
              <>
                <input value={pathInput} onChange={(e) => setPathInput(e.target.value)} placeholder={status.folderPath} style={inputStyle} aria-label="Folder path" />
                <NexusButton size="sm" variant="primary" loading={busy} onClick={() => void savePath(pathInput)}>
                  Use this folder
                </NexusButton>
                {!status.isDefault && (
                  <NexusButton size="sm" variant="ghost" onClick={() => void savePath(null)}>
                    Back to the default
                  </NexusButton>
                )}
                <NexusButton size="sm" variant="ghost" onClick={() => (setEditing(false), setPathError(null))}>
                  Cancel
                </NexusButton>
              </>
            ) : (
              <>
                <code style={{ color: "#e2e8f0", background: "rgba(255,255,255,0.04)", padding: "3px 8px", borderRadius: "6px", wordBreak: "break-all" }}>{status.folderPath}</code>
                <button
                  type="button"
                  onClick={() => (setEditing(true), setPathInput(status.folderPath))}
                  style={{ background: "none", border: 0, color: "#00e5ff", fontSize: "12.5px", cursor: "pointer" }}
                >
                  Change
                </button>
              </>
            )}
          </div>
          {editing && (
            <p style={{ margin: 0, fontSize: "12px", color: "#94a3b8" }}>
              Pick a folder outside OneDrive and outside Windows folders. Changing it removes the documents NEXUS added from the old folder.
            </p>
          )}
          {pathError && (
            <p style={{ margin: 0, fontSize: "12.5px", color: "#f87171", display: "flex", gap: "6px", alignItems: "center" }}>
              <AlertCircle size={13} /> {pathError}
            </p>
          )}

          {status.enabled ? (
            <div style={{ display: "flex", gap: "18px", flexWrap: "wrap", fontSize: "13px", color: "#cbd5e1" }}>
              <span style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                <CheckCircle2 size={13} color="#34d399" /> {status.synced} file{status.synced === 1 ? "" : "s"} synced
              </span>
              {status.failed > 0 && <span style={{ color: "#f87171" }}>{status.failed} couldn&apos;t be added</span>}
              {status.skipped > 0 && <span style={{ color: "#94a3b8" }}>{status.skipped} skipped</span>}
              <span style={{ color: "#94a3b8" }}>Last sync: {when(status.lastSyncAt)}</span>
            </div>
          ) : (
            <p style={{ margin: 0, fontSize: "13px", color: "#94a3b8" }}>
              Not watching yet. Press Start watching and NEXUS creates the folder (with a short README) and reads anything you put in it.
            </p>
          )}

          {status.enabled && status.lastError && (
            <p style={{ margin: 0, fontSize: "12.5px", color: "#fbbf24", display: "flex", gap: "6px", alignItems: "center" }}>
              <AlertCircle size={13} /> {status.lastError}
            </p>
          )}

          {status.enabled && problems.length > 0 && (
            <div style={{ display: "grid", gap: "4px" }}>
              {problems.slice(0, 20).map((f) => (
                <div key={f.relPath} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1.4fr)", gap: "12px", fontSize: "12.5px" }}>
                  <span style={{ color: "#e2e8f0", wordBreak: "break-all" }}>{f.relPath}</span>
                  <span style={{ color: f.status === "FAILED" ? "#f87171" : "#94a3b8" }}>{f.errorMessage || (f.status === "FAILED" ? "Couldn't be added." : "Skipped.")}</span>
                </div>
              ))}
              {problems.length > 20 && <span style={{ fontSize: "12px", color: "#64748b" }}>And {problems.length - 20} more.</span>}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
