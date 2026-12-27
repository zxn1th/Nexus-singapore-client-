import { prisma } from "../../prisma";
import { CERT_REMIND_DAYS, RA_REMIND_DAYS, defaultRaReview, incidentGuidance } from "./rules";
import {
  KIND_SINGULAR,
  PERMIT_TYPE_LABELS,
  SAFETY_KINDS,
  SCHEMAS,
  sgDate,
  sgShow,
  type CertData,
  type IncidentData,
  type PermitData,
  type RaData,
  type SafetyData,
  type SafetyKind,
  type SafetyRecordView,
  type TalkData,
} from "./types";

/**
 * The Site Safety pack registers: risk assessments, toolbox talks, permits to work, incident
 * drafts, and certificates / equipment checks. Everything stays in the workspace's own database.
 */

export const MAX_RECORDS_PER_KIND = 500;
const DAY_MS = 24 * 3600 * 1000;

export class SafetyInputError extends Error {
  /** Shown to the user as a "check your input" error by the API layer. */
  statusCode = 400;
}

interface Row {
  id: string;
  kind: string;
  title: string;
  status: string;
  dueAt: Date | null;
  occurredAt: Date | null;
  dataJson: string;
  createdAt: Date;
  updatedAt: Date;
}

function view(row: Row): SafetyRecordView {
  return {
    id: row.id,
    kind: row.kind as SafetyKind,
    title: row.title,
    status: row.status,
    dueAt: row.dueAt?.toISOString() ?? null,
    occurredAt: row.occurredAt?.toISOString() ?? null,
    data: JSON.parse(row.dataJson) as SafetyData,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Removes null values (at any depth), so a field sent as null is treated as left blank. */
function withoutNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutNulls);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== null)
        .map(([k, v]) => [k, withoutNulls(v)])
    );
  }
  return value;
}

/** Every value in a record's fields as one lower-case text (field names left out), for searching. */
function valuesText(value: unknown): string {
  if (Array.isArray(value)) return value.map(valuesText).join(" ");
  if (value && typeof value === "object") return Object.values(value as Record<string, unknown>).map(valuesText).join(" ");
  return typeof value === "string" || typeof value === "number" ? String(value).toLowerCase() : "";
}

/** Checks the fields for a register and returns them cleaned. Throws a plain message when something is wrong. */
export function parseSafetyData(kind: SafetyKind, input: unknown): SafetyData {
  const result = SCHEMAS[kind].safeParse(withoutNulls(input));
  if (!result.success) {
    const first = result.error.issues[0];
    const field = first?.path?.length ? `${first.path.join(".")}: ` : "";
    throw new SafetyInputError(`${field}${first?.message || "Some details are missing or wrong."}`);
  }
  const data = result.data as SafetyData;
  if (kind === "RA") {
    const ra = data as RaData;
    if (!ra.reviewOn) ra.reviewOn = defaultRaReview(ra.assessedOn);
  }
  if (kind === "PERMIT") {
    const p = data as PermitData;
    if (sgDate(p.validTo).getTime() <= sgDate(p.validFrom, false).getTime()) throw new SafetyInputError("The permit must end after it starts.");
  }
  return data;
}

/** The list columns (title, status, dates) worked out from a record's fields. */
export function deriveColumns(kind: SafetyKind, data: SafetyData): { title: string; status: string; dueAt: Date | null; occurredAt: Date | null } {
  switch (kind) {
    case "RA": {
      const d = data as RaData;
      return { title: d.activity, status: d.approved ? "APPROVED" : "DRAFT", dueAt: d.reviewOn ? sgDate(d.reviewOn) : null, occurredAt: sgDate(d.assessedOn, false) };
    }
    case "TALK": {
      const d = data as TalkData;
      return { title: d.topic, status: "DONE", dueAt: null, occurredAt: sgDate(d.date, false) };
    }
    case "PERMIT": {
      const d = data as PermitData;
      return { title: `${PERMIT_TYPE_LABELS[d.type]}: ${d.location}`, status: d.closed ? "CLOSED" : "ACTIVE", dueAt: sgDate(d.validTo), occurredAt: sgDate(d.validFrom, false) };
    }
    case "INCIDENT": {
      const d = data as IncidentData;
      const guidance = incidentGuidance(d);
      const due = !d.reported && guidance.reportable !== "NO" && guidance.reportBy ? sgDate(guidance.reportBy) : null;
      return { title: `${d.what.slice(0, 80)}${d.what.length > 80 ? "..." : ""}`, status: d.reported ? "REPORTED" : "DRAFT", dueAt: due, occurredAt: sgDate(d.occurredAt, false) };
    }
    case "CERT": {
      const d = data as CertData;
      return { title: `${d.name}: ${d.item}`, status: "ACTIVE", dueAt: sgDate(d.expiresOn), occurredAt: d.issuedOn ? sgDate(d.issuedOn, false) : null };
    }
  }
}

