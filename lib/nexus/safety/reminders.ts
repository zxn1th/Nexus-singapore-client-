import { prisma } from "../../prisma";
import { CERT_REMIND_DAYS, INCIDENT_REMIND_DAYS, PERMIT_REMIND_HOURS, RA_REMIND_DAYS, incidentGuidance } from "./rules";
import { sgShow, type IncidentData, type SafetyKind } from "./types";

/**
 * Site Safety reminders for Telegram: certificates and equipment checks 30 and 7 days before
 * they expire, permits close to their end time, risk assessment reviews, and MOM report dates.
 * Each reminder stage is sent once per record, and is only marked as sent after it was delivered.
 */

const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;

interface Stage {
  /** The name stored once this reminder has gone out. */
  key: string;
  /** The reminder is due once this much time (or less) is left before the due moment. */
  leftMs: number;
  /** `unsure` is true when the rule only applies if a detail turns out a certain way. */
  text: (title: string, due: Date, unsure: boolean) => string;
}

const STAGES: Record<Exclude<SafetyKind, "TALK">, Stage[]> = {
  CERT: [
    ...CERT_REMIND_DAYS.map((d) => ({ key: String(d), leftMs: d * DAY_MS, text: (t: string, due: Date) => `${t} expires on ${sgShow(due)}.` })),
    { key: "0", leftMs: 0, text: (t, due) => `${t} expired on ${sgShow(due)}.` },
  ],
  PERMIT: [
    { key: "soon", leftMs: PERMIT_REMIND_HOURS * HOUR_MS, text: (t, due) => `Permit "${t}" ends at ${timeOf(due)}. Close it or extend it.` },
    { key: "0", leftMs: 0, text: (t, due) => `Permit "${t}" ended at ${timeOf(due)} and is still open. Stop the work or issue a new permit.` },
  ],
  RA: [
    { key: String(RA_REMIND_DAYS), leftMs: RA_REMIND_DAYS * DAY_MS, text: (t, due) => `Risk assessment "${t}" is due for review by ${sgShow(due)}.` },
    { key: "0", leftMs: 0, text: (t, due) => `Risk assessment "${t}" was due for review on ${sgShow(due)}.` },
  ],
  INCIDENT: [
    {
      key: String(INCIDENT_REMIND_DAYS),
      leftMs: INCIDENT_REMIND_DAYS * DAY_MS,
      text: (t, due, unsure) => `Incident "${t}": ${unsure ? "if it must be reported, the MOM report" : "the MOM report"} is due by ${sgShow(due)}.`,
    },
    { key: "0", leftMs: 0, text: (t, due, unsure) => `Incident "${t}": ${unsure ? "if it must be reported, the MOM report" : "the MOM report"} was due on ${sgShow(due)}.` },
  ],
};

function timeOf(at: Date): string {
  return new Intl.DateTimeFormat("en-SG", { timeZone: "Asia/Singapore", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(at);
}

/** Records that no longer need reminders: closed permits, reported incidents. */
const SETTLED = new Set(["CLOSED", "REPORTED"]);

export interface PendingSafetyReminder {
  text: string;
  /** Marks these reminders as sent. Call it only after the message was delivered. */
  markSent: () => Promise<void>;
}

/**
 * The reminder due right now for a workspace, or null. Nothing is marked as sent until
 * `markSent` is called, so a failed delivery is tried again next time.
 */
export async function pendingSafetyReminder(workspaceId: string, now = new Date()): Promise<PendingSafetyReminder | null> {
  const settings = await prisma.safetyPackSettings.findUnique({ where: { workspaceId } });
  if (!settings?.enabled) return null;
  const rows = await prisma.safetyRecord.findMany({
    where: { workspaceId, dueAt: { not: null }, kind: { in: Object.keys(STAGES) } },
    orderBy: { dueAt: "asc" },
    take: 2000,
  });
  const lines: string[] = [];
  const marks: Array<{ id: string; stages: string }> = [];
  for (const row of rows) {
    if (!row.dueAt || SETTLED.has(row.status)) continue;
    const stages = STAGES[row.kind as Exclude<SafetyKind, "TALK">];
    const left = row.dueAt.getTime() - now.getTime();
    const reached = stages.filter((s) => left <= s.leftMs);
    if (reached.length === 0) continue;
    const sent = new Set(row.remindedStages.split(",").filter(Boolean));
    if (reached.every((s) => sent.has(s.key))) continue;
    const unsure = row.kind === "INCIDENT" && incidentGuidance(JSON.parse(row.dataJson) as IncidentData).reportable === "CHECK";
    // The last reached stage is the most urgent one; earlier ones are marked sent with it.
    lines.push(reached[reached.length - 1].text(row.title, row.dueAt, unsure));
    for (const s of reached) sent.add(s.key);
    marks.push({ id: row.id, stages: [...sent].join(",") });
  }
  if (lines.length === 0) return null;
  const shown = lines.slice(0, 15);
  const more = lines.length - shown.length;
  return {
    text: `Site safety\n${shown.map((l) => `• ${l}`).join("\n")}${more > 0 ? `\n…and ${more} more in NEXUS.` : ""}`,
    markSent: async () => {
      for (const m of marks) await prisma.safetyRecord.update({ where: { id: m.id }, data: { remindedStages: m.stages } });
    },
  };
}

/** The reminder text due right now, marked as sent straight away. For callers that deliver it themselves. */
export async function dueSafetyReminder(workspaceId: string, now = new Date()): Promise<string | null> {
  const pending = await pendingSafetyReminder(workspaceId, now);
  if (!pending) return null;
  await pending.markSent();
  return pending.text;
}
