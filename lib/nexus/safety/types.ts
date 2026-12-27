import { z } from "zod";

/**
 * Site Safety pack: the five registers and the fields each one keeps.
 * Dates are Singapore time: "YYYY-MM-DD" for a day, "YYYY-MM-DDTHH:MM" for a day and time.
 */

export const SAFETY_KINDS = ["RA", "TALK", "PERMIT", "INCIDENT", "CERT"] as const;
export type SafetyKind = (typeof SAFETY_KINDS)[number];

export const KIND_LABELS: Record<SafetyKind, string> = {
  RA: "Risk assessments",
  TALK: "Toolbox talks",
  PERMIT: "Permits to work",
  INCIDENT: "Incident drafts",
  CERT: "Certificates and equipment checks",
};

const text = (max: number) => z.string().trim().max(max);
const need = (max: number) => z.string().trim().min(1).max(max);
/** True for a date that exists on the calendar (not 2026-02-30) with a real time of day. */
function isRealDate(value: string): boolean {
  const [datePart, timePart] = value.split("T");
  const [y, m, d] = datePart.split("-").map(Number);
  const at = new Date(Date.UTC(y, m - 1, d));
  if (at.getUTCFullYear() !== y || at.getUTCMonth() !== m - 1 || at.getUTCDate() !== d) return false;
  if (!timePart) return true;
  const [hh, mm] = timePart.split(":").map(Number);
  return hh < 24 && mm < 60;
}
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-31").refine(isRealDate, "That date does not exist");
const dayTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/, "Use a date like 2026-12-31 or 2026-12-31T14:30")
  .refine(isRealDate, "That date or time does not exist");
/** A blank box means "not known", never zero. */
const blankToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);
const score = z.coerce.number().int().min(1).max(5);
const optionalScore = z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(5).optional());
const optionalDays = z.preprocess(blankToUndefined, z.coerce.number().int().min(0).max(3650).optional());

export const RaRowSchema = z.object({
  step: need(200), // the work step, e.g. "Erect scaffold"
  hazard: need(300),
  harm: text(300).default(""), // what could happen, e.g. "Fall from height"
  controls: text(600).default(""), // controls already in place
  severity: score,
  likelihood: score,
  moreControls: text(600).default(""), // extra controls to bring the risk down
  residualSeverity: optionalScore,
  residualLikelihood: optionalScore,
  owner: text(80).default(""), // who makes sure the extra controls happen
  dueDate: day.optional(),
});
export type RaRow = z.infer<typeof RaRowSchema>;

export const RaSchema = z.object({
  activity: need(200),
  location: text(200).default(""),
  assessedBy: text(200).default(""), // the RA team, in the user's words
  assessedOn: day,
  reviewOn: day.optional(), // filled from the review interval when left out
  approved: z.boolean().default(false),
  approvedBy: text(120).default(""),
  rows: z.array(RaRowSchema).min(1).max(60),
});
export type RaData = z.infer<typeof RaSchema>;

export const TalkSchema = z.object({
  date: day,
  topic: need(200),
  points: z.array(need(300)).min(1).max(20),
  attendees: z.array(need(80)).max(200).default([]),
  conductedBy: text(120).default(""),
  location: text(200).default(""),
  notes: text(1000).default(""),
});
export type TalkData = z.infer<typeof TalkSchema>;

export const PERMIT_TYPES = ["HOT_WORK", "CONFINED_SPACE", "WORK_AT_HEIGHT", "LIFTING", "EXCAVATION", "DEMOLITION", "OTHER"] as const;
export type PermitType = (typeof PERMIT_TYPES)[number];
export const PERMIT_TYPE_LABELS: Record<PermitType, string> = {
  HOT_WORK: "Hot work",
  CONFINED_SPACE: "Confined space entry",
  WORK_AT_HEIGHT: "Work at height",
  LIFTING: "Lifting operation",
  EXCAVATION: "Excavation",
  DEMOLITION: "Demolition",
  OTHER: "Other high-risk work",
};

export const PermitSchema = z.object({
  type: z.enum(PERMIT_TYPES),
  permitNo: text(60).default(""),
  location: need(200),
  description: need(600),
  contractor: text(120).default(""),
  supervisor: text(120).default(""),
  approvedBy: text(120).default(""),
  validFrom: dayTime,
  validTo: dayTime,
  closed: z.boolean().default(false),
  closedNote: text(300).default(""),
});
export type PermitData = z.infer<typeof PermitSchema>;