export async function getSafetySettings(workspaceId: string) {
  const s = await prisma.safetyPackSettings.findUnique({ where: { workspaceId } });
  return { enabled: Boolean(s?.enabled), siteName: s?.siteName ?? "" };
}

export async function setSafetySettings(workspaceId: string, userId: string, patch: { enabled?: boolean; siteName?: string }) {
  const siteName = patch.siteName === undefined ? undefined : patch.siteName.trim().slice(0, 120) || null;
  await prisma.safetyPackSettings.upsert({
    where: { workspaceId },
    create: { workspaceId, enabled: patch.enabled ?? true, siteName: siteName ?? null, enabledBy: userId },
    update: { ...(patch.enabled === undefined ? {} : { enabled: patch.enabled, enabledBy: userId }), ...(siteName === undefined ? {} : { siteName }) },
  });
  return getSafetySettings(workspaceId);
}

export async function createSafetyRecord(workspaceId: string, userId: string | null, kind: SafetyKind, input: unknown): Promise<SafetyRecordView> {
  const data = parseSafetyData(kind, input);
  const count = await prisma.safetyRecord.count({ where: { workspaceId, kind } });
  if (count >= MAX_RECORDS_PER_KIND) throw new SafetyInputError(`This register is full (${MAX_RECORDS_PER_KIND} records). Remove old records first.`);
  const row = await prisma.safetyRecord.create({
    data: { workspaceId, kind, ...deriveColumns(kind, data), dataJson: JSON.stringify(data), createdByUserId: userId },
  });
  // Adding the first record switches the pack on, so reminders and the brief pick it up.
  const settings = await prisma.safetyPackSettings.findUnique({ where: { workspaceId } });
  if (!settings) await prisma.safetyPackSettings.create({ data: { workspaceId, enabled: true, enabledBy: userId } });
  return view(row);
}

export async function getSafetyRecord(workspaceId: string, id: string): Promise<SafetyRecordView | null> {
  const row = await prisma.safetyRecord.findFirst({ where: { id, workspaceId } });
  return row ? view(row) : null;
}

/** Changes some fields of a record. Fields left out keep their value. */
export async function updateSafetyRecord(workspaceId: string, id: string, patch: Record<string, unknown>): Promise<SafetyRecordView> {
  const row = await prisma.safetyRecord.findFirst({ where: { id, workspaceId } });
  if (!row) throw new SafetyInputError("NEXUS can't find that record.");
  const kind = row.kind as SafetyKind;
  const old = JSON.parse(row.dataJson) as Record<string, unknown>;
  const merged: Record<string, unknown> = { ...old, ...patch }; // a null in the patch clears that field
  // A review date NEXUS filled in follows the assessment date when that moves.
  if (kind === "RA" && patch.assessedOn && patch.reviewOn === undefined && old.reviewOn === defaultRaReview(String(old.assessedOn))) delete merged.reviewOn;
  const data = parseSafetyData(kind, merged);
  const columns = deriveColumns(kind, data);
  const dueMoved = (columns.dueAt?.getTime() ?? 0) !== (row.dueAt?.getTime() ?? 0);
  const saved = await prisma.safetyRecord.update({
    where: { id },
    data: { ...columns, dataJson: JSON.stringify(data), ...(dueMoved ? { remindedStages: "" } : {}) },
  });
  return view(saved);
}

export async function deleteSafetyRecord(workspaceId: string, id: string): Promise<boolean> {
  const res = await prisma.safetyRecord.deleteMany({ where: { id, workspaceId } });
  return res.count > 0;
}

export async function listSafetyRecords(workspaceId: string, kind?: SafetyKind, limit = 200): Promise<SafetyRecordView[]> {
  const rows = await prisma.safetyRecord.findMany({
    where: { workspaceId, ...(kind ? { kind } : {}) },
    orderBy: [{ createdAt: "desc" }],
    take: Math.min(Math.max(limit, 1), MAX_RECORDS_PER_KIND),
  });
  return rows.map(view);
}

/** Finds records by id, or by words from the title (for "close the hot work permit at level 3"). */
export async function findSafetyRecords(workspaceId: string, kind: SafetyKind, query: string): Promise<SafetyRecordView[]> {
  const q = String(query || "").trim();
  if (!q) return [];
  const all = await listSafetyRecords(workspaceId, kind, MAX_RECORDS_PER_KIND);
  const byId = all.filter((r) => r.id === q);
  if (byId.length) return byId;
  const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  return all.filter((r) => {
    const hay = `${r.title.toLowerCase()} ${valuesText(r.data)}`;
    return words.every((w) => hay.includes(w));
  });
}

