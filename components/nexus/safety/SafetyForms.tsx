"use client";

import { useState, type ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import { NexusButton } from "@/components/nexus/ui";
import {
  COURSE_HINTS,
  COURSE_NOTE,
  EQUIPMENT_INTERVALS,
  EQUIPMENT_INTERVAL_NOTE,
  LIKELIHOOD_HINTS,
  LIKELIHOOD_LEVELS,
  SEVERITY_HINTS,
  SEVERITY_LEVELS,
  SOURCES,
  riskBand,
  riskScore,
} from "@/lib/nexus/safety/rules";
import {
  INCIDENT_TYPES,
  INCIDENT_TYPE_LABELS,
  PERMIT_TYPES,
  PERMIT_TYPE_LABELS,
  type CertData,
  type IncidentData,
  type PermitData,
  type RaData,
  type RaRow,
  type SafetyKind,
  type TalkData,
} from "@/lib/nexus/safety/types";
import { BAND_COLOR, grid, hint, input, label, link } from "./styles";

/** The entry forms for the five Site Safety registers. Each form creates a record or edits one. */

export interface FormProps<T> {
  initial?: T;
  busy: boolean;
  onSubmit: (data: Record<string, unknown>) => void;
  onCancel: () => void;
}

function today(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const at = new Date(Date.UTC(y, m - 1 + months, d));
  return at.toISOString().slice(0, 10);
}

const lines = (text: string) =>
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

function Field({ name, children, wide }: { name: string; children: ReactNode; wide?: boolean }) {
  return (
    <label style={{ ...label, ...(wide ? { gridColumn: "1 / -1" } : {}) }}>
      {name}
      {children}
    </label>
  );
}

function Actions({ busy, editing, onCancel }: { busy: boolean; editing: boolean; onCancel: () => void }) {
  return (
    <div style={{ display: "flex", gap: "8px", marginTop: "14px" }}>
      <NexusButton type="submit" variant="primary" size="sm" loading={busy}>
        {editing ? "Save changes" : "Save"}
      </NexusButton>
      <NexusButton type="button" variant="ghost" size="sm" onClick={onCancel}>
        Cancel
      </NexusButton>
    </div>
  );
}

function Score({ value, onChange, levels, hints, name }: { value: number | undefined; onChange: (n: number | undefined) => void; levels: readonly string[]; hints: readonly string[]; name: string }) {
  return (
    <select aria-label={name} style={{ ...input, padding: "6px 4px" }} value={value ?? ""} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : undefined)}>
      <option value="">-</option>
      {levels.map((l, i) => (
        <option key={l} value={i + 1} title={hints[i]}>
          {i + 1} {l}
        </option>
      ))}
    </select>
  );
}

function RiskPill({ severity, likelihood }: { severity?: number; likelihood?: number }) {
  if (!severity || !likelihood) return <span style={{ color: "#64748b", fontSize: "12px" }}>-</span>;
  const score = riskScore(severity, likelihood);
  const band = riskBand(score);
  return (
    <span style={{ color: BAND_COLOR[band.band], fontSize: "12px", fontWeight: 600, whiteSpace: "nowrap" }}>
      {score} {band.label}
    </span>
  );
}

// ---------------------------------------------------------------- risk assessment

type DraftRow = Partial<RaRow>;
const blankRow = (): DraftRow => ({ step: "", hazard: "", harm: "", controls: "", moreControls: "", owner: "" });

