"use client";

import { startPageRequest } from "@/components/nexus/start-page-request";

import { errorMessage } from "@/lib/error-message";
import { useCallback, useEffect, useRef, useState } from "react";
import { Film, FolderUp, PauseCircle, PlayCircle, Trash2, UploadCloud, AlertCircle } from "lucide-react";
import { NexusButton, useNexusToast } from "@/components/nexus/ui";
import AutoImportCard from "@/components/nexus/reels/AutoImportCard";
import { parseCaptionFile, planImport, type ImportPlanItem } from "@/lib/nexus/reels/import-rules";

interface LibraryUse {
  account: string;
  date: string;
  time: string;
  status: string;
  trial: boolean;
}

interface LibraryItem {
  id: string;
  title: string;
  originalName: string;
  sizeBytes: number;
  series: string | null;
  episode: number | null;
  onHold: boolean;
  caption: string | null;
  uses: LibraryUse[];
}

interface Prepared extends ImportPlanItem {
  file: File;
  caption: string | null;
  onHold: boolean;
}

const MAX_HEADER_CAPTION = 6000; // longer captions are saved in a second request
const USE_COLOR: Record<string, string> = {
  PUBLISHED: "#34d399",
  APPROVED: "#38bdf8",
  PUBLISHING: "#38bdf8",
  PLANNED: "#fbbf24",
  FAILED: "#f87171",
};

const panel = { background: "rgba(15, 23, 42, 0.6)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "14px", padding: "18px" };

function mb(bytes: number): string {
  return `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`;
}

function relativePath(file: File): string {
  return ((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name).replace(/\\/g, "/");
}

async function readJson<T = object>(res: Response): Promise<Partial<T>> {
  const data = (await res.json().catch(() => ({}))) as Partial<T> & { error?: string };
  if (!res.ok) throw new Error(data.error || "The request failed.");
  return data;
}

function uploadOne(url: string, file: File, caption: string | null, onProgress: (sent: number) => void): Promise<{ id: string; duplicate: boolean }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    if (caption) xhr.setRequestHeader("x-reel-caption", encodeURIComponent(caption));
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      let data: { id?: string; duplicate?: boolean; error?: string } = {};
      try {
        data = JSON.parse(xhr.responseText || "{}");
      } catch {
        // keep the empty object
      }
      if (xhr.status >= 200 && xhr.status < 300 && typeof data.id === "string") {
        resolve({ id: data.id, duplicate: data.duplicate === true });
      }
      else reject(new Error(data.error || `Upload failed (HTTP ${xhr.status}).`));
    };
    xhr.onerror = () => reject(new Error("Upload failed. Is NEXUS still running?"));
    xhr.send(file);
  });
}

