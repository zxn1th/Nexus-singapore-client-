"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CalendarCheck, ChevronRight, Landmark, Plus, RefreshCw } from "lucide-react";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import WorkspaceSubpageHeader from "@/components/nexus/WorkspaceSubpageHeader";
import { NexusButton, useNexusToast } from "@/components/nexus/ui";
import NewDecision, { type StartRequest } from "@/components/nexus/boardroom/NewDecision";
import SessionView, { ReviewForm } from "@/components/nexus/boardroom/SessionView";
import { badge, card, h2, muted, row } from "@/components/nexus/boardroom/styles";
import { ADVICE_ONLY, COLLECT_EVIDENCE, OUTCOME_LABELS, shortDate, type BoardroomNumber, type Outcome } from "@/lib/nexus/boardroom/rules";
import type { BoardroomSessionView } from "@/lib/nexus/boardroom/store";

interface ListReply {
  sessions: BoardroomSessionView[];
  numbers: BoardroomNumber[];
  aiConnected: boolean;
}

async function read<T>(res: Response): Promise<T> {
  const reply = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(res.status === 403 ? "Only the workspace owner or an admin can use the Boardroom." : reply.error || "NEXUS couldn't do that. Try again.");
  return reply;
}

function statusBadge(s: BoardroomSessionView) {
  if (s.status === "FAILED") return <span style={badge("#f87171")}>Did not finish</span>;
  if (s.status === "RUNNING") return <span style={badge("#94a3b8")}>Meeting</span>;
  if (s.outcome) return <span style={badge("#4ecdc4")}>{OUTCOME_LABELS[s.outcome]}</span>;
  if (s.reviewDue) return <span style={badge("#fbbf24")}>Review due</span>;
  const rec = s.verdict?.recommendation;
  return <span style={badge("#94a3b8")}>{rec === COLLECT_EVIDENCE ? "Collect evidence first" : rec ? `Option ${rec}` : "Done"}</span>;
}