export type FlagLevel = "ok" | "soon" | "overdue";
export interface RecordFlag {
  level: FlagLevel;
  text: string;
}

/** What needs attention on a record right now, in a few words. */
export function flagFor(record: SafetyRecordView, now: Date): RecordFlag {
  const due = record.dueAt ? new Date(record.dueAt) : null;
  const left = due ? due.getTime() - now.getTime() : null;
  const days = left === null ? null : Math.ceil(left / DAY_MS);
  switch (record.kind) {
    case "RA":
      if (left !== null && left < 0) return { level: "overdue", text: `Review was due ${sgShow(due)}` };
      if (days !== null && days <= RA_REMIND_DAYS) return { level: "soon", text: `Review due ${sgShow(due)}` };
      return { level: "ok", text: record.status === "APPROVED" ? "Approved" : "Draft" };
    case "PERMIT":
      if (record.status === "CLOSED") return { level: "ok", text: "Closed" };
      if (left !== null && left < 0) return { level: "overdue", text: `Expired ${sgShow((record.data as PermitData).validTo)}. Close it or issue a new one.` };
      if (new Date(record.occurredAt || 0).getTime() > now.getTime()) return { level: "ok", text: `Starts ${sgShow((record.data as PermitData).validFrom)}` };
      return { level: days !== null && days <= 1 ? "soon" : "ok", text: `Valid until ${sgShow((record.data as PermitData).validTo)}` };
    case "INCIDENT": {
      if (record.status === "REPORTED") return { level: "ok", text: "Reported to MOM" };
      const guidance = incidentGuidance(record.data as IncidentData);
      if (guidance.reportable === "NO") return { level: "ok", text: "No MOM report needed" };
      if (left !== null && left < 0) return { level: "overdue", text: `${guidance.reportable === "CHECK" ? "If it must be reported, the MOM report" : "MOM report"} was due ${sgShow(due)}` };
      if (due) return { level: "soon", text: `${guidance.reportable === "CHECK" ? "If reportable, report" : "Report"} to MOM by ${sgShow(due)}` };
      return { level: "soon", text: guidance.headline };
    }
    case "CERT":
      if (left !== null && left < 0) return { level: "overdue", text: `Expired ${sgShow((record.data as CertData).expiresOn)}` };
      if (days !== null && days <= CERT_REMIND_DAYS[0]) return { level: "soon", text: `Expires ${sgShow((record.data as CertData).expiresOn)} (${days} day${days === 1 ? "" : "s"})` };
      return { level: "ok", text: `Valid until ${sgShow((record.data as CertData).expiresOn)}` };
    default:
      return { level: "ok", text: sgShow(record.occurredAt) };
  }
}

/** A record plus what needs attention on it, and the MOM guidance for incidents. */
export function withFlag(record: SafetyRecordView, now = new Date()) {
  return { ...record, flag: flagFor(record, now), guidance: record.kind === "INCIDENT" ? incidentGuidance(record.data as IncidentData) : undefined };
}
export type FlaggedSafetyRecord = ReturnType<typeof withFlag>;

export interface SafetySummary {
  enabled: boolean;
  siteName: string;
  counts: Record<SafetyKind, number>;
  /** Records that are overdue or due soon, most urgent first. */
  attention: Array<{ id: string; kind: SafetyKind; title: string; level: FlagLevel; text: string }>;
}

export async function safetySummary(workspaceId: string, now = new Date()): Promise<SafetySummary> {
  const settings = await getSafetySettings(workspaceId);
  const records = await listSafetyRecords(workspaceId, undefined, MAX_RECORDS_PER_KIND * SAFETY_KINDS.length);
  const counts = Object.fromEntries(SAFETY_KINDS.map((k) => [k, 0])) as Record<SafetyKind, number>;
  const attention: SafetySummary["attention"] = [];
  for (const r of records) {
    counts[r.kind] += 1;
    const flag = flagFor(r, now);
    if (flag.level !== "ok") attention.push({ id: r.id, kind: r.kind, title: r.title, level: flag.level, text: flag.text });
  }
  attention.sort((a, b) => (a.level === b.level ? 0 : a.level === "overdue" ? -1 : 1));
  return { ...settings, counts, attention };
}

/** One line per record that needs attention, for the daily brief. Empty when nothing is due. */
export async function safetyBriefLines(workspaceId: string, now = new Date()): Promise<string[]> {
  const settings = await getSafetySettings(workspaceId);
  if (!settings.enabled) return [];
  const { attention } = await safetySummary(workspaceId, now);
  return attention.slice(0, 12).map((a) => `${KIND_SINGULAR[a.kind]}: ${a.title}. ${a.text}`);
}
