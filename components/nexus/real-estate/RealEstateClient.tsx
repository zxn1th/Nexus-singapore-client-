"use client";

import { startPageRequest } from "../start-page-request";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Building2 } from "lucide-react";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import type { DashboardView } from "@/lib/nexus/real-estate/service";
import { REA_SYSTEM_KEYS, REA_SYSTEM_NAME, sgd } from "@/lib/nexus/real-estate/rules";
import WorkspaceSubpageHeader from "@/components/nexus/WorkspaceSubpageHeader";
import { card, hint, link } from "@/components/nexus/safety/styles";
import { useNexusToast } from "@/components/nexus/ui";
import ChatTab from "./ChatTab";
import FollowUpsTab from "./FollowUpsTab";
import LeadsTab from "./LeadsTab";
import SettingsTab from "./SettingsTab";
import VisitsTab from "./VisitsTab";
import WorkflowsTab from "./WorkflowsTab";
import { ACCENT, BAND_COLOR, DemoTag, Notice, dangerBtn, disabled, errorText, ghostBtn, h2, primaryBtn, reaGet, reaPost, row, sgShort } from "./shared";

const TABS = [
  { key: "dashboard", label: "Dashboard" },
  { key: "leads", label: "Lead inbox" },
  { key: "chat", label: "WhatsApp agent" },
  { key: "visits", label: "Site visits" },
  { key: "followups", label: "Follow-ups" },
  { key: "workflows", label: "Workflows" },
  { key: "settings", label: "Settings" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

function Tile({ label, value, color = "#f8fafc", sub }: { label: string; value: string | number; color?: string; sub?: string }) {
  return (
    <div style={{ ...card, padding: "14px" }}>
      <p style={{ ...hint, marginBottom: "4px" }}>{label}</p>
      <p style={{ fontSize: "24px", fontWeight: 600, color, margin: 0, overflowWrap: "anywhere" }}>{value}</p>
      {sub && <p style={{ ...hint, marginTop: "4px" }}>{sub}</p>}
    </div>
  );
}

function Dashboard({ workspaceId, data, busy, assistant, onAddAssistant, onDemo, onOpenLead, onTab }: { workspaceId: string; data: DashboardView; busy: boolean; assistant: boolean; onAddAssistant: () => void; onDemo: (load: boolean) => void; onOpenLead: (id: string) => void; onTab: (tab: TabKey) => void }) {
  const c = data.counts;
  return (
    <div style={{ display: "grid", gap: "16px" }}>
      <div style={{ display: "grid", gap: "12px", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
        <Tile label="Leads" value={c.leads} sub={c.unscored ? `${c.unscored} not scored yet` : undefined} />
        <Tile label={`HOT (score ${data.settings.scoring.hot} and above)`} value={c.hot} color={BAND_COLOR.HOT} />
        <Tile label={`WARM (${data.settings.scoring.warm} to ${data.settings.scoring.hot - 1})`} value={c.warm} color={BAND_COLOR.WARM} />
        <Tile label={`COLD (under ${data.settings.scoring.warm})`} value={c.cold} color={BAND_COLOR.COLD} />
        <Tile label="Visits this week" value={c.visitsThisWeek} />
        <Tile label="Follow-ups due today" value={c.followUpsDue} />
        <Tile label="Commission estimate" value={c.commission === null ? "Not set" : sgd(c.commission)} sub={c.commission === null ? "Set your own rate in Settings" : `If every HOT and WARM lead closes, at your rate of ${c.commissionRate}%`} />
      </div>
      <p style={hint}>The HOT, WARM and COLD marks come from example rules to test. Change them in Settings.</p>

      <div style={{ display: "grid", gap: "16px", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", alignItems: "start" }}>
        <section style={card} aria-label="Messages waiting for approval">
          <h2 style={h2}>Waiting for your approval ({data.awaiting.length})</h2>
          {data.awaiting.length === 0 && <p style={hint}>No drafts are waiting.</p>}
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {data.awaiting.slice(0, 8).map((m) => (
              <li key={m.id} style={{ borderTop: "1px solid rgba(255,255,255,0.06)", padding: "8px 0" }}>
                <button type="button" onClick={() => onOpenLead(m.leadId)} style={{ background: "none", border: 0, padding: 0, color: "#e2e8f0", fontSize: "13px", cursor: "pointer", textAlign: "left", width: "100%" }}>
                  <strong>{m.leadName}</strong> {m.isDemo && <DemoTag />}
                  <span style={{ ...hint, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.text}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
        <section style={card} aria-label="Follow-ups due today">
          <h2 style={h2}>Follow-ups due today ({data.dueToday.length})</h2>
          {data.dueToday.length === 0 && <p style={hint}>Nothing is due today.</p>}
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {data.dueToday.slice(0, 8).map((f) => (
              <li key={f.id} style={{ borderTop: "1px solid rgba(255,255,255,0.06)", padding: "8px 0", fontSize: "13px", color: "#e2e8f0" }}>
                {f.leadName} <span style={{ color: "#94a3b8" }}>· day {f.dayOffset}</span>
              </li>
            ))}
          </ul>
          {data.dueToday.length > 0 && (
            <button type="button" style={{ ...ghostBtn, marginTop: "8px" }} onClick={() => onTab("followups")}>
              Open Follow-ups
            </button>
          )}
        </section>
        <section style={card} aria-label="Visits this week">
          <h2 style={h2}>Visits this week ({data.visitsThisWeek.length})</h2>
          {data.visitsThisWeek.length === 0 && <p style={hint}>No visits booked this week.</p>}
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {data.visitsThisWeek.slice(0, 8).map((v) => (
              <li key={v.id} style={{ borderTop: "1px solid rgba(255,255,255,0.06)", padding: "8px 0", fontSize: "13px", color: "#e2e8f0" }}>
                {sgShort(v.startsAt)} · {v.leadName} {v.isDemo && <DemoTag />}
                <span style={{ ...hint, display: "block" }}>
                  {v.propertyText} · {v.agentName}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section style={card} aria-label="What this feeds in Business Systems">
        <h2 style={h2}>What this feeds in your 8 Business Systems</h2>
        <p style={{ ...hint, marginBottom: "10px" }}>
          Counted from your leads, visits and follow-ups. The same lines show on each card of{" "}
          <Link href={`/app/w/${workspaceId}/systems`} style={link}>
            Business Systems
          </Link>
          .
        </p>
        <div style={{ display: "grid", gap: "10px", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))" }}>
          {REA_SYSTEM_KEYS.map((key) => (
            <div key={key} style={{ border: "1px solid rgba(255,255,255,0.08)", borderRadius: "10px", padding: "10px" }}>
              <p style={{ color: ACCENT, fontSize: "12px", fontWeight: 600, margin: "0 0 4px" }}>{REA_SYSTEM_NAME[key]}</p>
              <ul style={{ margin: 0, paddingLeft: "16px", display: "grid", gap: "3px" }}>
                {data.systems[key].map((line) => (
                  <li key={line} style={{ fontSize: "12.5px", color: "#e2e8f0" }}>
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section style={card} aria-label="Property Agent Assistant">
        <h2 style={h2}>Property Agent Assistant</h2>
        <p style={{ ...hint, marginBottom: "10px" }}>
          An AI helper for this page. Ask it which leads are HOT, what is due today, or to draft the next message. It can ask to add a lead or book a visit, which is saved only after the owner or an admin presses Approve. It never sends anything. It works only while the Property Agent Pack is on.
        </p>
        {assistant ? (
          <div style={row}>
            <Link href={`/app/w/${workspaceId}?ask=${encodeURIComponent("Which of my leads are hot?")}`} style={{ ...primaryBtn, textDecoration: "none", display: "inline-flex", alignItems: "center" }}>
              Ask: Which of my leads are hot?
            </Link>
            <Link href={`/app/w/${workspaceId}?ask=${encodeURIComponent("What follow-ups are due today for my leads?")}`} style={{ ...ghostBtn, textDecoration: "none", display: "inline-flex", alignItems: "center" }}>
              Ask: What follow-ups are due today?
            </Link>
          </div>
        ) : data.canManage ? (
          <button type="button" style={disabled(primaryBtn, busy)} disabled={busy} onClick={onAddAssistant}>
            Add Property Agent Assistant to my team
          </button>
        ) : (
          <p style={hint}>The owner or an admin can add it to the team from this page.</p>
        )}
      </section>

      {data.canManage && (
        <section style={card} aria-label="Demo leads">
          <h2 style={h2}>Demo leads</h2>
          <p style={{ ...hint, marginBottom: "10px" }}>
            Adds 5 made-up Singapore leads and 6 made-up listings, each marked DEMO, including Priya&apos;s finished story from first message to booked visit. They have no phone numbers, so nothing can reach a real person. Remove them any time; your real leads are never touched.
          </p>
          <div style={row}>
            {data.hasDemo ? (
              <button type="button" style={disabled(dangerBtn, busy)} disabled={busy} onClick={() => window.confirm("Remove every DEMO lead and DEMO listing? Your real leads stay.") && onDemo(false)}>
                Remove demo leads
              </button>
            ) : (
              <button type="button" style={disabled(primaryBtn, busy)} disabled={busy} onClick={() => onDemo(true)}>
                Load demo leads
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

export default function RealEstateClient({ workspace }: { workspace: WorkspaceViewModel }) {
  const { addToast } = useNexusToast();
  const [tab, setTab] = useState<TabKey>("dashboard");
  const [data, setData] = useState<DashboardView | null>(null);
  const [gmailConnected, setGmailConnected] = useState(false);
  const [assistant, setAssistant] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [leadId, setLeadId] = useState<string | null>(null);
  const [visitLeadId, setVisitLeadId] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await reaGet<{ dashboard: DashboardView; assistantInTeam: boolean }>(workspace.id, "dashboard", {}, signal);
      if (signal?.aborted) return;
      setData(res.dashboard);
      setAssistant(res.assistantInTeam === true);
      setError(null);
    } catch (err) {
      if (signal?.aborted) return;
      setError(errorText(err));
    }
  }, [workspace.id]);
  useEffect(() => {
    return startPageRequest(signal => {
      void load(signal);
      reaGet<{ gmailConnected: boolean }>(workspace.id, "settings", {}, signal)
        .then(s => {
          if (!signal.aborted) setGmailConnected(s.gmailConnected);
        })
        .catch(() => {
          if (!signal.aborted) setGmailConnected(false);
        });
    });
  }, [load, workspace.id]);

  const demo = async (loadIt: boolean) => {
    setBusy(true);
    try {
      await reaPost(workspace.id, { action: loadIt ? "loadDemo" : "removeDemo" });
      addToast({ type: "success", title: loadIt ? "Demo leads loaded" : "Demo leads removed" });
      if (!loadIt) setLeadId(null);
      await load();
    } catch (err) {
      addToast({ type: "error", title: "Not done", description: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const addAssistant = async () => {
    setBusy(true);
    try {
      await reaPost(workspace.id, { action: "addAssistant" });
      setAssistant(true);
      addToast({ type: "success", title: "Property Agent Assistant added", description: "Ask it in the NEXUS chat." });
    } catch (err) {
      addToast({ type: "error", title: "Not added", description: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const openLead = (id: string) => {
    setLeadId(id);
    setTab("chat");
  };

  return (
    <div className="workspace-subpage-layout">
      <WorkspaceSubpageHeader workspace={workspace} activeTab="real-estate" />
      <main className="subpage-content" style={{ padding: "clamp(16px, 3vw, 28px) clamp(12px, 4vw, 36px)", maxWidth: "1180px", margin: "0 auto" }}>
        <div style={{ marginBottom: "16px" }}>
          <h1 style={{ fontSize: "24px", fontWeight: 600, color: "#f8fafc", margin: "0 0 6px", display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <Building2 size={22} color={ACCENT} /> Real Estate Automator
          </h1>
          <p style={{ color: "#94a3b8", fontSize: "14px", margin: 0, maxWidth: "760px" }}>
            Part of the Property Agent Pack. Leads, the 6 qualifying questions, buyer scoring, site visits and follow-ups in one place. WhatsApp and the calendar run in demo mode: NEXUS drafts and you approve, and NEXUS sends nothing.
          </p>
        </div>

        {error && !data ? (
          <section style={card}>
            <Notice tone="warn">{error}</Notice>
            <p style={{ ...hint, marginTop: "10px" }}>
              Real Estate Automator comes with the Property Agent Pack.{" "}
              <Link href={`/app/w/${workspace.id}/packs`} style={link}>
                Open Trade packs
              </Link>{" "}
              to switch it on.
            </p>
          </section>
        ) : (
          <>
            <div role="tablist" aria-label="Real Estate Automator sections" style={{ display: "flex", gap: "6px", overflowX: "auto", paddingBottom: "6px", marginBottom: "16px", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
              {TABS.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.key}
                  onClick={() => setTab(t.key)}
                  style={{ background: tab === t.key ? "rgba(78,205,196,0.12)" : "none", border: 0, borderBottom: `2px solid ${tab === t.key ? ACCENT : "transparent"}`, color: tab === t.key ? "#f8fafc" : "#94a3b8", fontSize: "13px", fontWeight: tab === t.key ? 600 : 400, padding: "9px 12px", cursor: "pointer", whiteSpace: "nowrap", borderRadius: "8px 8px 0 0", minHeight: "40px" }}
                >
                  {t.label}
                  {t.key === "chat" && data && data.counts.awaitingApproval > 0 ? ` (${data.counts.awaitingApproval})` : ""}
                  {t.key === "followups" && data && data.counts.followUpsDue > 0 ? ` (${data.counts.followUpsDue})` : ""}
                </button>
              ))}
            </div>

            {!data && <p style={hint}>Loading...</p>}
            {data && tab === "dashboard" && <Dashboard workspaceId={workspace.id} data={data} busy={busy} assistant={assistant} onAddAssistant={() => void addAssistant()} onDemo={(l) => void demo(l)} onOpenLead={openLead} onTab={setTab} />}
            {data && tab === "leads" && <LeadsTab workspaceId={workspace.id} canManage={data.canManage} gmailConnected={gmailConnected} onOpenLead={openLead} onChanged={() => void load()} />}
            {data && tab === "chat" && (
              <ChatTab
                workspaceId={workspace.id}
                leadId={leadId}
                onPickLead={setLeadId}
                onBookVisit={(id) => {
                  setVisitLeadId(id);
                  setTab("visits");
                }}
                onChanged={() => void load()}
              />
            )}
            {data && tab === "visits" && <VisitsTab key={visitLeadId ?? "visits"} workspaceId={workspace.id} presetLeadId={visitLeadId} onOpenLead={openLead} onChanged={() => void load()} />}
            {data && tab === "followups" && <FollowUpsTab workspaceId={workspace.id} onOpenLead={openLead} onChanged={() => void load()} />}
            {data && tab === "workflows" && <WorkflowsTab workspaceId={workspace.id} />}
            {data && tab === "settings" && <SettingsTab workspaceId={workspace.id} onChanged={() => void load()} />}
          </>
        )}
      </main>
    </div>
  );
}
