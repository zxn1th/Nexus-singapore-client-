"use client";

import { startPageRequest } from "@/components/nexus/start-page-request";

import { errorMessage } from "@/lib/error-message";
import { useCallback, useEffect, useState } from "react";
import { CalendarClock, Film, Plus, Trash2, AlertCircle, CheckCircle2 } from "lucide-react";
import { NexusButton, useNexusToast } from "@/components/nexus/ui";

interface Slot {
  id: string;
  account: string;
  time: string;
  trial: boolean;
  enabled: boolean;
}

interface Queue {
  account: string;
  trial: boolean;
  queued: number;
}

interface PlannedPost {
  id: string;
  account: string;
  date: string;
  time: string;
  trial: boolean;
  filePath: string | null;
  caption: string | null;
  status: string;
  permalink: string | null;
  errorMessage: string | null;
  cloudSyncedAt: string | null;
}

const POLL_MS = 30000;

const POST_STATUS: Record<string, { label: string; color: string }> = {
  PLANNED: { label: "Waiting for approval", color: "#fbbf24" },
  NO_VIDEO: { label: "No video in the queue", color: "#f87171" },
  APPROVED: { label: "Approved, posts at its time", color: "#38bdf8" },
  PUBLISHING: { label: "Posting now", color: "#38bdf8" },
  PUBLISHED: { label: "Posted", color: "#34d399" },
  FAILED: { label: "Failed", color: "#f87171" },
  SKIPPED: { label: "Skipped", color: "#94a3b8" },
  MISSED: { label: "Missed (NEXUS was closed)", color: "#64748b" },
};

const card = { background: "rgba(15, 23, 42, 0.6)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "14px", padding: "18px" };
const inputStyle = {
  background: "rgba(2, 6, 23, 0.6)",
  border: "1px solid rgba(255,255,255,0.12)",
  borderRadius: "8px",
  color: "#e2e8f0",
  fontSize: "13px",
  padding: "6px 8px",
};

function fileName(filePath: string | null): string {
  return filePath ? filePath.split(/[\\/]/).pop() || filePath : "";
}

type ReelSettings = { autoApprove: boolean; captionFooter: string; cloudPosting: boolean };
type SlotOverview = { slots?: Slot[]; accounts?: string[]; queues?: Queue[]; library?: { total: number; held: number } };
type ReelPlan = { posts?: PlannedPost[]; today: string; tomorrow: string };

async function call<T = object>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || "The request failed.");
  return data;
}