function PastSessions({ sessions, onOpen }: { sessions: BoardroomSessionView[]; onOpen: (id: string) => void }) {
  return (
    <section style={card} aria-label="Past sessions">
      <h2 style={h2}>Past sessions</h2>
      {sessions.length === 0 ? (
        <p style={muted}>No sessions yet. Press &quot;New decision&quot; to bring one decision to the council.</p>
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {sessions.map((s) => (
            <li key={s.id} style={row}>
              <button
                type="button"
                onClick={() => onOpen(s.id)}
                style={{ display: "flex", flexWrap: "wrap", gap: "6px 10px", alignItems: "center", width: "100%", minWidth: 0, background: "none", border: 0, padding: 0, cursor: "pointer", textAlign: "left", color: "#e2e8f0" }}
              >
                <span style={{ fontSize: "12px", color: "#94a3b8", whiteSpace: "nowrap" }}>{shortDate(s.createdOn)}</span>
                {/* Long decisions wrap: a one-line title pushed the page sideways on a phone. */}
                <span style={{ fontSize: "13px", flex: "1 1 180px", minWidth: 0, overflowWrap: "anywhere" }}>{s.decision}</span>
                {statusBadge(s)}
                <ChevronRight size={14} color="#64748b" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function BoardroomClient({ workspace }: { workspace: WorkspaceViewModel }) {
  const { addToast } = useNexusToast();
  const base = `/api/workspaces/${workspace.id}/boardroom`;
  const [data, setData] = useState<ListReply | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [view, setView] = useState<"list" | "new" | string>("list");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    fetch(base, { cache: "no-store" })
      .then((res) => read<ListReply>(res))
      .then((reply) => {
        setData(reply);
        setLoadError(null);
      })
      .catch((err: Error) => setLoadError(err.message));
  }, [base]);

  useEffect(() => {
    load();
  }, [load]);

  const replace = (s: BoardroomSessionView) =>
    setData((d) => (d ? { ...d, sessions: [s, ...d.sessions.filter((x) => x.id !== s.id)].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) } : d));

  const start = async (req: StartRequest) => {
    setBusy(true);
    try {
      const { session } = await read<{ session: BoardroomSessionView }>(
        await fetch(base, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(req) })
      );
      replace(session);
      setView(session.id);
      if (session.status === "DONE") addToast({ type: "success", title: "The council has a verdict", description: "Scores are opinion, not fact. Check the 7-day test." });
      else addToast({ type: "warning", title: "The council did not finish", description: session.errorMessage || "Try again." });
    } catch (err) {
      addToast({ type: "error", title: "Couldn't start the council", description: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const review = async (id: string, outcome: Outcome, note: string) => {
    setBusy(true);
    try {
      const { session } = await read<{ session: BoardroomSessionView }>(
        await fetch(`${base}/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ outcome, note }) })
      );
      replace(session);
      addToast({ type: "success", title: "Test result saved" });
    } catch (err) {
      addToast({ type: "error", title: "Not saved", description: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setBusy(true);
    try {
      await read(await fetch(`${base}/${id}`, { method: "DELETE" }));
      setData((d) => (d ? { ...d, sessions: d.sessions.filter((x) => x.id !== id) } : d));
      setView("list");
      addToast({ type: "success", title: "Session deleted" });
    } catch (err) {
      addToast({ type: "error", title: "Not deleted", description: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const open = data?.sessions.find((s) => s.id === view) || null;
  const due = (data?.sessions || []).filter((s) => s.reviewDue);

  return (
    <div className="workspace-subpage-layout">
      <WorkspaceSubpageHeader workspace={workspace} activeTab="boardroom" />
      <main className="subpage-content" style={{ padding: "28px clamp(16px, 4vw, 36px)", maxWidth: "1100px", margin: "0 auto", width: "100%", boxSizing: "border-box" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "24px", gap: "16px", flexWrap: "wrap" }}>
          <div>
            <h1 style={{ fontSize: "24px", fontWeight: 600, color: "#f8fafc", margin: "0 0 6px", display: "flex", alignItems: "center", gap: "10px" }}>
              <Landmark size={22} color="#4ecdc4" /> Boardroom
            </h1>
            <p style={{ color: "#94a3b8", fontSize: "14px", margin: 0, maxWidth: "640px" }}>
              Bring one business decision. A council of role lenses (Cash, Customer, Marketing, Operations, Risk, Time, Strategy) debates it with your NEXUS numbers, then gives a verdict and a 7-day test. {ADVICE_ONLY}
            </p>
          </div>
          <div style={{ display: "flex", gap: "8px" }}>
            <NexusButton variant="ghost" size="sm" icon={<RefreshCw size={13} />} onClick={load} disabled={busy}>
              Refresh
            </NexusButton>
            <NexusButton variant="primary" size="sm" icon={<Plus size={13} />} onClick={() => setView("new")} disabled={busy || view === "new" || !data}>
              New decision
            </NexusButton>
          </div>
        </div>

        {loadError && (
          <div style={{ color: "#f87171", fontSize: "13px", marginBottom: "16px", display: "flex", gap: "8px", alignItems: "center" }}>
            <AlertCircle size={14} /> {loadError}
          </div>
        )}

        {/* minmax(0, 1fr): cards never grow wider than the page; wide content scrolls inside its own box. */}
        <div style={{ display: "grid", gap: "18px", gridTemplateColumns: "minmax(0, 1fr)" }}>
          {!data && !loadError && <p style={muted}>Loading...</p>}

          {data && view === "list" && due.length > 0 && (
            <section style={{ ...card, borderColor: "rgba(251, 191, 36, 0.35)" }} aria-label="Tests to review">
              <h2 style={h2}>
                <CalendarCheck size={16} color="#fbbf24" /> Tests to review
              </h2>
              {due.map((s) => (
                <div key={s.id} style={row}>
                  <button type="button" onClick={() => setView(s.id)} style={{ background: "none", border: 0, padding: 0, color: "#f8fafc", fontSize: "13px", fontWeight: 600, cursor: "pointer", textAlign: "left" }}>
                    {s.decision}
                  </button>
                  <p style={{ ...muted, marginTop: "2px" }}>
                    Test: {s.verdict?.test.action} Review was due {s.reviewOn ? shortDate(s.reviewOn) : ""}.
                  </p>
                  <ReviewForm session={s} busy={busy} onSaved={(o, n) => void review(s.id, o, n)} />
                </div>
              ))}
            </section>
          )}

          {data && view === "new" && (
            <NewDecision workspaceId={workspace.id} numbers={data.numbers} aiConnected={data.aiConnected} busy={busy} onCancel={() => setView("list")} onStart={(r) => void start(r)} />
          )}

          {data && open && (
            <SessionView session={open} busy={busy} onBack={() => setView("list")} onDelete={() => void remove(open.id)} onReview={(o, n) => void review(open.id, o, n)} />
          )}

          {data && view === "list" && <PastSessions sessions={data.sessions} onOpen={setView} />}
        </div>
      </main>
    </div>
  );
}
