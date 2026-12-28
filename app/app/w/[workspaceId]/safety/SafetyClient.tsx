"use client";

import { startPageRequest } from "@/components/nexus/start-page-request";

import { errorMessage } from "@/lib/error-message";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, ClipboardCheck, Download, FileText, HardHat, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import WorkspaceSubpageHeader from "@/components/nexus/WorkspaceSubpageHeader";
import { NexusButton, useNexusToast } from "@/components/nexus/ui";
import { SafetyForm } from "@/components/nexus/safety/SafetyForms";
import ChatSummaryCard from "@/components/nexus/safety/ChatSummaryCard";
import { BAND_COLOR, FLAG_COLOR, card, hint, input, link } from "@/components/nexus/safety/styles";
import type { FlaggedSafetyRecord, SafetySummary } from "@/lib/nexus/safety/registers";
import {
  CONTROL_ORDER,
  DISCLAIMER,
  PERMIT_GENERAL_NOTE,
  PERMIT_NOTES,
  RA_REVIEW_NOTE,
  RISK_BAND_NOTE,
  RULES_CHECKED_ON,
  SOURCES,
  TOOLBOX_NOTE,
  riskBand,
  riskScore,
  type Source,
} from "@/lib/nexus/safety/rules";
import {
  INCIDENT_TYPE_LABELS,
  KIND_LABELS,
  KIND_SINGULAR,
  SAFETY_KINDS,
  sgShow,
  type CertData,
  type IncidentData,
  type PermitData,
  type RaData,
  type SafetyKind,
  type TalkData,
} from "@/lib/nexus/safety/types";

/** What each register is for, the verified note shown with it, and a request to try in NEXUS. */
const REGISTER_INFO: Record<SafetyKind, { what: string; note: string; sources: Source[]; ask: string }> = {
  RA: {
    what: "List the hazards for a job, score each risk from 1 to 25, and write down the controls.",
    note: `${RA_REVIEW_NOTE} ${RISK_BAND_NOTE}`,
    sources: [SOURCES.riskCode],
    ask: "Do a risk assessment for erecting a tubular scaffold",
  },
  TALK: {
    what: "Record each toolbox talk: the topic, the points covered and who attended.",
    note: TOOLBOX_NOTE,
    sources: [SOURCES.toolbox],
    ask: "Log a toolbox talk on working at height for today",
  },
  PERMIT: {
    what: "Track every permit you issue. NEXUS reminds you 2 hours before it ends, and again if it is still open after that.",
    note: `${PERMIT_GENERAL_NOTE} ${PERMIT_NOTES.WORK_AT_HEIGHT?.text ?? ""}`,
    sources: [SOURCES.workAtHeight],
    ask: "Add a hot work permit for welding at Basement 1 today from 9am to 5pm",
  },
  INCIDENT: {
    what: "Write down what happened. NEXUS tells you if MOM must be told and by when. You file the report yourself.",
    note: "A work injury with any medical leave (MC) or light duty, a death, or an occupational disease must be reported to MOM within 10 days.",
    sources: [SOURCES.incidentReporting, SOURCES.iReport],
    ask: "Draft an incident report: a worker cut his hand on rebar this morning and got 2 days MC",
  },
  CERT: {
    what: "Track when worker certificates and equipment examinations run out. NEXUS reminds you 30 days and 7 days before.",
    note: "Enter the expiry date printed on the certificate or examination report.",
    sources: [SOURCES.lifting, SOURCES.safetyCourse],
    ask: "Track the mobile crane MC-01 examination, due 1 June 2027",
  },
};

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || "NEXUS could not do that. Please try again.");
  return data;
}

async function downloadFile(url: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || "The file could not be made.");
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") || "")?.[1] || "site-safety";
  const href = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