export default function ReelLibraryPanel({ workspaceId }: { workspaceId: string }) {
  const { addToast } = useNexusToast();
  const base = `/api/workspaces/${workspaceId}/reels/library`;
  const folderInput = useRef<HTMLInputElement>(null);
  const filesInput = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [prepared, setPrepared] = useState<{ fresh: Prepared[]; known: number } | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number; sentBytes: number; totalBytes: number; current: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const data = await readJson<{ items?: LibraryItem[] }>(await fetch(base, { cache: "no-store", signal }));
      if (signal?.aborted) return;
      setItems(data.items || []);
      setError(null);
    } catch (err) {
      if (!signal?.aborted) setError(errorMessage(err, "Could not load the reels library."));
    }
  }, [base]);

  useEffect(() => {
    return startPageRequest(signal => void load(signal));
  }, [load]);

  useEffect(() => {
    // Folder picking is a non-standard attribute, so it is set on the element directly.
    folderInput.current?.setAttribute("webkitdirectory", "");
    folderInput.current?.setAttribute("directory", "");
  }, []);

  async function prepare(list: FileList | null) {
    if (!list || list.length === 0) return;
    const files = Array.from(list);
    const byPath = new Map(files.map((f) => [relativePath(f), f]));
    const plan = planImport(files.map((f) => ({ path: relativePath(f), size: f.size })));
    if (plan.length === 0) {
      addToast({ type: "error", title: "No videos found", description: "Choose a folder or files with MP4 or MOV videos." });
      return;
    }
    const known = new Set(items.map((i) => `${i.originalName}|${i.sizeBytes}`));
    const fresh: Prepared[] = [];
    let skipped = 0;
    for (const item of plan) {
      if (known.has(`${item.videoPath}|${item.size}`)) {
        skipped += 1;
        continue;
      }
      const captionFile = item.captionPath ? byPath.get(item.captionPath) : undefined;
      const parsed = captionFile ? parseCaptionFile(await captionFile.text()) : { caption: null, onHold: false };
      fresh.push({ ...item, file: byPath.get(item.videoPath)!, caption: parsed.caption, onHold: parsed.onHold || Boolean(item.holdMarkerPath) });
    }
    setPrepared({ fresh, known: skipped });
  }

  async function upload() {
    if (!prepared) return;
    const queue = prepared.fresh;
    const totalBytes = queue.reduce((n, p) => n + p.size, 0);
    let sentBefore = 0;
    let added = 0;
    const failures: string[] = [];
    setPrepared(null);
    for (let i = 0; i < queue.length; i++) {
      const p = queue[i];
      setProgress({ done: i, total: queue.length, sentBytes: sentBefore, totalBytes, current: p.title });
      const params = new URLSearchParams({ name: p.videoPath, size: String(p.size), title: p.title, hold: String(p.onHold) });
      if (p.series) params.set("series", p.series);
      if (p.episode !== null) params.set("episode", String(p.episode));
      const inHeader = p.caption && encodeURIComponent(p.caption).length <= MAX_HEADER_CAPTION ? p.caption : null;
      try {
        const res = await uploadOne(`${base}?${params}`, p.file, inHeader, (sent) =>
          setProgress({ done: i, total: queue.length, sentBytes: sentBefore + sent, totalBytes, current: p.title })
        );
        if (p.caption && !inHeader && !res.duplicate) {
          await readJson(await fetch(`${base}/${res.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "caption", caption: p.caption }) }));
        }
        if (!res.duplicate) added += 1;
      } catch (err) {
        failures.push(`${p.title}: ${errorMessage(err)}`);
      }
      sentBefore += p.size;
    }
    setProgress(null);
    if (added > 0) addToast({ type: "success", title: `${added} videos added`, description: "NEXUS will plan them into your daily reels." });
    if (failures.length > 0) addToast({ type: "error", title: `${failures.length} uploads failed`, description: failures.slice(0, 3).join("; ") });
    void load();
  }

  async function act(id: string, task: () => Promise<Response>, failTitle: string) {
    setBusyId(id);
    try {
      await readJson(await task());
    } catch (err) {
      addToast({ type: "error", title: failTitle, description: errorMessage(err) });
    } finally {
      setBusyId(null);
      void load();
    }
  }

  const post = (id: string, body: Record<string, unknown>) =>
    fetch(`${base}/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  const held = items.filter((i) => i.onHold).length;
  const totalSize = items.reduce((n, i) => n + i.sizeBytes, 0);

  return (
    // id: the Business Systems "Open Reels library" button links here.
    <div id="reels-library" style={{ display: "grid", gap: "16px", scrollMarginTop: "80px" }}>
      <AutoImportCard workspaceId={workspaceId} panelStyle={panel} />
      <section style={panel}>
        <h2 style={{ fontSize: "15px", color: "#e2e8f0", margin: "0 0 6px", display: "flex", gap: "8px", alignItems: "center" }}>
          <Film size={16} color="#00E5FF" /> Reels library
        </h2>
        <p style={{ color: "#94a3b8", fontSize: "13px", margin: "0 0 14px", maxWidth: "760px" }}>
          Upload all your reels here; NEXUS only ever posts videos from this library. It picks the account and time for each one: the
          main account posts new videos (series in order) and the second account reuses them later the same day. Set the plan on the
          Approvals page. Re-upload the same folder later and only new videos are added. Your original files are never changed. Videos
          over 50 MB can only be posted from this PC, not from the NEXUS cloud.
        </p>
        <input ref={folderInput} type="file" multiple hidden onChange={(e) => void prepare(e.target.files).finally(() => (e.target.value = ""))} />
        <input ref={filesInput} type="file" multiple accept="video/mp4,video/quicktime,.mp4,.mov" hidden onChange={(e) => void prepare(e.target.files).finally(() => (e.target.value = ""))} />
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <NexusButton variant="primary" size="sm" icon={<FolderUp size={13} />} disabled={Boolean(progress)} onClick={() => folderInput.current?.click()}>
            Upload a folder
          </NexusButton>
          <NexusButton variant="secondary" size="sm" icon={<UploadCloud size={13} />} disabled={Boolean(progress)} onClick={() => filesInput.current?.click()}>
            Upload videos
          </NexusButton>
        </div>

        {prepared && (
          <div style={{ marginTop: "14px", padding: "14px", borderRadius: "10px", border: "1px solid rgba(0, 229, 255, 0.25)", background: "rgba(0, 229, 255, 0.04)" }}>
            <div style={{ fontSize: "13px", color: "#e2e8f0", marginBottom: "8px" }}>
              {prepared.fresh.length} new videos ({mb(prepared.fresh.reduce((n, p) => n + p.size, 0))})
              {prepared.fresh.some((p) => p.onHold) && <> · {prepared.fresh.filter((p) => p.onHold).length} on hold</>}
              {prepared.known > 0 && <> · {prepared.known} already in the library</>}
              {prepared.fresh.some((p) => p.size > 300 * 1024 * 1024) && <span style={{ color: "#f87171" }}> · some are over Instagram&apos;s 300 MB limit and will be refused</span>}
            </div>
            <div style={{ maxHeight: "180px", overflowY: "auto", fontSize: "12px", color: "#94a3b8", display: "grid", gap: "2px", marginBottom: "10px" }}>
              {prepared.fresh.map((p) => (
                <div key={p.videoPath}>
                  {p.title} · {mb(p.size)}
                  {p.onHold && <span style={{ color: "#fbbf24" }}> · on hold</span>}
                  {!p.caption && <span style={{ color: "#64748b" }}> · no caption file (NEXUS will write one)</span>}
                </div>
              ))}
            </div>
            <div style={{ display: "flex", gap: "8px" }}>
              <NexusButton variant="success" size="sm" disabled={prepared.fresh.length === 0} onClick={() => void upload()}>
                Upload {prepared.fresh.length} videos
              </NexusButton>
              <NexusButton variant="ghost" size="sm" onClick={() => setPrepared(null)}>
                Cancel
              </NexusButton>
            </div>
          </div>
        )}

        {progress && (
          <div style={{ marginTop: "14px" }} role="status" aria-live="polite">
            <div style={{ fontSize: "12px", color: "#cbd5e1", marginBottom: "6px" }}>
              Uploading {progress.done + 1} of {progress.total}: {progress.current} · {mb(progress.sentBytes)} of {mb(progress.totalBytes)}
            </div>
            <div style={{ height: "6px", borderRadius: "999px", background: "rgba(255,255,255,0.08)", overflow: "hidden" }}>
              <div style={{ width: `${Math.min(100, (progress.sentBytes / Math.max(1, progress.totalBytes)) * 100)}%`, height: "100%", background: "#00E5FF", transition: "width 0.2s" }} />
            </div>
            <div style={{ fontSize: "11px", color: "#64748b", marginTop: "4px" }}>Keep this page open until it finishes.</div>
          </div>
        )}
      </section>

      <section style={panel}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", marginBottom: "10px", flexWrap: "wrap" }}>
          <h3 style={{ fontSize: "13px", color: "#e2e8f0", margin: 0 }}>
            {items.length} videos · {mb(totalSize)}
            {held > 0 && <span style={{ color: "#fbbf24" }}> · {held} on hold</span>}
          </h3>
        </div>
        {error && (
          <div style={{ color: "#f87171", fontSize: "13px", marginBottom: "10px", display: "flex", gap: "8px", alignItems: "center" }}>
            <AlertCircle size={14} /> {error}
          </div>
        )}
        {items.length === 0 && !error && <div style={{ color: "#64748b", fontSize: "13px" }}>No videos yet.</div>}
        <div style={{ display: "grid", gap: "6px" }}>
          {items.map((item) => (
            <div key={item.id} style={{ padding: "10px 12px", borderRadius: "10px", background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.05)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
                <div style={{ fontSize: "13px", color: "#e2e8f0", minWidth: 0 }}>
                  <strong>{item.title}</strong>
                  <span style={{ color: "#64748b" }}> · {item.series ? `${item.series} · ` : "single · "}{mb(item.sizeBytes)}</span>
                  {item.onHold && <span style={{ color: "#fbbf24" }}> · on hold</span>}
                  {item.sizeBytes > 50 * 1024 * 1024 && <span style={{ color: "#f87171" }}> · over 50 MB: posts from this PC only</span>}
                </div>
                <div style={{ display: "flex", gap: "6px" }}>
                  <NexusButton variant="ghost" size="sm" disabled={busyId === item.id} onClick={() => setEditing({ id: item.id, text: item.caption || "" })}>
                    Caption
                  </NexusButton>
                  <NexusButton
                    variant="ghost"
                    size="sm"
                    icon={item.onHold ? <PlayCircle size={13} /> : <PauseCircle size={13} />}
                    disabled={busyId === item.id}
                    onClick={() => void act(item.id, () => post(item.id, { action: "hold", onHold: !item.onHold }), "Could not change the hold")}
                  >
                    {item.onHold ? "Release" : "Hold"}
                  </NexusButton>
                  <NexusButton
                    variant="ghost"
                    size="sm"
                    icon={<Trash2 size={13} />}
                    aria-label={`Remove ${item.title}`}
                    disabled={busyId === item.id}
                    onClick={() => {
                      if (window.confirm(`Remove "${item.title}" from the NEXUS library? Your original file is not affected.`)) {
                        void act(item.id, () => fetch(`${base}/${item.id}`, { method: "DELETE" }), "Could not remove the video");
                      }
                    }}
                  />
                </div>
              </div>
              {item.uses.length > 0 && (
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "6px" }}>
                  {item.uses.map((u) => (
                    <span key={`${u.account}-${u.date}-${u.time}`} style={{ fontSize: "11px", padding: "2px 8px", borderRadius: "999px", border: `1px solid ${USE_COLOR[u.status] || "#475569"}`, color: USE_COLOR[u.status] || "#94a3b8" }}>
                      @{u.account} {u.date.slice(5)} {u.time}
                      {u.trial ? " trial" : ""} · {u.status.toLowerCase().replace("_", " ")}
                    </span>
                  ))}
                </div>
              )}
              {editing?.id === item.id && (
                <div style={{ display: "grid", gap: "8px", marginTop: "8px" }}>
                  <textarea
                    value={editing.text}
                    maxLength={2200}
                    rows={6}
                    onChange={(e) => setEditing({ id: item.id, text: e.target.value })}
                    style={{ background: "rgba(2, 6, 23, 0.6)", border: "1px solid rgba(255,255,255,0.12)", borderRadius: "8px", color: "#e2e8f0", fontSize: "13px", padding: "8px", resize: "vertical" }}
                  />
                  <div style={{ display: "flex", gap: "8px" }}>
                    <NexusButton
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        const text = editing.text;
                        setEditing(null);
                        void act(item.id, () => post(item.id, { action: "caption", caption: text }), "Could not save the caption");
                      }}
                    >
                      Save caption
                    </NexusButton>
                    <NexusButton variant="ghost" size="sm" onClick={() => setEditing(null)}>
                      Cancel
                    </NexusButton>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
