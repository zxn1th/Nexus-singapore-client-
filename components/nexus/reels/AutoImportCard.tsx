"use client";

import { useCallback, useEffect, useState } from "react";
import { FolderSync, RefreshCw } from "lucide-react";
import { NexusButton, NexusSwitch } from "@/components/nexus/ui";

interface AutoImportView {
  enabled: boolean;
  isTarget: boolean;
  folder: string;
  lastScanAt: string | null;
  lastScanSummary: string | null;
  cleanupEnabled: boolean;
  lastCleanupOn: string | null;
  lastCleanupSummary: string | null;
  recent: Array<{ title: string | null; status: string; reason: string | null; at: string }>;
}

const STATUS: Record<string, string> = { IMPORTED: "added", DUPLICATE: "already in the library", TOO_LARGE: "too big (over 10 MB)", FAILED: "could not be added" };

/** Owner only: released reels from his reels folder go into the library by themselves. Hidden for everyone else. */
export default function AutoImportCard({ workspaceId, panelStyle }: { workspaceId: string; panelStyle: React.CSSProperties }) {
  const url = `/api/workspaces/${workspaceId}/reels/auto-import`;
  const [v, setV] = useState<AutoImportView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(url, { cache: "no-store" }).catch(() => null);
    if (res?.ok) setV((await res.json()) as AutoImportView);
  }, [url]);
  useEffect(() => {
    // Loads once on open.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const send = async (init: RequestInit) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json" } });
      const data = (await res.json().catch(() => ({}))) as AutoImportView & { error?: string };
      if (!res.ok) throw new Error(data.error || "Not saved. Try again.");
      setV(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Not saved. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (!v) return null;
  return (
    <section style={panelStyle} aria-label="Add released reels automatically">
      <h2 style={{ fontSize: "15px", color: "#e2e8f0", margin: "0 0 6px", display: "flex", gap: "8px", alignItems: "center" }}>
        <FolderSync size={16} color="#4ecdc4" aria-hidden="true" /> Add released reels automatically
      </h2>
      <p style={{ color: "#94a3b8", fontSize: "13px", margin: "0 0 10px", lineHeight: 1.5 }}>
        Every 10 minutes NEXUS checks {v.folder} and adds each reel folder that has OK-TO-UPLOAD.txt and one video. Reels with separate brand-routing rules are not automatically added.
      </p>
      <NexusSwitch checked={v.enabled} disabled={busy} onChange={(on) => void send({ method: "PATCH", body: JSON.stringify({ enabled: on }) })} label="Add released reels automatically" />
      {!v.isTarget && v.enabled && (
        <p style={{ color: "#fbbf24", fontSize: "12.5px", margin: "8px 0 0" }}>Reels are added to your other workspace (the one with your reels library). Switch it on here to use this workspace instead.</p>
      )}
      <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap", marginTop: "10px" }}>
        <NexusButton variant="ghost" size="sm" loading={busy} icon={<RefreshCw size={13} />} onClick={() => void send({ method: "POST", body: JSON.stringify({ action: "scan" }) })}>
          Check now
        </NexusButton>
        <span style={{ color: "#94a3b8", fontSize: "12.5px" }}>
          {v.lastScanAt ? `Last check ${new Date(v.lastScanAt).toLocaleString("en-SG")}: ${v.lastScanSummary || ""}` : "Not checked yet."}
        </span>
      </div>
      <div style={{ borderTop: "1px solid rgba(255,255,255,0.08)", marginTop: "12px", paddingTop: "12px" }}>
        <NexusSwitch
          checked={v.cleanupEnabled}
          disabled={busy}
          onChange={(on) => void send({ method: "PATCH", body: JSON.stringify({ cleanupEnabled: on }) })}
          label="Delete posted reels' video copies 10 days after their last post"
        />
        <p style={{ color: "#94a3b8", fontSize: "12.5px", margin: "6px 0 0", lineHeight: 1.5 }}>
          Every day from 3am, while NEXUS is open. The Instagram posts stay. Text notes (caption, script, brief) stay. Videos are deleted for good, not to the Recycle Bin.
          {v.lastCleanupSummary ? ` Last clean-up${v.lastCleanupOn ? ` (${v.lastCleanupOn})` : ""}: ${v.lastCleanupSummary}` : ""}
        </p>
      </div>
      {error && <p style={{ color: "#fca5a5", fontSize: "12.5px", margin: "8px 0 0" }}>{error}</p>}
      {v.recent.length > 0 && (
        <ul style={{ margin: "10px 0 0", paddingLeft: "18px", color: "#cbd5e1", fontSize: "12.5px", lineHeight: 1.6 }}>
          {v.recent.slice(0, 5).map((r, i) => (
            <li key={i}>
              {r.title || "Reel"}: {STATUS[r.status] || r.status.toLowerCase()}
              {r.status === "FAILED" && r.reason ? ` (${r.reason})` : ""}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
