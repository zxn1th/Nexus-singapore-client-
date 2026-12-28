"use client";

import { startPageRequest } from "@/components/nexus/start-page-request";

import { errorMessage } from "@/lib/error-message";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, MessageSquareText, Square, Trash2, Upload } from "lucide-react";
import { NexusButton, useNexusToast } from "@/components/nexus/ui";
import { card, hint, input } from "@/components/nexus/safety/styles";
import { ITEM_TYPES, ITEM_TYPE_LABELS } from "@/lib/nexus/chat-reader/items";
import type { ChatReaderSettingsView } from "@/lib/nexus/chat-reader/store";
import type { ChatItemView, WeeklyView } from "@/lib/nexus/chat-reader/summary";
import type { ImportPreview } from "@/lib/nexus/chat-reader/imports";

/**
 * "Weekly chat summary" on the Site Safety page: choose a WhatsApp export, confirm the group,
 * look at the preview, press Go, then see the week's safety items, open issues and reminders.
 * Owner only. Chat text appears only on this PC; nothing here is logged.
 */

const NOTICE =
  "These chats contain other people's messages and your employer's information. NEXUS reads the export file on this PC. To find safety items it sends the week's messages, with names changed to Person A, Person B and phone numbers removed, and the photos, to the AI provider you connected. Names typed inside messages are replaced as far as NEXUS can, but not always. After reading, the export file and its photos are deleted. Only the safety items (text and a short description of each photo) stay on this PC, and they are deleted after the number of days you choose (90 unless you change it). You are responsible for having the right to use these chats this way: your employer's permission and respect for the people in the groups. Do not import chats you are not allowed to copy.";

const STATUS_TEXT: Record<string, string> = {
  UPLOADING: "Uploading",
  READY: "Waiting for Go",
  PROCESSING: "Reading",
  DONE: "Done",
  STOPPED: "Stopped",
  FAILED: "Failed",
  DISCARDED: "Cancelled",
};

type ImportRow = WeeklyView["imports"][number];

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || "NEXUS could not do that. Please try again.");
  return data;
}

function sgTime(iso: string | null): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-SG", { timeZone: "Asia/Singapore", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso));
}