export function RaForm({ initial, busy, onSubmit, onCancel }: FormProps<RaData>) {
  const [activity, setActivity] = useState(initial?.activity ?? "");
  const [location, setLocation] = useState(initial?.location ?? "");
  const [assessedBy, setAssessedBy] = useState(initial?.assessedBy ?? "");
  const [assessedOn, setAssessedOn] = useState(initial?.assessedOn ?? today());
  const [reviewOn, setReviewOn] = useState(initial?.reviewOn ?? "");
  const [rows, setRows] = useState<DraftRow[]>(initial?.rows?.length ? initial.rows : [blankRow()]);
  const set = (i: number, patch: DraftRow) => setRows((all) => all.map((r, n) => (n === i ? { ...r, ...patch } : r)));
  const cell = { ...input, minHeight: "58px", resize: "vertical" as const };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({
          activity,
          location,
          assessedBy,
          assessedOn,
          reviewOn: reviewOn || null,
          approved: initial?.approved ?? false,
          approvedBy: initial?.approvedBy ?? "",
          rows: rows.map((r) => ({ ...r, dueDate: r.dueDate || null, residualSeverity: r.residualSeverity ?? null, residualLikelihood: r.residualLikelihood ?? null })),
        });
      }}
    >
      <div style={grid}>
        <Field name="Work activity">
          <input style={input} required maxLength={200} value={activity} onChange={(e) => setActivity(e.target.value)} placeholder="e.g. Erecting scaffold" />
        </Field>
        <Field name="Location">
          <input style={input} maxLength={200} value={location} onChange={(e) => setLocation(e.target.value)} />
        </Field>
        <Field name="RA team (names)">
          <input style={input} maxLength={200} value={assessedBy} onChange={(e) => setAssessedBy(e.target.value)} />
        </Field>
        <Field name="Assessed on">
          <input style={input} type="date" required value={assessedOn} onChange={(e) => setAssessedOn(e.target.value)} />
        </Field>
        <Field name="Review by (blank = 3 years)">
          <input style={input} type="date" value={reviewOn} onChange={(e) => setReviewOn(e.target.value)} />
        </Field>
      </div>

      <p style={{ ...hint, margin: "14px 0 8px" }}>
        One row per work step. Score severity and likelihood with the controls in place. If the risk is Medium or High, add more controls and score it again.
      </p>
      <div style={{ display: "grid", gap: "10px" }}>
        {rows.map((r, i) => (
          <div key={i} style={{ border: "1px solid rgba(255,255,255,0.08)", borderRadius: "10px", padding: "10px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
              <span style={{ fontSize: "12px", color: "#cbd5e1", fontWeight: 600 }}>Step {i + 1}</span>
              {rows.length > 1 && (
                <button type="button" aria-label={`Remove step ${i + 1}`} onClick={() => setRows((all) => all.filter((_, n) => n !== i))} style={{ background: "none", border: 0, color: "#94a3b8", cursor: "pointer" }}>
                  <Trash2 size={14} />
                </button>
              )}
            </div>
            <div style={grid}>
              <Field name="Work step">
                <textarea style={cell} required maxLength={200} value={r.step ?? ""} onChange={(e) => set(i, { step: e.target.value })} />
              </Field>
              <Field name="Hazard">
                <textarea style={cell} required maxLength={300} value={r.hazard ?? ""} onChange={(e) => set(i, { hazard: e.target.value })} />
              </Field>
              <Field name="What could happen">
                <textarea style={cell} maxLength={300} value={r.harm ?? ""} onChange={(e) => set(i, { harm: e.target.value })} />
              </Field>
              <Field name="Controls in place">
                <textarea style={cell} maxLength={600} value={r.controls ?? ""} onChange={(e) => set(i, { controls: e.target.value })} />
              </Field>
            </div>
            <div style={{ display: "grid", gap: "10px", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", marginTop: "10px", alignItems: "end" }}>
              <Field name="Severity">
                <Score name={`Severity, step ${i + 1}`} value={r.severity} onChange={(n) => set(i, { severity: n })} levels={SEVERITY_LEVELS} hints={SEVERITY_HINTS} />
              </Field>
              <Field name="Likelihood">
                <Score name={`Likelihood, step ${i + 1}`} value={r.likelihood} onChange={(n) => set(i, { likelihood: n })} levels={LIKELIHOOD_LEVELS} hints={LIKELIHOOD_HINTS} />
              </Field>
              <div style={{ paddingBottom: "8px" }}>
                <span style={{ fontSize: "12px", color: "#94a3b8" }}>Risk: </span>
                <RiskPill severity={r.severity} likelihood={r.likelihood} />
              </div>
            </div>
            <div style={{ ...grid, marginTop: "10px" }}>
              <Field name="More controls (if Medium or High)">
                <textarea style={cell} maxLength={600} value={r.moreControls ?? ""} onChange={(e) => set(i, { moreControls: e.target.value })} />
              </Field>
              <Field name="Who makes sure">
                <input style={input} maxLength={80} value={r.owner ?? ""} onChange={(e) => set(i, { owner: e.target.value })} />
              </Field>
              <Field name="By when">
                <input style={input} type="date" value={r.dueDate ?? ""} onChange={(e) => set(i, { dueDate: e.target.value || undefined })} />
              </Field>
            </div>
            <div style={{ display: "grid", gap: "10px", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", marginTop: "10px", alignItems: "end" }}>
              <Field name="Severity after">
                <Score name={`Severity after, step ${i + 1}`} value={r.residualSeverity} onChange={(n) => set(i, { residualSeverity: n })} levels={SEVERITY_LEVELS} hints={SEVERITY_HINTS} />
              </Field>
              <Field name="Likelihood after">
                <Score name={`Likelihood after, step ${i + 1}`} value={r.residualLikelihood} onChange={(n) => set(i, { residualLikelihood: n })} levels={LIKELIHOOD_LEVELS} hints={LIKELIHOOD_HINTS} />
              </Field>
              <div style={{ paddingBottom: "8px" }}>
                <span style={{ fontSize: "12px", color: "#94a3b8" }}>Risk after: </span>
                <RiskPill severity={r.residualSeverity} likelihood={r.residualLikelihood} />
              </div>
            </div>
          </div>
        ))}
      </div>
      <div style={{ marginTop: "10px" }}>
        <NexusButton type="button" variant="ghost" size="sm" icon={<Plus size={13} />} onClick={() => setRows((all) => [...all, blankRow()])}>
          Add a step
        </NexusButton>
      </div>
      <Actions busy={busy} editing={Boolean(initial)} onCancel={onCancel} />
    </form>
  );
}

// ---------------------------------------------------------------- toolbox talk

export function TalkForm({ initial, busy, onSubmit, onCancel }: FormProps<TalkData>) {
  const [date, setDate] = useState(initial?.date ?? today());
  const [topic, setTopic] = useState(initial?.topic ?? "");
  const [points, setPoints] = useState(initial?.points?.join("\n") ?? "");
  const [attendees, setAttendees] = useState(initial?.attendees?.join("\n") ?? "");
  const [conductedBy, setConductedBy] = useState(initial?.conductedBy ?? "");
  const [location, setLocation] = useState(initial?.location ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ date, topic, points: lines(points), attendees: lines(attendees.replace(/,/g, "\n")), conductedBy, location, notes });
      }}
    >
      <div style={grid}>
        <Field name="Date">
          <input style={input} type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field name="Topic">
          <input style={input} required maxLength={200} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="e.g. Working at height" />
        </Field>
        <Field name="Conducted by">
          <input style={input} maxLength={120} value={conductedBy} onChange={(e) => setConductedBy(e.target.value)} />
        </Field>
        <Field name="Location">
          <input style={input} maxLength={200} value={location} onChange={(e) => setLocation(e.target.value)} />
        </Field>
        <Field name="Points covered (one per line)" wide>
          <textarea style={{ ...input, minHeight: "96px" }} required value={points} onChange={(e) => setPoints(e.target.value)} />
        </Field>
        <Field name="Who attended (one name per line)" wide>
          <textarea style={{ ...input, minHeight: "72px" }} value={attendees} onChange={(e) => setAttendees(e.target.value)} />
        </Field>
        <Field name="Notes" wide>
          <textarea style={{ ...input, minHeight: "48px" }} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </div>
      <Actions busy={busy} editing={Boolean(initial)} onCancel={onCancel} />
    </form>
  );
}