export const INCIDENT_TYPES = ["DEATH", "INJURY", "DANGEROUS_OCCURRENCE", "OCCUPATIONAL_DISEASE", "NEAR_MISS"] as const;
export type IncidentType = (typeof INCIDENT_TYPES)[number];
export const INCIDENT_TYPE_LABELS: Record<IncidentType, string> = {
  DEATH: "Work-related death",
  INJURY: "Injury",
  DANGEROUS_OCCURRENCE: "Dangerous occurrence (no one hurt)",
  OCCUPATIONAL_DISEASE: "Occupational disease",
  NEAR_MISS: "Near miss",
};

export const IncidentSchema = z.object({
  type: z.enum(INCIDENT_TYPES),
  occurredAt: dayTime,
  location: need(200),
  what: need(2000), // what happened, in plain words
  persons: z.array(z.object({ name: need(120), role: text(120).default(""), injury: text(300).default("") })).max(30).default([]),
  mcDays: optionalDays, // days of medical leave given, if known
  lightDutyDays: optionalDays,
  hospitalised24h: z.boolean().optional(), // warded for at least 24 hours
  diagnosedOn: day.optional(), // occupational disease: date of diagnosis
  immediateActions: text(1000).default(""),
  witnesses: text(600).default(""),
  reported: z.boolean().default(false), // the user filed it with MOM themselves
  reportRef: text(80).default(""),
});
export type IncidentData = z.infer<typeof IncidentSchema>;

export const CertSchema = z.object({
  subject: z.enum(["WORKER", "EQUIPMENT"]),
  name: need(120), // worker name, or equipment name / ID
  item: need(200), // course name, or the check (e.g. "Lifting machine examination")
  number: text(80).default(""),
  issuedOn: day.optional(),
  expiresOn: day,
  notes: text(300).default(""),
});
export type CertData = z.infer<typeof CertSchema>;

export const KIND_SINGULAR: Record<SafetyKind, string> = {
  RA: "Risk assessment",
  TALK: "Toolbox talk",
  PERMIT: "Permit to work",
  INCIDENT: "Incident",
  CERT: "Certificate or check",
};

export const SCHEMAS = { RA: RaSchema, TALK: TalkSchema, PERMIT: PermitSchema, INCIDENT: IncidentSchema, CERT: CertSchema } as const;

export type SafetyData = RaData | TalkData | PermitData | IncidentData | CertData;

export interface SafetyRecordView {
  id: string;
  kind: SafetyKind;
  title: string;
  status: string;
  dueAt: string | null;
  occurredAt: string | null;
  data: SafetyData;
  createdAt: string;
  updatedAt: string;
}

export function isSafetyKind(value: unknown): value is SafetyKind {
  return typeof value === "string" && (SAFETY_KINDS as readonly string[]).includes(value);
}

/** A Singapore-time date string as a real moment. A plain day counts as the end of that day. */
export function sgDate(value: string, endOfDay = true): Date {
  const hasTime = value.includes("T");
  return new Date(`${hasTime ? value : `${value}T${endOfDay ? "23:59" : "00:00"}`}:00+08:00`);
}

/** "YYYY-MM-DD" in Singapore for a moment. */
export function sgDay(at: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/** "12 Nov 2026" or "12 Nov 2026, 2:30 pm" in Singapore, for people to read. */
export function sgShow(value: string | Date | null | undefined): string {
  if (!value) return "";
  const withTime = typeof value === "string" ? value.includes("T") && !value.endsWith("Z") : false;
  const at = typeof value === "string" ? (/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(value) ? sgDate(value, false) : new Date(value)) : value;
  if (Number.isNaN(at.getTime())) return "";
  const date = new Intl.DateTimeFormat("en-SG", { timeZone: "Asia/Singapore", day: "numeric", month: "short", year: "numeric" }).format(at);
  if (!withTime) return date;
  const time = new Intl.DateTimeFormat("en-SG", { timeZone: "Asia/Singapore", hour: "numeric", minute: "2-digit", hour12: true }).format(at);
  return `${date}, ${time}`;
}

/** Adds whole days to a "YYYY-MM-DD" day. */
export function addDays(dayText: string, days: number): string {
  const at = new Date(`${dayText}T12:00:00+08:00`);
  at.setUTCDate(at.getUTCDate() + days);
  return sgDay(at);
}
