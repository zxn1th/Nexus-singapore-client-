"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, Pencil, RefreshCw, Workflow } from "lucide-react";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import WorkspaceSubpageHeader from "@/components/nexus/WorkspaceSubpageHeader";
import { NexusButton, NexusSkeleton, NexusSwitch, useNexusToast } from "@/components/nexus/ui";
import Flowchart from "@/components/nexus/systems/Flowchart";
import SystemCard from "@/components/nexus/systems/SystemCard";
import SetupFlow from "@/components/nexus/systems/SetupFlow";
import s from "@/components/nexus/systems/systems.module.css";
import { MAIN_FLOW, SUPPORT_SYSTEMS, type SystemKey, type SystemText } from "@/lib/nexus/systems/rules";
import type { SystemsPageView } from "@/lib/nexus/systems/service";

const LOAD_ERROR = "Couldn't load your Business Systems. Check NEXUS is running, then press Refresh.";
const NOT_ALLOWED = "Only the workspace owner or an admin can do this.";

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init, headers: init?.body ? { "Content-Type": "application/json" } : undefined });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(res.status === 403 && /permission/i.test(data.error || "") ? NOT_ALLOWED : data.error || "NEXUS could not complete your request.");
  return data;
}

/** Start here cards first (at most 2), then the rest in flow order. */
function ordered(view: SystemsPageView) {
  const flow = [...MAIN_FLOW, ...SUPPORT_SYSTEMS];
  const sorted = [...view.systems].sort((a, b) => flow.indexOf(a.key) - flow.indexOf(b.key));
  return [...sorted.filter((x) => x.startHere), ...sorted.filter((x) => !x.startHere)];
}