function Details({ record }: { record: FlaggedSafetyRecord }) {
  const row = { fontSize: "12px", color: "#cbd5e1", lineHeight: 1.6, margin: 0 } as const;
  switch (record.kind) {
    case "RA": {
      const d = record.data as RaData;
      return (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px", color: "#cbd5e1" }}>
            <thead>
              <tr style={{ textAlign: "left", color: "#94a3b8" }}>
                {["Work step", "Hazard", "Controls in place", "Risk", "More controls", "Risk after"].map((h) => (
                  <th key={h} style={{ padding: "6px 8px", borderBottom: "1px solid rgba(255,255,255,0.1)", fontWeight: 500 }}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.rows.map((r, i) => {
                const before = riskBand(riskScore(r.severity, r.likelihood));
                const after = r.residualSeverity && r.residualLikelihood ? riskBand(riskScore(r.residualSeverity, r.residualLikelihood)) : null;
                const td = { padding: "6px 8px", borderBottom: "1px solid rgba(255,255,255,0.05)", verticalAlign: "top" } as const;
                return (
                  <tr key={i}>
                    <td style={td}>{r.step}</td>
                    <td style={td}>
                      {r.hazard}
                      {r.harm ? <span style={{ color: "#94a3b8" }}> ({r.harm})</span> : null}
                    </td>
                    <td style={{ ...td, whiteSpace: "pre-wrap" }}>{r.controls}</td>
                    <td style={{ ...td, color: BAND_COLOR[before.band], fontWeight: 600, whiteSpace: "nowrap" }}>
                      {riskScore(r.severity, r.likelihood)} {before.label}
                    </td>
                    <td style={{ ...td, whiteSpace: "pre-wrap" }}>{r.moreControls}</td>
                    <td style={{ ...td, color: after ? BAND_COLOR[after.band] : "#64748b", fontWeight: 600, whiteSpace: "nowrap" }}>
                      {after ? `${riskScore(r.residualSeverity!, r.residualLikelihood!)} ${after.label}` : "-"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p style={{ ...hint, marginTop: "8px" }}>{CONTROL_ORDER}</p>
        </div>
      );
    }
    case "TALK": {
      const d = record.data as TalkData;
      return (
        <div>
          <ul style={{ ...row, paddingLeft: "18px" }}>
            {d.points.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
          <p style={row}>{d.attendees.length ? `Attended (${d.attendees.length}): ${d.attendees.join(", ")}` : "No names entered."}</p>
          {d.notes && <p style={row}>{d.notes}</p>}
        </div>
      );
    }
    case "PERMIT": {
      const d = record.data as PermitData;
      return (
        <div>
          <p style={row}>{d.description}</p>
          <p style={row}>
            {sgShow(d.validFrom)} to {sgShow(d.validTo)}
            {d.supervisor ? `. Supervisor: ${d.supervisor}` : ""}
            {d.approvedBy ? `. Approved by: ${d.approvedBy}` : ""}
            {d.permitNo ? `. Permit no. ${d.permitNo}` : ""}
          </p>
          {d.closed && d.closedNote && <p style={row}>Closed: {d.closedNote}</p>}
        </div>
      );
    }
    case "INCIDENT": {
      const d = record.data as IncidentData;
      const g = record.guidance;
      return (
        <div>
          <p style={row}>
            {INCIDENT_TYPE_LABELS[d.type]}, {sgShow(d.occurredAt)}, {d.location}
          </p>
          <p style={{ ...row, whiteSpace: "pre-wrap" }}>{d.what}</p>
          {d.persons.length > 0 && <p style={row}>People: {d.persons.map((p) => [p.name, p.role, p.injury].filter(Boolean).join(", ")).join("; ")}</p>}
          {g && (
            <div style={{ marginTop: "8px", padding: "10px 12px", borderRadius: "8px", background: "rgba(2,6,23,0.5)", border: "1px solid rgba(255,255,255,0.08)" }}>
              <p style={{ ...row, color: g.reportable === "NO" ? "#cbd5e1" : "#fbbf24", fontWeight: 600 }}>{g.headline}</p>
              <ul style={{ ...row, paddingLeft: "18px" }}>
                {g.lines.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
                {g.reportBy && g.reportable !== "NO" && <li>Report by: {sgShow(g.reportBy)}</li>}
              </ul>
              <p style={{ ...hint, marginTop: "6px" }}>
                {g.sources.map((s, i) => (
                  <span key={s.url}>
                    {i > 0 && "; "}
                    <a href={s.url} target="_blank" rel="noreferrer" style={link}>
                      {s.label}
                    </a>
                  </span>
                ))}
              </p>
            </div>
          )}
        </div>
      );
    }
    case "CERT": {
      const d = record.data as CertData;
      return (
        <p style={row}>
          {d.subject === "WORKER" ? "Worker" : "Equipment"}: {d.name}. {d.item}
          {d.number ? `, no. ${d.number}` : ""}
          {d.issuedOn ? `. Issued ${sgShow(d.issuedOn)}` : ""}. Expires {sgShow(d.expiresOn)}.{d.notes ? ` ${d.notes}` : ""}
        </p>
      );
    }
  }
}

export default function SafetyClient({ workspace }: { workspace: WorkspaceViewModel }) {
  const { addToast } = useNexusToast();
  const base = `/api/workspaces/${workspace.id}/safety`;
  const [summary, setSummary] = useState<SafetySummary | null>(null);
  const [records, setRecords] = useState<FlaggedSafetyRecord[]>([]);
  const [kind, setKind] = useState<SafetyKind>("RA");
  const [siteName, setSiteName] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const [s, r] = await Promise.all([api<SafetySummary>(base, { signal }), api<{ records: FlaggedSafetyRecord[] }>(`${base}/records`, { signal })]);
      if (signal?.aborted) return;
      setSummary(s);
      setSiteName(s.siteName);
      setRecords(r.records);
      setLoadError(null);
    } catch (err) {
      if (!signal?.aborted) setLoadError(errorMessage(err));
    }
  }, [base]);

  useEffect(() => {
    return startPageRequest(signal => void load(signal));
  }, [load]);

  /** Runs a change, reloads, and shows what happened. */
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await work();
      await load();
      addToast({ type: "success", title: done });
      return true;
    } catch (err) {
      addToast({ type: "error", title: "Not saved", description: errorMessage(err) });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const save = async (data: Record<string, unknown>) => {
    const ok = editingId
      ? await run(() => api(`${base}/records/${editingId}`, { method: "PATCH", body: JSON.stringify({ changes: data }) }), "Saved")
      : await run(() => api(`${base}/records`, { method: "POST", body: JSON.stringify({ kind, data }) }), "Saved");
    if (ok) {
      setAdding(false);
      setEditingId(null);
    }
  };

  const patch = (id: string, changes: Record<string, unknown>, done: string) => run(() => api(`${base}/records/${id}`, { method: "PATCH", body: JSON.stringify({ changes }) }), done);

  const remove = (record: FlaggedSafetyRecord) => {
    if (!window.confirm(`Delete "${record.title}"? This cannot be undone.`)) return;
    void run(() => api(`${base}/records/${record.id}`, { method: "DELETE" }), "Deleted");
  };

  const download = async (query: string) => {
    try {
      await downloadFile(`${base}/export${query}`);
    } catch (err) {
      addToast({ type: "error", title: "Not downloaded", description: errorMessage(err) });
    }
  };

  const copyWhatsApp = async (record: FlaggedSafetyRecord) => {
    const d = record.data as TalkData;
    const text = [
      `*Toolbox talk: ${d.topic}*`,
      `${sgShow(d.date)}${d.location ? `, ${d.location}` : ""}${d.conductedBy ? `. By ${d.conductedBy}` : ""}`,
      "",
      ...d.points.map((p) => `• ${p}`),
      ...(d.attendees.length ? ["", `Attended (${d.attendees.length}): ${d.attendees.join(", ")}`] : []),
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      addToast({ type: "success", title: "Copied", description: "Paste it into your WhatsApp group." });
    } catch {
      addToast({ type: "error", title: "Not copied", description: "Your computer blocked copying. Download the Word file instead." });
    }
  };

  const shown = records.filter((r) => r.kind === kind);
  const info = REGISTER_INFO[kind];
  const editing = editingId ? records.find((r) => r.id === editingId) : undefined;
  const enabled = Boolean(summary?.enabled);

  return (
    <div className="workspace-subpage-layout">
      <WorkspaceSubpageHeader workspace={workspace} activeTab="safety" />
      <main className="subpage-content" style={{ maxWidth: "1100px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "20px", gap: "16px", flexWrap: "wrap" }}>
          <div>
            <h1 style={{ fontSize: "24px", fontWeight: 600, color: "#f8fafc", margin: "0 0 6px", display: "flex", alignItems: "center", gap: "10px" }}>
              <HardHat size={22} color="#fbbf24" /> Site Safety
            </h1>
            <p style={{ color: "#94a3b8", fontSize: "14px", margin: 0, maxWidth: "680px" }}>
              Safety paperwork for small contractors: risk assessments, toolbox talks, permits, incident drafts and expiry reminders. Download anything as Word or Excel.
            </p>
          </div>
          <NexusButton variant="secondary" size="sm" icon={<Download size={13} />} onClick={() => void download("")}>
            All registers (Excel)
          </NexusButton>
        </div>

        <div style={{ ...card, borderColor: "rgba(251,191,36,0.35)", marginBottom: "18px", display: "flex", gap: "10px", alignItems: "flex-start" }}>
          <AlertCircle size={16} color="#fbbf24" style={{ flexShrink: 0, marginTop: "2px" }} />
          <p style={{ ...hint, color: "#e2e8f0" }}>
            {DISCLAIMER} NEXUS prepares drafts and reminds you. It does not replace your WSH officer, and it never sends anything to MOM: you file reports yourself. The rule notes on this page were checked against
            MOM and WSH Council pages on {RULES_CHECKED_ON}.
          </p>
        </div>

        {loadError && (
          <div style={{ color: "#f87171", fontSize: "13px", marginBottom: "16px", display: "flex", gap: "8px", alignItems: "center" }}>
            <AlertCircle size={14} /> {loadError}
          </div>
        )}

        <div style={{ display: "grid", gap: "18px", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))", alignItems: "start", marginBottom: "18px" }}>
          <section style={card} aria-label="Site Safety pack settings">
            <label style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px", color: "#e2e8f0", cursor: "pointer" }}>
              <input type="checkbox" checked={enabled} disabled={busy || !summary} onChange={(e) => void run(() => api(base, { method: "POST", body: JSON.stringify({ enabled: e.target.checked }) }), e.target.checked ? "Site Safety pack is on" : "Site Safety pack is off")} />
              Site Safety pack is {enabled ? "on" : "off"}
            </label>
            <p style={{ ...hint, margin: "4px 0 12px 26px" }}>When it is on, things that are due show in your daily brief, and reminders go to your Telegram if the brief sends there.</p>
            <label style={{ fontSize: "12px", color: "#94a3b8", display: "block", marginBottom: "5px" }} htmlFor="safety-site-name">
              Site or company name (printed on the forms)
            </label>
            <div style={{ display: "flex", gap: "8px" }}>
              <input id="safety-site-name" style={input} maxLength={120} value={siteName} onChange={(e) => setSiteName(e.target.value)} />
              <NexusButton variant="ghost" size="sm" disabled={busy || siteName === (summary?.siteName ?? "")} onClick={() => void run(() => api(base, { method: "POST", body: JSON.stringify({ siteName }) }), "Saved")}>
                Save
              </NexusButton>
            </div>
          </section>

          <section style={card} aria-label="Needs attention">
            <h2 style={{ fontSize: "15px", fontWeight: 600, color: "#f8fafc", margin: "0 0 10px", display: "flex", alignItems: "center", gap: "8px" }}>
              <ClipboardCheck size={16} color="#4ecdc4" /> Needs attention
            </h2>
            {summary && summary.attention.length === 0 && <p style={hint}>Nothing is overdue or due soon.</p>}
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "8px" }}>
              {summary?.attention.slice(0, 8).map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setKind(a.kind);
                      setOpenId(a.id);
                    }}
                    style={{ background: "none", border: 0, padding: 0, textAlign: "left", cursor: "pointer", fontSize: "13px", color: "#e2e8f0" }}
                  >
                    {a.title}
                    <span style={{ display: "block", fontSize: "12px", color: FLAG_COLOR[a.level] }}>
                      {KIND_SINGULAR[a.kind]}: {a.text}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {summary && summary.attention.length > 8 && <p style={{ ...hint, marginTop: "8px" }}>And {summary.attention.length - 8} more in the registers below.</p>}
          </section>
        </div>

        {/* Work chats are the owner's alone: only the owner sees the weekly chat summary. */}
        {workspace.role === "OWNER" && (
          <div style={{ marginBottom: "18px" }}>
            <ChatSummaryCard workspaceId={workspace.id} />
          </div>
        )}

        <div role="tablist" aria-label="Registers" style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "12px" }}>
          {SAFETY_KINDS.map((k) => (
            <button
              key={k}
              role="tab"
              aria-selected={k === kind}
              onClick={() => {
                setKind(k);
                setAdding(false);
                setEditingId(null);
              }}
              style={{
                padding: "8px 12px",
                borderRadius: "8px",
                fontSize: "13px",
                cursor: "pointer",
                color: k === kind ? "#06070b" : "#cbd5e1",
                background: k === kind ? "#4ecdc4" : "rgba(15,23,42,0.6)",
                border: "1px solid rgba(255,255,255,0.1)",
              }}
            >
              {KIND_LABELS[k]} {summary ? `(${summary.counts[k]})` : ""}
            </button>
          ))}
        </div>

        <section style={card} aria-label={KIND_LABELS[kind]}>
          <p style={{ ...hint, color: "#e2e8f0", fontSize: "13px" }}>{info.what}</p>
          <p style={{ ...hint, marginTop: "6px" }}>
            {info.note}{" "}
            {info.sources.map((s, i) => (
              <span key={s.url}>
                {i > 0 && "; "}
                <a href={s.url} target="_blank" rel="noreferrer" style={link}>
                  {s.label}
                </a>
              </span>
            ))}
          </p>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", margin: "14px 0" }}>
            <NexusButton
              variant="primary"
              size="sm"
              icon={<Plus size={13} />}
              onClick={() => {
                setEditingId(null);
                setAdding(true);
              }}
            >
              Add {KIND_SINGULAR[kind].toLowerCase()}
            </NexusButton>
            <Link href={`/app/w/${workspace.id}?ask=${encodeURIComponent(info.ask)}`} className="nexus-btn nexus-btn-secondary nexus-btn-sm" style={{ textDecoration: "none" }}>
              <span className="nexus-btn-content">
                <span className="nexus-btn-icon-slot nexus-btn-icon-left">
                  <Sparkles size={13} />
                </span>
                Ask NEXUS to draft it
              </span>
            </Link>
            <NexusButton variant="ghost" size="sm" icon={<Download size={13} />} disabled={shown.length === 0} onClick={() => void download(`?kind=${kind}`)}>
              This register (Excel)
            </NexusButton>
          </div>

          {(adding || editing) && (
            <div style={{ border: "1px solid rgba(78,205,196,0.35)", borderRadius: "12px", padding: "14px", marginBottom: "14px" }}>
              <h3 style={{ fontSize: "14px", color: "#f8fafc", margin: "0 0 12px" }}>{editing ? `Edit: ${editing.title}` : `New ${KIND_SINGULAR[kind].toLowerCase()}`}</h3>
              <SafetyForm
                key={editing?.id ?? `new-${kind}`}
                kind={kind}
                initial={editing?.data}
                busy={busy}
                onSubmit={(data) => void save(data)}
                onCancel={() => {
                  setAdding(false);
                  setEditingId(null);
                }}
              />
            </div>
          )}

          {shown.length === 0 && !adding && <p style={hint}>Nothing here yet. Add one, or ask NEXUS: &quot;{info.ask}&quot;.</p>}

          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {shown.map((r) => {
              const open = openId === r.id;
              return (
                <li key={r.id} style={{ borderTop: "1px solid rgba(255,255,255,0.06)", padding: "12px 0" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "flex-start", flexWrap: "wrap" }}>
                    <button type="button" aria-expanded={open} onClick={() => setOpenId(open ? null : r.id)} style={{ background: "none", border: 0, padding: 0, textAlign: "left", cursor: "pointer", color: "#f8fafc", fontSize: "14px", flex: "1 1 260px" }}>
                      {r.title}
                      <span style={{ display: "block", fontSize: "12px", color: FLAG_COLOR[r.flag.level], marginTop: "2px" }}>{r.flag.text}</span>
                    </button>
                    <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                      {r.kind === "RA" && r.status !== "APPROVED" && (
                        <NexusButton variant="ghost" size="sm" disabled={busy} onClick={() => void patch(r.id, { approved: true }, "Marked as approved")}>
                          Mark approved
                        </NexusButton>
                      )}
                      {r.kind === "PERMIT" && r.status !== "CLOSED" && (
                        <NexusButton variant="ghost" size="sm" disabled={busy} onClick={() => void patch(r.id, { closed: true }, "Permit closed")}>
                          Close permit
                        </NexusButton>
                      )}
                      {r.kind === "INCIDENT" && r.status !== "REPORTED" && r.guidance?.reportable !== "NO" && (
                        <NexusButton variant="ghost" size="sm" disabled={busy} onClick={() => void patch(r.id, { reported: true }, "Marked as reported")}>
                          I have reported it
                        </NexusButton>
                      )}
                      {r.kind === "TALK" && (
                        <NexusButton variant="ghost" size="sm" onClick={() => void copyWhatsApp(r)}>
                          Copy for WhatsApp
                        </NexusButton>
                      )}
                      {r.kind !== "CERT" && (
                        <NexusButton variant="ghost" size="sm" icon={<FileText size={13} />} onClick={() => void download(`?record=${r.id}`)}>
                          Word
                        </NexusButton>
                      )}
                      <NexusButton
                        variant="ghost"
                        size="sm"
                        icon={<Pencil size={13} />}
                        onClick={() => {
                          setAdding(false);
                          setEditingId(r.id);
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }}
                      >
                        Edit
                      </NexusButton>
                      <NexusButton variant="ghost" size="sm" icon={<Trash2 size={13} />} disabled={busy} onClick={() => remove(r)}>
                        Delete
                      </NexusButton>
                    </div>
                  </div>
                  {open && (
                    <div style={{ marginTop: "10px" }}>
                      <Details record={r} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        <p style={{ ...hint, marginTop: "16px" }}>
          Files download to this computer. To keep them in OneDrive or Google Drive, save them into your synced folder. NEXUS does not upload them for you in this version.
        </p>
      </main>
    </div>
  );
}