const h2 = { fontSize: "15px", fontWeight: 600, color: "#f8fafc", margin: "0 0 10px", display: "flex", alignItems: "center", gap: "8px" } as const;
const small = { fontSize: "12px", color: "#94a3b8" } as const;
const row = { display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" } as const;

function ItemLine({ item, onClose, onDone }: { item: ChatItemView; onClose?: (closed: boolean) => void; onDone?: () => void }) {
  return (
    <li style={{ borderTop: "1px solid rgba(255,255,255,0.06)", padding: "8px 0", fontSize: "13px", color: "#e2e8f0" }}>
      <div>
        {item.what}
        {item.status === "closed" && <span style={{ color: "#34d399" }}> (closed)</span>}
        {item.status === "unclear" && <span style={{ color: "#fbbf24" }}> (status unclear)</span>}
      </div>
      <div style={small}>
        {ITEM_TYPE_LABELS[item.type].replace(/s$/, "")} · {item.groupName}
        {item.place ? ` · ${item.place}` : ""} · {sgTime(item.evidenceAt)}
        {item.raisedBy ? ` · raised by ${item.raisedBy}` : ""}
        {item.lastSeenWeek !== item.weekStart ? " · came up again later" : ""}
      </div>
      {item.photoNote && <div style={{ ...small, marginTop: "2px" }}>Photo: {item.photoNote}</div>}
      {onDone && item.reminder && <div style={{ ...small, color: "#e2e8f0", marginTop: "2px" }}>To do: {item.reminder}</div>}
      <div style={{ ...row, marginTop: "4px" }}>
        {onClose && (
          <NexusButton variant="ghost" size="sm" onClick={() => onClose(item.status !== "closed")}>
            {item.status === "closed" ? "Open again" : "Mark closed"}
          </NexusButton>
        )}
        {onDone && (
          <NexusButton variant="ghost" size="sm" onClick={onDone}>
            Done
          </NexusButton>
        )}
      </div>
    </li>
  );
}

export default function ChatSummaryCard({ workspaceId }: { workspaceId: string }) {
  const base = `/api/workspaces/${workspaceId}/safety/chats`;
  const { addToast } = useNexusToast();
  const [settings, setSettings] = useState<ChatReaderSettingsView | null>(null);
  const [view, setView] = useState<WeeklyView | null>(null);
  const [week, setWeek] = useState<string>("");
  const [understood, setUnderstood] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [group, setGroup] = useState("");
  const [confirmGroup, setConfirmGroup] = useState(false);
  const [upload, setUpload] = useState<number | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [running, setRunning] = useState<ImportRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [retention, setRetention] = useState("90");
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(
    async (w?: string, signal?: AbortSignal) => {
      try {
        const data = await api<{ settings: ChatReaderSettingsView; view: WeeklyView | null }>(`${base}${w ? `?week=${encodeURIComponent(w)}` : ""}`, { signal });
        if (signal?.aborted) return;
        setSettings(data.settings);
        setView(data.view);
        setRetention(String(data.settings.retentionDays));
        if (data.view) setWeek(data.view.weekStart);
        const active = data.view?.imports.find((i) => i.status === "PROCESSING");
        if (active) setRunning(active);
      } catch (err) {
        if (!signal?.aborted) addToast({ type: "error", title: "Weekly chat summary", description: errorMessage(err) });
      }
    },
    [base, addToast]
  );

  useEffect(() => {
    return startPageRequest(signal => void load(undefined, signal));
  }, [load]);

  // While a file is being read, check its progress every two seconds.
  useEffect(() => {
    if (!running || running.status !== "PROCESSING") return;
    const timer = setInterval(async () => {
      try {
        const data = await api<{ import: ImportRow }>(`${base}/imports/${running.id}`);
        setRunning(data.import);
        if (data.import.status !== "PROCESSING") {
          clearInterval(timer);
          void load();
        }
      } catch {
        clearInterval(timer);
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [running, base, load]);

  const act = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await fn();
      if (done) addToast({ type: "success", title: done });
      return true;
    } catch (err) {
      addToast({ type: "error", title: "Not done", description: errorMessage(err) });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const groups = settings?.groups ?? [];
  const isNewGroup = group.trim() !== "" && !groups.some((g) => g.toLowerCase() === group.trim().toLowerCase());

  const startImport = () =>
    act(async () => {
      if (!file) throw new Error("Choose the export file first.");
      const created = await api<{ importId: string; pieceBytes: number }>(`${base}/imports`, {
        method: "POST",
        body: JSON.stringify({ fileName: file.name, size: file.size, groupName: group, confirmNewGroup: confirmGroup }),
      });
      setUpload(0);
      try {
        for (let offset = 0; offset < file.size; offset += created.pieceBytes) {
          const piece = file.slice(offset, Math.min(file.size, offset + created.pieceBytes));
          const res = await fetch(`${base}/imports/${created.importId}/piece?offset=${offset}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: piece });
          if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error || "The file did not upload.");
          setUpload(Math.round(((offset + piece.size) / file.size) * 100));
        }
      } catch (err) {
        // Delete the part already on this PC now, instead of leaving it for the daily clean-up.
        await api(`${base}/imports/${created.importId}`, { method: "POST", body: JSON.stringify({ action: "discard" }) }).catch(() => undefined);
        throw err;
      }
      const data = await api<{ preview: ImportPreview }>(`${base}/imports/${created.importId}`, { method: "POST", body: JSON.stringify({ action: "preview" }) });
      setPreview(data.preview);
      setUpload(null);
      void load();
    }).finally(() => setUpload(null));

  const changePreviewWeek = (w: string) =>
    preview && act(async () => setPreview((await api<{ preview: ImportPreview }>(`${base}/imports/${preview.importId}`, { method: "POST", body: JSON.stringify({ action: "preview", week: w }) })).preview));

  const go = () =>
    preview &&
    act(async () => {
      await api(`${base}/imports/${preview.importId}`, { method: "POST", body: JSON.stringify({ action: "go" }) });
      const data = await api<{ import: ImportRow }>(`${base}/imports/${preview.importId}`);
      setRunning(data.import);
      setPreview(null);
      setFile(null);
      setConfirmGroup(false);
      if (fileRef.current) fileRef.current.value = "";
    });

  const cancel = () =>
    preview &&
    act(async () => {
      await api(`${base}/imports/${preview.importId}`, { method: "POST", body: JSON.stringify({ action: "discard" }) });
      setPreview(null);
      void load();
    }, "Cancelled. The file was deleted.");

  const stop = () => running && act(() => api(`${base}/imports/${running.id}`, { method: "POST", body: JSON.stringify({ action: "stop" }) }), "Stopping after the part it is on");

  const setItem = (id: string, body: Record<string, boolean>) => act(async () => {
    await api(`${base}/items/${id}`, { method: "POST", body: JSON.stringify(body) });
    await load(week);
  });

  const saveSettings = (body: Record<string, unknown>, done: string) => act(async () => setSettings((await api<{ settings: ChatReaderSettingsView }>(base, { method: "POST", body: JSON.stringify(body) })).settings), done);

  const deleteAll = () => {
    if (!window.confirm("Delete every safety item, issue and reminder found in your work chats, and any export file still on this PC? This cannot be undone.")) return;
    void act(async () => {
      await api(base, { method: "DELETE", body: JSON.stringify({ confirm: "DELETE" }) });
      setRunning(null);
      setPreview(null);
      await load();
    }, "All chat items deleted");
  };

  if (!settings) return <section style={card} aria-label="Weekly chat summary"><p style={hint}>Loading the weekly chat summary…</p></section>;

  if (!settings.noticeAccepted) {
    return (
      <section style={card} aria-label="Weekly chat summary">
        <h2 style={h2}><MessageSquareText size={16} color="#4ecdc4" /> Weekly chat summary</h2>
        <p style={{ ...hint, color: "#e2e8f0", marginBottom: "8px" }}>Once a week, add your WhatsApp work groups (Export chat, with media). NEXUS lists the safety items, keeps open issues until you close them, and reminds you.</p>
        <div style={{ ...card, borderColor: "rgba(251,191,36,0.35)", padding: "12px", marginBottom: "10px" }}>
          <p style={{ ...hint, color: "#e2e8f0" }}><strong>Before you import work chats.</strong> {NOTICE}</p>
        </div>
        <label style={{ ...row, fontSize: "13px", color: "#e2e8f0", cursor: "pointer" }}>
          <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} /> I understand, and I am allowed to use these chats
        </label>
        <div style={{ marginTop: "10px" }}>
          <NexusButton size="sm" disabled={!understood || busy} onClick={() => void saveSettings({ acceptNotice: true }, "Weekly chat summary is ready")}>Continue</NexusButton>
        </div>
      </section>
    );
  }

  const progress = running && running.status === "PROCESSING" ? running : null;
  const lastRun = view?.imports[0];

  return (
    <section style={card} aria-label="Weekly chat summary">
      <h2 style={h2}><MessageSquareText size={16} color="#4ecdc4" /> Weekly chat summary</h2>

      {!preview && !progress && (
        <div style={{ display: "grid", gap: "8px", marginBottom: "14px" }}>
          <p style={hint}>Week = Monday to Sunday, Singapore time. In WhatsApp, open the group, Export chat, choose &quot;Include media&quot;, and save the file. Then choose it here, one group at a time.</p>
          <input ref={fileRef} type="file" accept=".zip,.txt" aria-label="WhatsApp export file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} style={{ fontSize: "13px", color: "#e2e8f0" }} />
          <label style={small} htmlFor="chat-group">Which group is this file from?</label>
          <input id="chat-group" style={input} list="chat-groups" maxLength={80} value={group} placeholder="Group name as it shows in WhatsApp" onChange={(e) => { setGroup(e.target.value); setConfirmGroup(false); }} />
          <datalist id="chat-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
          {isNewGroup && (
            <label style={{ ...row, fontSize: "12px", color: "#e2e8f0", cursor: "pointer" }}>
              <input type="checkbox" checked={confirmGroup} onChange={(e) => setConfirmGroup(e.target.checked)} /> Yes, this file is from the group &quot;{group.trim()}&quot;
            </label>
          )}
          <div style={row}>
            <NexusButton size="sm" icon={<Upload size={13} />} disabled={busy || !file || !group.trim() || (isNewGroup && !confirmGroup)} onClick={() => void startImport()}>
              Read this file
            </NexusButton>
            {upload !== null && <span style={small}>Copying the file into NEXUS: {upload}%</span>}
          </div>
        </div>
      )}

      {preview && (
        <div style={{ ...card, padding: "12px", marginBottom: "14px" }} aria-label="Preview">
          <p style={{ ...hint, color: "#e2e8f0", marginBottom: "6px" }}>
            <strong>{preview.groupName}</strong>: {preview.messagesRead} messages read, {preview.linesNotUnderstood} line{preview.linesNotUnderstood === 1 ? "" : "s"} not understood. The file runs from {sgTime(preview.firstMessageAt)} to {sgTime(preview.lastMessageAt)}. {preview.photosInFile} photos in the file.
          </p>
          {preview.linesNotUnderstood > 0 && <p style={{ ...hint, color: "#fbbf24" }}>Some lines were not understood and will be left out. If this number is large, tell NEXUS support which phone the export came from.</p>}
          {preview.dateOrderAssumed && <p style={{ ...hint, color: "#fbbf24" }}>Every date in this file could be read as day/month or month/day. NEXUS read them as day/month. Check the dates above look right before you press Go.</p>}
          <p style={{ ...small, margin: "4px 0" }}>Read as: {preview.layout}</p>
          <label style={{ ...small, display: "block", marginTop: "6px" }} htmlFor="chat-preview-week">Week to read</label>
          <select id="chat-preview-week" style={{ ...input, width: "auto" }} value={preview.weekStart} disabled={busy} onChange={(e) => void changePreviewWeek(e.target.value)}>
            {!preview.weeks.some((w) => w.weekStart === preview.weekStart) && <option value={preview.weekStart}>{preview.weekLabel} (0 messages)</option>}
            {preview.weeks.map((w) => <option key={w.weekStart} value={w.weekStart}>{w.label} ({w.messages} messages)</option>)}
          </select>
          <p style={{ ...hint, color: "#e2e8f0", marginTop: "8px" }}>
            What will be sent to your AI: {preview.messagesInWeek} messages from {preview.weekLabel} in {preview.textChunks} part{preview.textChunks === 1 ? "" : "s"} ({preview.textChars.toLocaleString()} characters), {preview.likelySafety} of them look safety-related. Photos: {preview.photosToSend} of {preview.photosInWeek} from that week ({preview.photosMode === "all" ? "all photos" : preview.photosMode === "near" ? "only photos near safety messages" : "photos switched off"}). Videos and voice notes are not sent.
          </p>
          {preview.sample.length > 0 && (
            <pre style={{ ...small, whiteSpace: "pre-wrap", background: "rgba(2,6,23,0.6)", padding: "8px", borderRadius: "8px", margin: "8px 0" }}>{preview.sample.join("\n")}</pre>
          )}
          <p style={hint}>Above: the first lines exactly as they will be sent. Names are changed to Person A, B..., numbers to [phone].</p>
          <div style={{ ...row, marginTop: "8px" }}>
            <NexusButton size="sm" disabled={busy || preview.messagesInWeek === 0} onClick={() => void go()}>Go: read this week</NexusButton>
            <NexusButton variant="ghost" size="sm" disabled={busy} onClick={() => void cancel()}>Cancel and delete the file</NexusButton>
          </div>
        </div>
      )}

      {progress && (
        <div style={{ ...card, padding: "12px", marginBottom: "14px" }} aria-live="polite">
          <p style={{ ...hint, color: "#e2e8f0" }}>
            Reading {progress.groupName}: text part {progress.chunksDone} of {progress.chunksTotal}, photo {progress.photosDone} of {progress.photosToRead}. {progress.itemsFound} safety item{progress.itemsFound === 1 ? "" : "s"} so far.
          </p>
          <div style={{ height: "6px", background: "rgba(255,255,255,0.08)", borderRadius: "4px", margin: "8px 0" }}>
            <div style={{ height: "6px", borderRadius: "4px", background: "#4ecdc4", width: `${Math.round(((progress.chunksDone + progress.photosDone) / Math.max(1, progress.chunksTotal + progress.photosToRead)) * 100)}%` }} />
          </div>
          <NexusButton variant="secondary" size="sm" icon={<Square size={12} />} disabled={busy} onClick={() => void stop()}>Stop</NexusButton>
        </div>
      )}

      {!progress && lastRun && ["FAILED", "STOPPED", "DONE"].includes(lastRun.status) && (lastRun.error || lastRun.status !== "DONE") && (
        <p style={{ ...hint, color: lastRun.status === "FAILED" ? "#f87171" : "#fbbf24", marginBottom: "10px", display: "flex", gap: "6px" }}>
          <AlertCircle size={13} style={{ flexShrink: 0, marginTop: "2px" }} /> {lastRun.groupName}: {STATUS_TEXT[lastRun.status]}. {lastRun.error ?? ""}
        </p>
      )}

      {view && (
        <>
          <div style={{ ...row, marginBottom: "8px" }}>
            <label style={small} htmlFor="chat-week">Week</label>
            <select id="chat-week" style={{ ...input, width: "auto" }} value={week} onChange={(e) => void load(e.target.value)}>
              {view.weeks.map((w) => <option key={w.weekStart} value={w.weekStart}>{w.label}</option>)}
            </select>
          </div>
          <p style={{ ...hint, color: "#e2e8f0", marginBottom: "10px" }}>{view.summary}</p>

          {ITEM_TYPES.map((t) => {
            const list = view.items.filter((i) => i.type === t);
            if (list.length === 0) return null;
            return (
              <div key={t} style={{ marginBottom: "8px" }}>
                <h3 style={{ fontSize: "13px", color: "#f8fafc", margin: "6px 0 2px" }}>{ITEM_TYPE_LABELS[t]} ({list.length})</h3>
                <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>{list.map((i) => <ItemLine key={i.id} item={i} />)}</ul>
              </div>
            );
          })}

          <h3 style={{ fontSize: "14px", color: "#f8fafc", margin: "14px 0 2px" }}>Open issues, all weeks ({view.openIssues.length})</h3>
          {view.openIssues.length === 0 ? <p style={hint}>No open issues.</p> : (
            <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>{view.openIssues.map((i) => <ItemLine key={i.id} item={i} onClose={(closed) => void setItem(i.id, { closed })} />)}</ul>
          )}

          <h3 style={{ fontSize: "14px", color: "#f8fafc", margin: "14px 0 2px" }}>Reminders for you ({view.reminders.length})</h3>
          {view.reminders.length === 0 ? <p style={hint}>No reminders.</p> : (
            <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>{view.reminders.map((i) => <ItemLine key={i.id} item={i} onDone={() => void setItem(i.id, { reminderDone: true })} />)}</ul>
          )}
        </>
      )}

      <details style={{ marginTop: "14px" }}>
        <summary style={{ ...small, cursor: "pointer" }}>Settings and recent files</summary>
        <div style={{ display: "grid", gap: "10px", marginTop: "10px" }}>
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
            <legend style={small}>Photos to send to your AI</legend>
            {(["all", "near", "none"] as const).map((m) => (
              <label key={m} style={{ ...row, fontSize: "13px", color: "#e2e8f0", cursor: "pointer" }}>
                <input type="radio" name="chat-photos" checked={settings.photosMode === m} disabled={busy} onChange={() => void saveSettings({ photosMode: m }, "Saved")} />
                {m === "all" ? "All photos" : m === "near" ? "Only photos near safety messages" : "No photos"}
              </label>
            ))}
          </fieldset>
          <div style={row}>
            <label style={small} htmlFor="chat-retention">Keep safety items for (days)</label>
            <input id="chat-retention" style={{ ...input, width: "80px" }} type="number" min={7} max={365} value={retention} onChange={(e) => setRetention(e.target.value)} />
            <NexusButton variant="ghost" size="sm" disabled={busy || retention === String(settings.retentionDays)} onClick={() => void saveSettings({ retentionDays: Number(retention) }, "Saved")}>Save</NexusButton>
          </div>
          <div>
            <NexusButton variant="secondary" size="sm" icon={<Trash2 size={13} />} disabled={busy} onClick={deleteAll}>Delete all chat items now</NexusButton>
          </div>
          {view && view.imports.length > 0 && (
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "4px" }}>
              {view.imports.map((i) => (
                <li key={i.id} style={small}>
                  {i.status === "DONE" ? <CheckCircle2 size={11} color="#34d399" /> : null} {i.groupName}, week of {i.weekStart}: {STATUS_TEXT[i.status] ?? i.status}. {i.messagesRead} messages read, {i.linesNotUnderstood} not understood, {i.itemsFound} items found{i.itemsDropped ? `, ${i.itemsDropped} dropped without evidence` : ""}.
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>
    </section>
  );
}