export default function SystemsClient({ workspace }: { workspace: WorkspaceViewModel }) {
  const { addToast } = useNexusToast();
  const base = `/api/workspaces/${workspace.id}/systems`;
  const [view, setView] = useState<SystemsPageView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [open, setOpen] = useState<Set<SystemKey>>(new Set());
  const [setupOpen, setSetupOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const headRefs = useRef<Partial<Record<SystemKey, HTMLButtonElement | null>>>({});
  const opened = useRef(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const v = await call<SystemsPageView>(base);
      setView(v);
      setLoadError(null);
      if (!opened.current && v.setUp) {
        opened.current = true;
        const start = v.systems.filter((x) => x.startHere).map((x) => x.key);
        setOpen(new Set(start));
      }
    } catch {
      setLoadError(LOAD_ERROR);
    } finally {
      setRefreshing(false);
    }
  }, [base]);

  useEffect(() => {
    // Loads once on open; Refresh loads again.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const jump = (key: SystemKey) => {
    setOpen((o) => new Set(o).add(key));
    requestAnimationFrame(() => {
      const el = document.getElementById(`system-${key}`);
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      el?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
      headRefs.current[key]?.focus({ preventScroll: true });
    });
  };

  const toggle = (key: SystemKey) =>
    setOpen((o) => {
      const n = new Set(o);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });

  /** Optimistic tick: shows at once, goes back if the save fails. */
  const tick = (systemKey: SystemKey, itemId: string, list: "week" | "pdpa", done: boolean) => {
    const apply = (v: SystemsPageView, on: boolean): SystemsPageView => {
      if (list === "pdpa") return { ...v, pdpa: v.pdpa.map((p) => (p.id === itemId ? { ...p, done: on } : p)) };
      let delta = 0;
      const systems = v.systems.map((x) => {
        if (x.key !== systemKey) return x;
        const has = x.checked.includes(itemId);
        if (has === on) return x;
        delta = on ? 1 : -1;
        const checked = on ? [...x.checked, itemId] : x.checked.filter((c) => c !== itemId);
        return { ...x, checked, routineDone: checked.length };
      });
      return { ...v, systems, totals: { ...v.totals, done: v.totals.done + delta } };
    };
    setView((v) => (v ? apply(v, done) : v));
    call(`${base}/check`, { method: "POST", body: JSON.stringify({ systemKey, itemId, list, done }) })
      .then(() => {
        if (list === "pdpa") void load();
      })
      .catch((err: Error) => {
        setView((v) => (v ? apply(v, !done) : v));
        addToast({ type: "error", title: "Not saved", description: err.message });
      });
  };

  const save = async (key: SystemKey, text: SystemText) => {
    try {
      await call(`${base}/${key}`, { method: "PATCH", body: JSON.stringify({ text }) });
      const name = view?.systems.find((x) => x.key === key)?.name || "this part";
      addToast({ type: "success", title: "Saved", description: `Changes to ${name} are saved.` });
      await load();
      return true;
    } catch (err) {
      addToast({ type: "error", title: "Not saved", description: (err as Error).message });
      return false;
    }
  };

  const revert = async (key: SystemKey) => {
    try {
      await call(`${base}/${key}`, { method: "PATCH", body: JSON.stringify({ revert: true }) });
      await load();
      return true;
    } catch (err) {
      addToast({ type: "error", title: "Not saved", description: (err as Error).message });
      return false;
    }
  };

  const standard = async () => {
    setBusy(true);
    try {
      const v = await call<SystemsPageView>(base, { method: "POST", body: JSON.stringify({ action: "standard" }) });
      setView(v);
      setSetupOpen(false);
      opened.current = true;
      setOpen(new Set(v.systems.filter((x) => x.startHere).map((x) => x.key)));
      addToast({ type: "success", title: "Your Business Systems are ready", description: "Tick the weekly checklist as you go. It resets every Monday." });
    } catch (err) {
      addToast({ type: "error", title: "Not saved", description: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const setBrief = (on: boolean) => {
    setView((v) => (v && v.profile ? { ...v, profile: { ...v.profile, briefOn: on } } : v));
    call(base, { method: "PATCH", body: JSON.stringify({ briefOn: on }) }).catch((err: Error) => {
      setView((v) => (v && v.profile ? { ...v, profile: { ...v.profile, briefOn: !on } } : v));
      addToast({ type: "error", title: "Not saved", description: err.message });
    });
  };

  const personal = workspace.type === "PERSONAL" || view?.workspaceType === "PERSONAL";
  const showSetup = Boolean(view && !personal && view.canEdit && setupOpen);

  return (
    <div className="workspace-subpage-layout">
      <WorkspaceSubpageHeader workspace={workspace} activeTab="systems" />
      <main className={`subpage-content ${s.main}`} aria-busy={!view && !loadError}>
        <div className={s.headerRow}>
          <div style={{ minWidth: 0 }}>
            <h1 style={{ fontSize: "24px", fontWeight: 600, color: "#f8fafc", margin: "0 0 6px", display: "flex", alignItems: "center", gap: "10px" }}>
              <Workflow size={22} color="#4ecdc4" aria-hidden="true" /> Business Systems
            </h1>
            <p style={{ color: "#94a3b8", fontSize: "14px", margin: 0, maxWidth: "640px" }}>
              How your business runs, in 8 parts. Each part has a weekly checklist, 3 numbers from your NEXUS data, and a helper you can try. It only shows what NEXUS actually found.
            </p>
          </div>
          {!personal && (
            <div className={s.headerButtons}>
              <NexusButton variant="ghost" size="sm" loading={refreshing && Boolean(view)} icon={<RefreshCw size={13} />} onClick={() => void load()}>
                Refresh
              </NexusButton>
              {view?.setUp && view.canEdit && (
                <NexusButton variant="ghost" size="sm" icon={<Pencil size={13} />} onClick={() => setSetupOpen(true)}>
                  Change my answers
                </NexusButton>
              )}
            </div>
          )}
        </div>

        {loadError && (
          <div className={s.error} role="alert">
            <AlertCircle size={14} aria-hidden="true" /> {loadError}
          </div>
        )}

        {personal ? (
          <section className={s.card} aria-label="Business workspaces only">
            <p className={s.muted} style={{ margin: 0 }}>
              Business Systems is for business workspaces. Open one of your business workspaces to use it.
            </p>
          </section>
        ) : !view ? (
          !loadError && (
            <div>
              <span className={s.srOnly}>Loading your Business Systems</span>
              <NexusSkeleton height={60} style={{ marginBottom: "18px" }} />
              <NexusSkeleton height={220} style={{ marginBottom: "18px" }} />
              {Array.from({ length: 8 }).map((_, i) => (
                <NexusSkeleton key={i} height={64} style={{ marginBottom: "10px" }} />
              ))}
            </div>
          )
        ) : showSetup ? (
          <SetupFlow
            workspaceId={workspace.id}
            initial={view.profile?.answers}
            hasSystems={view.setUp}
            onDone={(v) => {
              setView(v);
              setSetupOpen(false);
              opened.current = true;
              setOpen(new Set(v.systems.filter((x) => x.startHere).map((x) => x.key)));
            }}
            onStandard={() => void standard()}
            onCancel={() => setSetupOpen(false)}
          />
        ) : !view.setUp ? (
          <>
            <section className={s.card} aria-label="How your business flows">
              <h2 className={s.h2}>How your business flows</h2>
              <Flowchart systems={view.systems} preview />
            </section>
            <section className={s.card} aria-label="Set up your Business Systems" style={{ textAlign: "center", padding: "32px 18px" }}>
              <Workflow size={28} color="#4ecdc4" aria-hidden="true" />
              <h2 className={s.h2} style={{ marginTop: "10px" }}>
                Set up your Business Systems
              </h2>
              <p className={s.muted} style={{ maxWidth: "520px", margin: "0 auto 16px" }}>
                Answer 4 quick questions. NEXUS drafts how your business runs in 8 parts: from getting customers to getting paid. You can change anything.
              </p>
              {view.canEdit ? (
                <div style={{ display: "flex", gap: "10px", justifyContent: "center", flexWrap: "wrap" }}>
                  <NexusButton variant="primary" onClick={() => setSetupOpen(true)}>
                    Start setup
                  </NexusButton>
                  <NexusButton variant="ghost" loading={busy} onClick={() => void standard()}>
                    Use the standard version
                  </NexusButton>
                </div>
              ) : (
                <p className={s.warn}>Only the workspace owner or an admin can set this up.</p>
              )}
            </section>
          </>
        ) : (
          <>
            {view.profile?.draftSource === "DEFAULT" && (
              <p className={s.small} style={{ margin: "0 0 12px" }}>
                NEXUS used the standard version. Connect an AI in AI Setup to get a version made for your business.{" "}
                <Link className={s.link} href={`/app/w/${workspace.id}/ai`}>
                  Open AI Setup
                </Link>
              </p>
            )}
            <section className={s.card} aria-label="This week">
              <h2 className={s.srOnly}>This week</h2>
              <div className={s.weekRow}>
                <strong style={{ fontSize: "14px", color: "#f8fafc" }} aria-live="polite">
                  {view.totals.done} of {view.totals.total} checklist items done
                </strong>
                <div className={s.progress} role="progressbar" aria-label="Checklist this week" aria-valuemin={0} aria-valuemax={view.totals.total} aria-valuenow={view.totals.done}>
                  <div className={s.progressFill} style={{ width: `${view.totals.total ? Math.round((view.totals.done / view.totals.total) * 100) : 0}%` }} />
                </div>
                <span className={s.small}>Resets Monday</span>
              </div>
              <div style={{ marginTop: "12px" }}>
                <NexusSwitch
                  checked={Boolean(view.profile?.briefOn)}
                  onChange={setBrief}
                  disabled={!view.canEdit}
                  label="Put this checklist in my Monday brief"
                />
                <p className={s.small} style={{ margin: "4px 0 0" }}>
                  The Monday brief goes to your Telegram too, if &quot;Also send it to my Telegram&quot; is on in Today.
                  {!view.profile?.morningBriefOn && (
                    <>
                      {" "}
                      Want a Monday reminder? Turn on the morning brief on{" "}
                      <Link className={s.link} href={`/app/w/${workspace.id}/today`}>
                        Today
                      </Link>
                      .
                    </>
                  )}
                </p>
              </div>
            </section>

            <a href="#your-systems" className={`${s.srOnly} ${s.skip}`}>
              Skip to your 8 systems
            </a>
            <section className={s.card} aria-label="How your business flows">
              <h2 className={s.h2}>How your business flows</h2>
              <Flowchart systems={view.systems} onOpen={jump} />
            </section>

            <section aria-label="Your 8 systems" id="your-systems">
              <div className={s.listHead}>
                <h2 className={s.h2} style={{ margin: 0 }}>
                  Your 8 systems
                </h2>
                <div style={{ display: "flex", gap: "8px" }}>
                  <NexusButton variant="ghost" size="sm" onClick={() => setOpen(new Set(view.systems.map((x) => x.key)))}>
                    Open all
                  </NexusButton>
                  <NexusButton variant="ghost" size="sm" onClick={() => setOpen(new Set())}>
                    Close all
                  </NexusButton>
                </div>
              </div>
              {ordered(view).map((sys) => (
                <SystemCard
                  key={sys.key}
                  ref={(el) => {
                    headRefs.current[sys.key] = el;
                  }}
                  workspaceId={workspace.id}
                  sys={sys}
                  open={open.has(sys.key)}
                  canEdit={view.canEdit}
                  pdpa={sys.key === "legal" ? view.pdpa : undefined}
                  onToggle={() => toggle(sys.key)}
                  onJump={jump}
                  onTick={(itemId, list, done) => tick(sys.key, itemId, list, done)}
                  onSave={(text) => save(sys.key, text)}
                  onRevert={() => revert(sys.key)}
                  onRetry={() => void load()}
                />
              ))}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
