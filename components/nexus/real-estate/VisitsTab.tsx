"use client";

import { startPageRequest } from "../start-page-request";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { LeadView, ListingView, VisitView } from "@/lib/nexus/real-estate/service";
import { addDays, mondayOf, sgDay, sgTime, sgd } from "@/lib/nexus/real-estate/rules";
import { card, grid, hint, input, label } from "@/components/nexus/safety/styles";
import { useNexusToast } from "@/components/nexus/ui";
import { ACCENT, DemoTag, Notice, dangerBtn, disabled, errorText, ghostBtn, h2, primaryBtn, reaGet, reaPost, row, sgDayLabel, sgShort } from "./shared";

interface VisitsResponse {
  visits: VisitView[];
  agents: Array<{ userId: string | null; name: string }>;
  listings: ListingView[];
  today: string;
}
interface BookResult {
  clash: VisitView | null;
  visit: VisitView | null;
  messages: unknown[];
  note: string | null;
}

const firstOfMonth = (day: string) => `${day.slice(0, 8)}01`;
const nextMonth = (day: string, by: number) => {
  const at = new Date(`${firstOfMonth(day)}T00:00:00Z`);
  at.setUTCMonth(at.getUTCMonth() + by);
  return at.toISOString().slice(0, 10);
};

export default function VisitsTab({ workspaceId, presetLeadId, onOpenLead, onChanged }: { workspaceId: string; presetLeadId: string | null; onOpenLead: (id: string) => void; onChanged: () => void }) {
  const { addToast } = useNexusToast();
  const [mode, setMode] = useState<"week" | "month">("week");
  const [anchor, setAnchor] = useState(() => sgDay(new Date()));
  const [data, setData] = useState<VisitsResponse | null>(null);
  const [leads, setLeads] = useState<LeadView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [clash, setClash] = useState<VisitView | null>(null);
  const [form, setForm] = useState({ leadId: presetLeadId || "", listingId: "", propertyText: "", day: "", time: "14:00", agent: "" });

  // The days shown: one week from Monday, or the whole weeks that cover the month.
  const range = useMemo(() => {
    if (mode === "week") {
      const from = mondayOf(anchor);
      return { from, days: 7 };
    }
    const from = mondayOf(firstOfMonth(anchor));
    const end = addDays(nextMonth(anchor, 1), -1);
    let days = 28;
    while (addDays(from, days - 1) < end) days += 7;
    return { from, days };
  }, [mode, anchor]);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await reaGet<VisitsResponse>(workspaceId, "visits", { from: range.from, to: addDays(range.from, range.days) }, signal);
      if (signal?.aborted) return;
      setData(res);
      setError(null);
    } catch (err) {
      if (signal?.aborted) return;
      setError(errorText(err));
    }
  }, [workspaceId, range]);
  useEffect(() => {
    return startPageRequest(signal => void load(signal));
  }, [load]);
  useEffect(() => {
    reaGet<{ leads: LeadView[] }>(workspaceId, "leads")
      .then((res) => setLeads(res.leads))
      .catch(() => setLeads([]));
  }, [workspaceId]);

  const bookable = leads.filter((l) => l.band === "HOT" || l.band === "WARM");

  const book = async (confirmClash: boolean) => {
    const agent = data?.agents.find((a) => a.name === form.agent);
    setBusy(true);
    try {
      const res = await reaPost<BookResult>(workspaceId, {
        action: "bookVisit",
        confirmClash,
        visit: { leadId: form.leadId, listingId: form.listingId || null, propertyText: form.propertyText, day: form.day, time: form.time, agentUserId: agent?.userId || null, agentName: form.agent },
      });
      if (res.clash && !res.visit) {
        setClash(res.clash);
        return;
      }
      setClash(null);
      addToast({ type: "success", title: "Visit booked", description: res.note || (res.messages.length ? "Three messages are waiting for your approval in the WhatsApp agent tab." : undefined) });
      if (form.day) setAnchor(form.day);
      setForm({ ...form, listingId: "", propertyText: "", day: "" });
      await load();
      onChanged();
    } catch (err) {
      addToast({ type: "error", title: "Not booked", description: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const setStatus = async (visit: VisitView, status: "DONE" | "CANCELLED") => {
    if (status === "CANCELLED" && !window.confirm(`Cancel the visit with ${visit.leadName}? Its waiting messages will be rejected.`)) return;
    setBusy(true);
    try {
      await reaPost(workspaceId, { action: "visitStatus", id: visit.id, status });
      await load();
      onChanged();
    } catch (err) {
      addToast({ type: "error", title: "Not changed", description: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const days = Array.from({ length: range.days }, (_, i) => addDays(range.from, i));
  const byDay = new Map<string, VisitView[]>();
  for (const v of data?.visits || []) {
    const day = sgDay(new Date(v.startsAt));
    byDay.set(day, [...(byDay.get(day) || []), v]);
  }
  const today = data?.today || sgDay(new Date());
  const step = (dir: number) => setAnchor(mode === "week" ? addDays(anchor, 7 * dir) : nextMonth(anchor, dir));
  const title = mode === "week" ? `${sgDayLabel(range.from)} to ${sgDayLabel(addDays(range.from, 6))}` : new Intl.DateTimeFormat("en-SG", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(`${firstOfMonth(anchor)}T00:00:00Z`));

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      <section style={card} aria-label="Book a site visit">
        <h2 style={h2}>Book a site visit</h2>
        <p style={{ ...hint, marginBottom: "12px" }}>For HOT and WARM leads. All times are Singapore time (SGT). The calendar is kept in NEXUS only and is not synced to Google Calendar.</p>
        <form
          style={{ display: "grid", gap: "12px" }}
          onSubmit={(e) => {
            e.preventDefault();
            void book(false);
          }}
        >
          <div style={grid}>
            <label style={label}>
              Lead
              <select style={input} required value={form.leadId} onChange={(e) => setForm({ ...form, leadId: e.target.value })}>
                <option value="">Pick a HOT or WARM lead...</option>
                {bookable.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.isDemo ? "DEMO " : ""}
                    {l.name} ({l.band} {l.score})
                  </option>
                ))}
              </select>
            </label>
            <label style={label}>
              One of your listings
              <select style={input} value={form.listingId} onChange={(e) => setForm({ ...form, listingId: e.target.value })}>
                <option value="">Not in my listings (type it)</option>
                {(data?.listings || []).map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.title}, {l.area}, {sgd(l.priceSgd)}
                  </option>
                ))}
              </select>
            </label>
            {!form.listingId && (
              <label style={label}>
                Property to visit
                <input style={input} required maxLength={200} value={form.propertyText} onChange={(e) => setForm({ ...form, propertyText: e.target.value })} />
              </label>
            )}
            <label style={label}>
              Date
              <input style={input} type="date" required min={today} value={form.day} onChange={(e) => setForm({ ...form, day: e.target.value })} />
            </label>
            <label style={label}>
              Time (SGT)
              <input style={input} type="time" required value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} />
            </label>
            <label style={label}>
              Agent
              <select style={input} required value={form.agent} onChange={(e) => setForm({ ...form, agent: e.target.value })}>
                <option value="">Pick an agent...</option>
                {(data?.agents || []).map((a) => (
                  <option key={`${a.userId || "typed"}:${a.name}`} value={a.name}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {bookable.length === 0 && <p style={hint}>No HOT or WARM leads yet. A lead is scored as the buyer answers the 6 questions.</p>}
          <div style={row}>
            <button type="submit" style={disabled(primaryBtn, busy)} disabled={busy}>
              Book visit
            </button>
          </div>
        </form>
        {clash && (
          <div role="alertdialog" aria-label="Double booking warning" style={{ marginTop: "12px", border: "1px solid rgba(251,191,36,0.5)", borderRadius: "10px", padding: "12px" }}>
            <p style={{ color: "#fbbf24", fontSize: "13px", margin: "0 0 6px", fontWeight: 600 }}>
              {clash.agentName} already has a visit within an hour of this time
            </p>
            <p style={hint}>
              {sgShort(clash.startsAt)}: {clash.leadName}, {clash.propertyText}. Nothing was booked.
            </p>
            <div style={{ ...row, marginTop: "10px" }}>
              <button type="button" style={disabled(primaryBtn, busy)} disabled={busy} onClick={() => void book(true)}>
                Book anyway
              </button>
              <button type="button" style={ghostBtn} onClick={() => setClash(null)}>
                Change the time
              </button>
            </div>
          </div>
        )}
      </section>

      <section style={card} aria-label="Visit calendar">
        <div style={{ ...row, justifyContent: "space-between", marginBottom: "10px" }}>
          <div style={row}>
            <button type="button" style={ghostBtn} onClick={() => step(-1)} aria-label={mode === "week" ? "Previous week" : "Previous month"}>
              <ChevronLeft size={14} />
            </button>
            <h2 style={{ ...h2, margin: 0 }}>{title}</h2>
            <button type="button" style={ghostBtn} onClick={() => step(1)} aria-label={mode === "week" ? "Next week" : "Next month"}>
              <ChevronRight size={14} />
            </button>
            <button type="button" style={ghostBtn} onClick={() => setAnchor(today)}>
              Today
            </button>
          </div>
          <div style={row} role="group" aria-label="Calendar view">
            {(["week", "month"] as const).map((m) => (
              <button key={m} type="button" aria-pressed={mode === m} style={{ ...ghostBtn, borderColor: mode === m ? ACCENT : "rgba(255,255,255,0.14)", color: mode === m ? ACCENT : "#e2e8f0" }} onClick={() => setMode(m)}>
                {m === "week" ? "Week" : "Month"}
              </button>
            ))}
          </div>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <div style={{ overflowX: "auto" }}>
          <div style={{ display: "grid", gridTemplateColumns: mode === "week" ? "repeat(auto-fit, minmax(150px, 1fr))" : "repeat(7, minmax(110px, 1fr))", gap: "6px", minWidth: mode === "month" ? "780px" : undefined }}>
            {days.map((day) => {
              const visits = byDay.get(day) || [];
              const dim = mode === "month" && day.slice(0, 7) !== anchor.slice(0, 7);
              return (
                <div key={day} style={{ border: `1px solid ${day === today ? ACCENT : "rgba(255,255,255,0.08)"}`, borderRadius: "8px", padding: "8px", minHeight: mode === "week" ? "110px" : "84px", opacity: dim ? 0.45 : 1 }}>
                  <p style={{ fontSize: "12px", color: day === today ? ACCENT : "#94a3b8", margin: "0 0 6px" }}>{sgDayLabel(day)}</p>
                  {visits.map((v) => (
                    <div key={v.id} style={{ background: "rgba(255,255,255,0.05)", borderRadius: "6px", padding: "6px", marginBottom: "5px", opacity: v.status === "DONE" ? 0.6 : 1 }}>
                      <button type="button" onClick={() => onOpenLead(v.leadId)} style={{ background: "none", border: 0, padding: 0, color: "#e2e8f0", fontSize: "12px", textAlign: "left", cursor: "pointer" }}>
                        <strong>{sgTime(new Date(v.startsAt))}</strong> {v.leadName} {v.isDemo && <DemoTag />}
                      </button>
                      <p style={{ ...hint, fontSize: "11px" }}>
                        {v.propertyText} · {v.agentName}
                        {v.status === "DONE" ? " · Done" : ""}
                      </p>
                      {v.status === "BOOKED" && mode === "week" && (
                        <div style={{ ...row, gap: "4px", marginTop: "4px" }}>
                          <button type="button" style={{ ...ghostBtn, minHeight: "28px", padding: "3px 8px", fontSize: "11px" }} disabled={busy} onClick={() => void setStatus(v, "DONE")}>
                            Mark done
                          </button>
                          <button type="button" style={{ ...dangerBtn, minHeight: "28px", padding: "3px 8px", fontSize: "11px" }} disabled={busy} onClick={() => void setStatus(v, "CANCELLED")}>
                            Cancel visit
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
        <p style={{ ...hint, marginTop: "10px" }}>Booking a visit drafts a confirmation, a reminder and an after-visit feedback message. Each one waits for your approval in the WhatsApp agent tab. Switch to Week view to mark a visit done or cancel it.</p>
      </section>
    </div>
  );
}