function PostRow({ post, onSkip, onCaption, busy }: { post: PlannedPost; onSkip: () => void; onCaption: (c: string) => void; busy: boolean }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(post.caption || "");
  const style =
    post.status === "APPROVED" && post.cloudSyncedAt
      ? { label: "Approved, the NEXUS cloud posts it", color: "#38bdf8" }
      : POST_STATUS[post.status] || { label: post.status, color: "#94a3b8" };
  const canSkip = ["PLANNED", "APPROVED", "NO_VIDEO"].includes(post.status);
  return (
    <div style={{ padding: "12px 14px", borderRadius: "10px", background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.05)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
        <div style={{ fontSize: "13px", color: "#e2e8f0" }}>
          <strong>{post.time}</strong> · @{post.account}
          {post.trial && <span style={{ color: "#c084fc" }}> · trial</span>} · <span style={{ color: style.color }}>{style.label}</span>
        </div>
        <div style={{ display: "flex", gap: "8px" }}>
          {["PLANNED", "APPROVED"].includes(post.status) && !editing && (
            <NexusButton variant="ghost" size="sm" disabled={busy} onClick={() => setEditing(true)}>
              Edit caption
            </NexusButton>
          )}
          {canSkip && (
            <NexusButton variant="ghost" size="sm" disabled={busy} onClick={onSkip}>
              Skip
            </NexusButton>
          )}
        </div>
      </div>
      {post.filePath && (
        <div style={{ fontSize: "12px", color: "#94a3b8", marginTop: "4px", display: "flex", gap: "6px", alignItems: "center", wordBreak: "break-all" }}>
          <Film size={12} /> {fileName(post.filePath)}
        </div>
      )}
      {editing ? (
        <div style={{ display: "grid", gap: "8px", marginTop: "8px" }}>
          <textarea value={draft} maxLength={2200} rows={4} onChange={(e) => setDraft(e.target.value)} style={{ ...inputStyle, width: "100%", resize: "vertical" }} />
          <div style={{ display: "flex", gap: "8px" }}>
            <NexusButton
              variant="primary"
              size="sm"
              disabled={busy}
              onClick={() => {
                onCaption(draft);
                setEditing(false);
              }}
            >
              Save caption
            </NexusButton>
            <NexusButton variant="ghost" size="sm" onClick={() => setEditing(false)}>
              Cancel
            </NexusButton>
          </div>
        </div>
      ) : (
        post.filePath && (
          <div style={{ fontSize: "13px", color: post.caption ? "#cbd5e1" : "#64748b", marginTop: "6px", whiteSpace: "pre-wrap" }}>
            {post.caption || "No caption yet. Edit it before approving, or it posts without one."}
          </div>
        )
      )}
      {post.permalink && (
        <a href={post.permalink} target="_blank" rel="noreferrer" style={{ fontSize: "12px", color: "#38bdf8" }}>
          View on Instagram
        </a>
      )}
      {post.errorMessage && <div style={{ fontSize: "12px", color: "#f87171", marginTop: "4px" }}>{post.errorMessage}</div>}
    </div>
  );
}

export default function ReelSchedulePanel({ workspaceId }: { workspaceId: string }) {
  const { addToast } = useNexusToast();
  const base = `/api/workspaces/${workspaceId}/reels`;
  const [slots, setSlots] = useState<Slot[]>([]);
  const [accounts, setAccounts] = useState<string[]>([]);
  const [queues, setQueues] = useState<Queue[]>([]);
  const [library, setLibrary] = useState<{ total: number; held: number }>({ total: 0, held: 0 });
  const [posts, setPosts] = useState<PlannedPost[]>([]);
  const [days, setDays] = useState<{ today: string; tomorrow: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newSlot, setNewSlot] = useState({ account: "", time: "10:00", trial: false });
  const [settings, setSettings] = useState<ReelSettings | null>(null);
  const [footerDraft, setFooterDraft] = useState<string | null>(null);
  const [plan, setPlan] = useState({ main: "", second: "" });

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const [slotData, planData, settingsData] = await Promise.all([call<SlotOverview>(`${base}/slots`, { signal }), call<ReelPlan>(`${base}/plan`, { signal }), call<ReelSettings>(`${base}/settings`, { signal })]);
      if (signal?.aborted) return;
      setSettings({ autoApprove: Boolean(settingsData.autoApprove), captionFooter: settingsData.captionFooter || "", cloudPosting: Boolean(settingsData.cloudPosting) });
      setSlots(slotData.slots || []);
      setAccounts(slotData.accounts || []);
      setQueues(slotData.queues || []);
      setLibrary(slotData.library || { total: 0, held: 0 });
      setPosts(planData.posts || []);
      setDays({ today: planData.today, tomorrow: planData.tomorrow });
      setError(null);
    } catch (err) {
      if (!signal?.aborted) setError(errorMessage(err, "Could not load the reel plan."));
    }
  }, [base]);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const cancel = startPageRequest(signal => {
      void load(signal);
      timer = setInterval(() => void load(signal), POLL_MS);
    });
    return () => {
      cancel();
      clearInterval(timer);
    };
  }, [load]);

  // The account pickers default to the connected accounts in order.
  const slotAccount = newSlot.account || accounts[0] || "";
  const planMain = plan.main || accounts[0] || "";
  const planSecond = plan.second || accounts.find((a) => a !== planMain) || "";

  async function run(task: () => Promise<void>, failTitle: string) {
    setBusy(true);
    try {
      await task();
    } catch (err) {
      addToast({ type: "error", title: failTitle, description: errorMessage(err) });
    } finally {
      setBusy(false);
      void load();
    }
  }

  const addSlot = (account: string, time: string, trial: boolean) =>
    call(`${base}/slots`, { method: "POST", body: JSON.stringify({ account, time, trial }) });

  const applyRecommendedPlan = () => {
    if (slots.length > 0 && !window.confirm("Replace all posting times with the recommended plan? Reels already approved still post.")) return;
    void run(async () => {
      await call(`${base}/slots/preset`, { method: "POST", body: JSON.stringify({ main: planMain, second: planSecond || undefined }) });
      addToast({
        type: "success",
        title: "Daily plan set",
        description: planSecond ? `@${planMain} posts 3 new videos; @${planSecond} reuses them (2 trial, 1 normal).` : `@${planMain} posts 3 new videos a day.`,
      });
    }, "Could not set up the plan");
  };

  const saveSettings = (patch: { autoApprove?: boolean; captionFooter?: string; cloudPosting?: boolean }) =>
    run(async () => {
      const res = await call<ReelSettings>(`${base}/settings`, { method: "POST", body: JSON.stringify(patch) });
      setSettings({ autoApprove: Boolean(res.autoApprove), captionFooter: res.captionFooter || "", cloudPosting: Boolean(res.cloudPosting) });
      if (patch.cloudPosting === true) addToast({ type: "success", title: "Cloud posting on", description: "Reels are approved 7 days ahead and posted by the NEXUS cloud, even with your PC off." });
      if (patch.cloudPosting === false) addToast({ type: "info", title: "Cloud posting off", description: "Your Instagram token was deleted from the cloud. NEXUS posts from this PC again." });
      if (patch.autoApprove === true) addToast({ type: "success", title: "Posting automatically", description: "Each reel is approved an hour before its time. Keep NEXUS running." });
      if (patch.autoApprove === false) addToast({ type: "info", title: "Automatic posting off", description: "Approve each day yourself." });
    }, "Could not save the setting");

  const approve = (date: string) =>
    run(async () => {
      const res = await call<{ approved: number; problems?: string[] }>(`${base}/plan/approve`, { method: "POST", body: JSON.stringify({ date }) });
      if (res.approved > 0) addToast({ type: "success", title: `${res.approved} reels approved`, description: "Each one posts at its time while NEXUS is running." });
      if (res.problems?.length) addToast({ type: "error", title: "Some reels were not approved", description: res.problems.join("; ") });
      if (!res.approved && !res.problems?.length) addToast({ type: "info", title: "Nothing to approve", description: "No planned reels are waiting for that day." });
    }, "Could not approve the day");

  const postAction = (postId: string, body: Record<string, unknown>) =>
    run(async () => {
      await call(`${base}/plan/${postId}`, { method: "POST", body: JSON.stringify(body) });
    }, "Could not update the reel");

  const queueLabel = (account: string, trial: boolean) => queues.find((q) => q.account === account && q.trial === trial)?.queued ?? 0;

  if (accounts.length === 0 && slots.length === 0) {
    return (
      <section style={{ ...card, marginBottom: "28px" }}>
        <h2 style={{ fontSize: "15px", color: "#e2e8f0", margin: "0 0 6px", display: "flex", gap: "8px", alignItems: "center" }}>
          <CalendarClock size={16} color="#c084fc" /> Daily reels
        </h2>
        <p style={{ color: "#94a3b8", fontSize: "13px", margin: 0 }}>Connect Instagram in Connections to plan daily reels.</p>
        {error && <div style={{ color: "#f87171", fontSize: "12px", marginTop: "8px" }}>{error}</div>}
      </section>
    );
  }

  return (
    <section style={{ ...card, marginBottom: "28px" }}>
      <h2 style={{ fontSize: "15px", color: "#e2e8f0", margin: "0 0 6px", display: "flex", gap: "8px", alignItems: "center" }}>
        <CalendarClock size={16} color="#c084fc" /> Daily reels
      </h2>
      <p style={{ color: "#94a3b8", fontSize: "13px", margin: "0 0 16px" }}>
        NEXUS fills every slot from your Second Brain reels library: the main account posts new videos (series in order) and the second account reuses them later the same day. Times are Singapore time, and reels post only while NEXUS is running.
      </p>
      {error && (
        <div style={{ color: "#f87171", fontSize: "13px", marginBottom: "12px", display: "flex", gap: "8px", alignItems: "center" }}>
          <AlertCircle size={14} /> {error}
        </div>
      )}

      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "16px" }}>
        <span style={{ fontSize: "12px", color: "#cbd5e1", padding: "4px 10px", borderRadius: "999px", background: "rgba(0, 229, 255, 0.08)" }}>
          Library: {library.total} videos{library.held > 0 ? ` · ${library.held} on hold` : ""}
        </span>
        {accounts.filter((account) => queueLabel(account, false) + queueLabel(account, true) > 0).map((account) => (
          <span key={account} style={{ fontSize: "12px", color: "#cbd5e1", padding: "4px 10px", borderRadius: "999px", background: "rgba(255,255,255,0.04)" }}>
            @{account} folder: {queueLabel(account, false)} queued · {queueLabel(account, true)} trial
          </span>
        ))}
      </div>

      {settings && (
        <div style={{ display: "grid", gap: "10px", padding: "12px 14px", borderRadius: "10px", border: "1px solid rgba(255,255,255,0.06)", marginBottom: "16px" }}>
          <label style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px", color: "#e2e8f0", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={settings.cloudPosting}
              disabled={busy}
              onChange={(e) => {
                // Read the choice before the confirm box: React resets the controlled box while it is open.
                const switchOn = e.target.checked;
                if (switchOn && !window.confirm("Cloud posting sends your Instagram token to the NEXUS cloud (stored encrypted) so reels post while this PC is off. Videos over 50 MB stay on this PC. Switch it on?")) return;
                void saveSettings({ cloudPosting: switchOn });
              }}
            />
            <span>
              <strong>Post from the NEXUS cloud</strong>
              <span style={{ color: "#94a3b8" }}> · your PC can be off; open NEXUS at least once a week so it can send the next reels</span>
            </span>
          </label>
          <label style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px", color: "#e2e8f0", cursor: "pointer" }}>
            <input type="checkbox" checked={settings.autoApprove || settings.cloudPosting} disabled={busy || settings.cloudPosting} onChange={(e) => void saveSettings({ autoApprove: e.target.checked })} />
            <span>
              <strong>Post automatically</strong>
              <span style={{ color: "#94a3b8" }}> · each reel is approved an hour before its time, so you can still edit or skip it until then</span>
            </span>
          </label>
          <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontSize: "13px", color: "#cbd5e1" }}>Line added to every caption</span>
            <input
              value={footerDraft ?? settings.captionFooter}
              maxLength={300}
              onChange={(e) => setFooterDraft(e.target.value)}
              placeholder="e.g. Try NEXUS free for 3 days: link in bio"
              style={{ ...inputStyle, flex: 1, minWidth: "260px" }}
              aria-label="Line added to every caption"
            />
            {footerDraft !== null && footerDraft !== settings.captionFooter && (
              <NexusButton
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => {
                  const value = footerDraft;
                  setFooterDraft(null);
                  void saveSettings({ captionFooter: value });
                }}
              >
                Save
              </NexusButton>
            )}
          </div>
        </div>
      )}

      <h3 style={{ fontSize: "13px", color: "#e2e8f0", margin: "0 0 8px" }}>Posting times</h3>
      <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", marginBottom: "12px", fontSize: "13px", color: "#cbd5e1" }}>
        <span>Recommended plan: main</span>
        <select value={planMain} onChange={(e) => setPlan({ ...plan, main: e.target.value })} style={inputStyle} aria-label="Main account">
          {accounts.map((a) => (
            <option key={a} value={a}>
              @{a}
            </option>
          ))}
        </select>
        {accounts.length > 1 && (
          <>
            <span>second</span>
            <select value={planSecond} onChange={(e) => setPlan({ ...plan, second: e.target.value })} style={inputStyle} aria-label="Second account">
              {accounts
                .filter((a) => a !== planMain)
                .map((a) => (
                  <option key={a} value={a}>
                    @{a}
                  </option>
                ))}
            </select>
          </>
        )}
        <NexusButton variant={slots.length === 0 ? "primary" : "secondary"} size="sm" disabled={busy || !planMain} onClick={applyRecommendedPlan}>
          Use this plan
        </NexusButton>
        <span style={{ color: "#64748b", fontSize: "12px" }}>main 08:00, 12:30, 19:30 · second 10:00 trial, 15:00 trial, 21:00 normal</span>
      </div>
      {slots.length === 0 ? (
        <div style={{ color: "#64748b", fontSize: "13px", marginBottom: "12px" }}>No posting times yet.</div>
      ) : (
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "12px" }}>
          {slots.map((slot) => (
            <span key={slot.id} style={{ display: "inline-flex", gap: "6px", alignItems: "center", fontSize: "12px", color: "#e2e8f0", padding: "4px 6px 4px 10px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.08)" }}>
              {slot.time} @{slot.account}
              {slot.trial && <span style={{ color: "#c084fc" }}>trial</span>}
              <button
                type="button"
                aria-label={`Remove ${slot.time} @${slot.account}`}
                disabled={busy}
                onClick={() => void run(async () => void (await call(`${base}/slots?id=${encodeURIComponent(slot.id)}`, { method: "DELETE" })), "Could not remove the slot")}
                style={{ background: "none", border: "none", color: "#64748b", cursor: "pointer", padding: "2px", display: "inline-flex" }}
              >
                <Trash2 size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
      <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", marginBottom: "20px" }}>
        <select value={slotAccount} onChange={(e) => setNewSlot({ ...newSlot, account: e.target.value })} style={inputStyle} aria-label="Account">
          {accounts.map((a) => (
            <option key={a} value={a}>
              @{a}
            </option>
          ))}
        </select>
        <input type="time" value={newSlot.time} onChange={(e) => setNewSlot({ ...newSlot, time: e.target.value })} style={inputStyle} aria-label="Time" />
        <label style={{ fontSize: "13px", color: "#cbd5e1", display: "flex", gap: "6px", alignItems: "center" }}>
          <input type="checkbox" checked={newSlot.trial} onChange={(e) => setNewSlot({ ...newSlot, trial: e.target.checked })} /> Trial reel
        </label>
        <NexusButton
          variant="secondary"
          size="sm"
          icon={<Plus size={13} />}
          disabled={busy || !slotAccount || !newSlot.time}
          onClick={() => void run(async () => void (await addSlot(slotAccount, newSlot.time, newSlot.trial)), "Could not add the slot")}
        >
          Add time
        </NexusButton>
      </div>

      {days &&
        [
          { date: days.today, title: "Today" },
          { date: days.tomorrow, title: "Tomorrow" },
        ].map(({ date, title }) => {
          const dayPosts = posts.filter((p) => p.date === date);
          const waiting = dayPosts.filter((p) => p.status === "PLANNED").length;
          return (
            <div key={date} style={{ marginBottom: "18px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", marginBottom: "8px" }}>
                <h3 style={{ fontSize: "13px", color: "#e2e8f0", margin: 0 }}>
                  {title} · {date}
                </h3>
                {waiting > 0 ? (
                  <NexusButton variant="success" size="sm" loading={busy} disabled={busy} onClick={() => void approve(date)}>
                    Approve day ({waiting})
                  </NexusButton>
                ) : (
                  dayPosts.length > 0 && (
                    <span style={{ fontSize: "12px", color: "#34d399", display: "flex", gap: "6px", alignItems: "center" }}>
                      <CheckCircle2 size={13} /> Nothing waiting
                    </span>
                  )
                )}
              </div>
              {dayPosts.length === 0 ? (
                <div style={{ color: "#64748b", fontSize: "13px" }}>No reels planned.</div>
              ) : (
                <div style={{ display: "grid", gap: "8px" }}>
                  {dayPosts.map((post) => (
                    <PostRow
                      key={post.id}
                      post={post}
                      busy={busy}
                      onSkip={() => void postAction(post.id, { action: "skip" })}
                      onCaption={(caption) => void postAction(post.id, { action: "caption", caption })}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
    </section>
  );
}