// ---------------------------------------------------------------- permit to work

export function PermitForm({ initial, busy, onSubmit, onCancel }: FormProps<PermitData>) {
  const [d, setD] = useState({
    type: initial?.type ?? "HOT_WORK",
    permitNo: initial?.permitNo ?? "",
    location: initial?.location ?? "",
    description: initial?.description ?? "",
    contractor: initial?.contractor ?? "",
    supervisor: initial?.supervisor ?? "",
    approvedBy: initial?.approvedBy ?? "",
    validFrom: initial?.validFrom ?? `${today()}T08:00`,
    validTo: initial?.validTo ?? `${today()}T18:00`,
  });
  const set = (patch: Partial<typeof d>) => setD((old) => ({ ...old, ...patch }));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ ...d, closed: initial?.closed ?? false, closedNote: initial?.closedNote ?? "" });
      }}
    >
      <div style={grid}>
        <Field name="Type of work">
          <select style={input} value={d.type} onChange={(e) => set({ type: e.target.value as PermitData["type"] })}>
            {PERMIT_TYPES.map((t) => (
              <option key={t} value={t}>
                {PERMIT_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </Field>
        <Field name="Permit number">
          <input style={input} maxLength={60} value={d.permitNo} onChange={(e) => set({ permitNo: e.target.value })} />
        </Field>
        <Field name="Location">
          <input style={input} required maxLength={200} value={d.location} onChange={(e) => set({ location: e.target.value })} />
        </Field>
        <Field name="Valid from">
          <input style={input} type="datetime-local" required value={d.validFrom} onChange={(e) => set({ validFrom: e.target.value })} />
        </Field>
        <Field name="Valid until">
          <input style={input} type="datetime-local" required value={d.validTo} onChange={(e) => set({ validTo: e.target.value })} />
        </Field>
        <Field name="Contractor">
          <input style={input} maxLength={120} value={d.contractor} onChange={(e) => set({ contractor: e.target.value })} />
        </Field>
        <Field name="Supervisor">
          <input style={input} maxLength={120} value={d.supervisor} onChange={(e) => set({ supervisor: e.target.value })} />
        </Field>
        <Field name="Approved by">
          <input style={input} maxLength={120} value={d.approvedBy} onChange={(e) => set({ approvedBy: e.target.value })} />
        </Field>
        <Field name="Work to be done" wide>
          <textarea style={{ ...input, minHeight: "64px" }} required maxLength={600} value={d.description} onChange={(e) => set({ description: e.target.value })} />
        </Field>
      </div>
      <Actions busy={busy} editing={Boolean(initial)} onCancel={onCancel} />
    </form>
  );
}

// ---------------------------------------------------------------- incident

const numberOrNull = (text: string) => (text.trim() === "" ? null : Number(text));

export function IncidentForm({ initial, busy, onSubmit, onCancel }: FormProps<IncidentData>) {
  const [type, setType] = useState<IncidentData["type"]>(initial?.type ?? "INJURY");
  const [occurredAt, setOccurredAt] = useState(initial?.occurredAt ?? `${today()}T09:00`);
  const [location, setLocation] = useState(initial?.location ?? "");
  const [what, setWhat] = useState(initial?.what ?? "");
  const [persons, setPersons] = useState(initial?.persons?.map((p) => [p.name, p.role, p.injury].join(", ")).join("\n") ?? "");
  const [mcDays, setMcDays] = useState(initial?.mcDays === undefined ? "" : String(initial.mcDays));
  const [lightDutyDays, setLightDutyDays] = useState(initial?.lightDutyDays === undefined ? "" : String(initial.lightDutyDays));
  const [hospitalised, setHospitalised] = useState(initial?.hospitalised24h === undefined ? "" : initial.hospitalised24h ? "yes" : "no");
  const [diagnosedOn, setDiagnosedOn] = useState(initial?.diagnosedOn ?? "");
  const [immediateActions, setImmediateActions] = useState(initial?.immediateActions ?? "");
  const [witnesses, setWitnesses] = useState(initial?.witnesses ?? "");
  const injury = type === "INJURY";
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({
          type,
          occurredAt,
          location,
          what,
          persons: lines(persons).map((l) => {
            const [name, role = "", ...rest] = l.split(",").map((s) => s.trim());
            return { name, role, injury: rest.join(", ") };
          }),
          mcDays: injury ? numberOrNull(mcDays) : null,
          lightDutyDays: injury ? numberOrNull(lightDutyDays) : null,
          hospitalised24h: injury && hospitalised ? hospitalised === "yes" : null,
          diagnosedOn: type === "OCCUPATIONAL_DISEASE" && diagnosedOn ? diagnosedOn : null,
          immediateActions,
          witnesses,
          reported: initial?.reported ?? false,
          reportRef: initial?.reportRef ?? "",
        });
      }}
    >
      <div style={grid}>
        <Field name="What kind of incident">
          <select style={input} value={type} onChange={(e) => setType(e.target.value as IncidentData["type"])}>
            {INCIDENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {INCIDENT_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </Field>
        <Field name="Date and time">
          <input style={input} type="datetime-local" required value={occurredAt} onChange={(e) => setOccurredAt(e.target.value)} />
        </Field>
        <Field name="Location">
          <input style={input} required maxLength={200} value={location} onChange={(e) => setLocation(e.target.value)} />
        </Field>
        <Field name="What happened" wide>
          <textarea style={{ ...input, minHeight: "84px" }} required maxLength={2000} value={what} onChange={(e) => setWhat(e.target.value)} />
        </Field>
        <Field name="People involved (one per line: name, role, injury)" wide>
          <textarea style={{ ...input, minHeight: "60px" }} value={persons} onChange={(e) => setPersons(e.target.value)} placeholder="e.g. Worker A, rebar worker, cut on left palm" />
        </Field>
        {injury && (
          <>
            <Field name="Medical leave (MC) days">
              <input style={input} type="number" min={0} max={3650} value={mcDays} onChange={(e) => setMcDays(e.target.value)} placeholder="Leave blank if not known" />
            </Field>
            <Field name="Light duty days">
              <input style={input} type="number" min={0} max={3650} value={lightDutyDays} onChange={(e) => setLightDutyDays(e.target.value)} placeholder="Leave blank if not known" />
            </Field>
            <Field name="Warded in hospital 24 hours or more">
              <select style={input} value={hospitalised} onChange={(e) => setHospitalised(e.target.value)}>
                <option value="">Not known yet</option>
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
            </Field>
          </>
        )}
        {type === "OCCUPATIONAL_DISEASE" && (
          <Field name="Date you received the diagnosis">
            <input style={input} type="date" value={diagnosedOn} onChange={(e) => setDiagnosedOn(e.target.value)} />
          </Field>
        )}
        <Field name="Action taken straight away" wide>
          <textarea style={{ ...input, minHeight: "48px" }} maxLength={1000} value={immediateActions} onChange={(e) => setImmediateActions(e.target.value)} />
        </Field>
        <Field name="Witnesses" wide>
          <input style={input} maxLength={600} value={witnesses} onChange={(e) => setWitnesses(e.target.value)} />
        </Field>
      </div>
      <Actions busy={busy} editing={Boolean(initial)} onCancel={onCancel} />
    </form>
  );
}

// ---------------------------------------------------------------- certificate or equipment check

export function CertForm({ initial, busy, onSubmit, onCancel }: FormProps<CertData>) {
  const [d, setD] = useState({
    subject: initial?.subject ?? "WORKER",
    name: initial?.name ?? "",
    item: initial?.item ?? "",
    number: initial?.number ?? "",
    issuedOn: initial?.issuedOn ?? "",
    expiresOn: initial?.expiresOn ?? "",
    notes: initial?.notes ?? "",
  });
  const [showHints, setShowHints] = useState(false);
  const set = (patch: Partial<typeof d>) => setD((old) => ({ ...old, ...patch }));
  const equipment = d.subject === "EQUIPMENT";
  const interval = equipment ? EQUIPMENT_INTERVALS.find((i) => i.item === d.item) : undefined;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ ...d, issuedOn: d.issuedOn || null });
      }}
    >
      <div style={grid}>
        <Field name="This is for">
          <select style={input} value={d.subject} onChange={(e) => set({ subject: e.target.value as CertData["subject"], item: "" })}>
            <option value="WORKER">A worker (course certificate)</option>
            <option value="EQUIPMENT">Equipment (examination or check)</option>
          </select>
        </Field>
        <Field name={equipment ? "Equipment name or ID" : "Worker name"}>
          <input style={input} required maxLength={120} value={d.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field name={equipment ? "Type of equipment or check" : "Course name"}>
          <input style={input} required maxLength={200} list="safety-cert-items" value={d.item} onChange={(e) => set({ item: e.target.value })} />
          <datalist id="safety-cert-items">
            {(equipment ? EQUIPMENT_INTERVALS.map((i) => i.item) : COURSE_HINTS.map((c) => c.item)).map((i) => (
              <option key={i} value={i} />
            ))}
          </datalist>
        </Field>
        <Field name="Certificate or report number">
          <input style={input} maxLength={80} value={d.number} onChange={(e) => set({ number: e.target.value })} />
        </Field>
        <Field name={equipment ? "Last examined on" : "Issued on"}>
          <input style={input} type="date" value={d.issuedOn} onChange={(e) => set({ issuedOn: e.target.value })} />
        </Field>
        <Field name={equipment ? "Next examination due" : "Expires on"}>
          <input style={input} type="date" required value={d.expiresOn} onChange={(e) => set({ expiresOn: e.target.value })} />
        </Field>
        <Field name="Notes" wide>
          <input style={input} maxLength={300} value={d.notes} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
      </div>
      {interval && (
        <p style={{ ...hint, marginTop: "10px" }}>
          {interval.item}: {interval.every.toLowerCase()}, by an {interval.by}.{" "}
          {d.issuedOn && (
            <button type="button" onClick={() => set({ expiresOn: addMonths(d.issuedOn, interval.months) })} style={{ ...link, background: "none", border: 0, padding: 0, cursor: "pointer", fontSize: "12px" }}>
              Set the due date to {interval.months} months after the last examination
            </button>
          )}
        </p>
      )}
      <p style={{ ...hint, marginTop: "10px" }}>
        <button type="button" onClick={() => setShowHints((v) => !v)} style={{ ...link, background: "none", border: 0, padding: 0, cursor: "pointer", fontSize: "12px" }}>
          {showHints ? "Hide" : "Show"} how often things must be renewed or examined
        </button>
      </p>
      {showHints && (
        <div style={{ fontSize: "12px", color: "#cbd5e1", lineHeight: 1.6, marginTop: "6px" }}>
          <strong>Equipment</strong>
          <ul style={{ margin: "4px 0 8px", paddingLeft: "18px" }}>
            {EQUIPMENT_INTERVALS.map((i) => (
              <li key={i.item}>
                {i.item}: {i.every.toLowerCase()} ({i.by})
              </li>
            ))}
          </ul>
          <p style={hint}>{EQUIPMENT_INTERVAL_NOTE}</p>
          <strong>Worker courses</strong>
          <ul style={{ margin: "4px 0 8px", paddingLeft: "18px" }}>
            {COURSE_HINTS.map((c) => (
              <li key={c.item}>
                {c.item}: {c.every}
              </li>
            ))}
          </ul>
          <p style={hint}>{COURSE_NOTE}</p>
          <p style={{ ...hint, marginTop: "6px" }}>
            Sources:{" "}
            {[SOURCES.lifting, SOURCES.pressureVessels, SOURCES.safetyCourse].map((s, i) => (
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
      <Actions busy={busy} editing={Boolean(initial)} onCancel={onCancel} />
    </form>
  );
}

export function SafetyForm({ kind, ...props }: FormProps<unknown> & { kind: SafetyKind }) {
  switch (kind) {
    case "RA":
      return <RaForm {...props} initial={props.initial as RaData | undefined} />;
    case "TALK":
      return <TalkForm {...props} initial={props.initial as TalkData | undefined} />;
    case "PERMIT":
      return <PermitForm {...props} initial={props.initial as PermitData | undefined} />;
    case "INCIDENT":
      return <IncidentForm {...props} initial={props.initial as IncidentData | undefined} />;
    case "CERT":
      return <CertForm {...props} initial={props.initial as CertData | undefined} />;
  }
}
