import { z } from "zod";
import {
  NexusConnector,
  ConnectorToolDefinition,
  ConnectorExecutionContext,
  ConnectorToolResult,
  ConnectorConnectionTestResult,
  LOCAL_APPROVAL_CONNECTION,
} from "../../core/types";
import { prisma } from "../../../../prisma";
import { parseSafetyData } from "../../../safety/registers";
import {
  SafetyInputError,
  createSafetyRecord,
  findSafetyRecords,
  flagFor,
  listSafetyRecords,
  safetySummary,
  updateSafetyRecord,
} from "../../../safety/registers";
import { DISCLAIMER, RA_REVIEW_NOTE, incidentGuidance, riskBand, riskScore } from "../../../safety/rules";
import { talkWhatsApp } from "../../../safety/export";
import {
  CertSchema,
  INCIDENT_TYPES,
  IncidentSchema,
  KIND_LABELS,
  PERMIT_TYPES,
  PermitSchema,
  RaRowSchema,
  SAFETY_KINDS,
  TalkSchema,
  sgDay,
  sgShow,
  type IncidentData,
  type RaData,
  type SafetyKind,
  type SafetyRecordView,
} from "../../../safety/types";
import { errorMessage } from "@/lib/error-message";

/**
 * Site Safety pack: risk assessments, toolbox talks, permits to work, incident drafts, and
 * certificate / equipment check expiry, kept in the workspace. NEXUS drafts and reminds; the
 * user's WSH officer checks, and the user files any MOM report themselves.
 */

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Date as YYYY-MM-DD (Singapore)");
const dayTime = z.string().regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/).describe("Date and time as YYYY-MM-DDTHH:MM (Singapore, 24-hour)");
const recordRef = z.string().min(1).max(200).describe("The record id, or words from its title");
const kindEnum = z.enum(SAFETY_KINDS).describe("RA = risk assessment, TALK = toolbox talk, PERMIT = permit to work, INCIDENT = incident draft, CERT = certificate or equipment check");

function brief(record: SafetyRecordView, now: Date) {
  return { id: record.id, register: KIND_LABELS[record.kind], title: record.title, status: flagFor(record, now).text };
}

/** Puts an incident action in NEXUS > Approvals. It runs through executeApproved once the user approves. */
async function queueApproval(context: ConnectorExecutionContext, toolKey: string, toolName: string, summary: string, input: unknown) {
  return prisma.pendingAction.create({
    data: {
      workspaceId: context.workspaceId,
      requestedByUserId: context.userId,
      connectionId: LOCAL_APPROVAL_CONNECTION,
      connectorKey: "site_safety",
      toolKey,
      toolName,
      summary: summary.slice(0, 500),
      inputJson: JSON.stringify(input),
      commandId: context.commandId,
      agentDeploymentId: context.agentDeploymentId,
      expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
    },
  });
}

export class SiteSafetyConnector implements NexusConnector {
  readonly key = "site_safety";
  readonly name = "Site Safety Pack";
  readonly category = "PRODUCTIVITY" as const;
  readonly description =
    "Safety paperwork for small contractors in Singapore: risk assessments with a 5 x 5 risk score, toolbox talk records, a permit-to-work tracker, incident drafts with the MOM reporting date, and expiry reminders for worker certificates and lifting equipment checks. Exports to Word and Excel. Drafts only: check with your WSH officer.";
  readonly authType = "NO_AUTH" as const;
  readonly status = "ACTIVE" as const;
  readonly supportsWebhooks = false;
  readonly iconKey = "shield";

  async testConnection(): Promise<ConnectorConnectionTestResult> {
    return { success: true, status: "CONNECTED", accountIdentifier: "Site Safety registers (kept in this workspace)", latencyMs: 0, message: DISCLAIMER };
  }

  listTools(): ConnectorToolDefinition[] {
    const base = { actionClass: "READ_EXTERNAL" as const, riskLevel: "LOW" as const, requiredScopes: [] };
    return [
      {
        ...base,
        key: "safety.ra_create",
        name: "Create a Risk Assessment",
        description:
          "Save a risk assessment for one work activity. Break the work into steps; for each step give the hazard, the possible harm, the controls in place, severity 1-5 (1 negligible, 2 first aid only, 3 needs medical treatment, 4 serious injury, 5 death) and likelihood 1-5 (1 rare, 2 remote, 3 occasional, 4 frequent, 5 almost certain) WITH the controls in place. If the score (severity x likelihood) is 4 or more, add moreControls and the residual severity and likelihood after them. Prefer removing the hazard, then safer substitutes, engineering controls, procedures, and PPE last. Write in short, simple English. This is a draft for the user's WSH officer to check.",
        inputSchema: z.object({
          activity: z.string().min(1).max(200).describe("The work activity, e.g. 'Erecting tubular scaffold'"),
          location: z.string().max(200).optional(),
          assessedBy: z.string().max(200).optional().describe("Names of the RA team, if the user gave them"),
          assessedOn: day.optional().describe("Defaults to today"),
          rows: z.array(RaRowSchema).min(1).max(60),
        }),
      },
      {
        ...base,
        key: "safety.talk_log",
        name: "Log a Toolbox Talk",
        description: "Save a toolbox talk record: date, topic, the points covered, who attended. Returns a short text version ready to paste into WhatsApp. If the user only gives a topic, write 4 to 6 short, practical talking points for it.",
        inputSchema: TalkSchema.partial({ date: true }).extend({ date: day.optional().describe("Defaults to today") }),
      },
      {
        ...base,
        key: "safety.permit_add",
        name: "Add a Permit to Work",
        description: `Add a permit to the tracker. Types: ${PERMIT_TYPES.join(", ")}. NEXUS reminds the user before it ends and when it has ended but is still open. NEXUS does not decide whether a permit is needed.`,
        inputSchema: PermitSchema.omit({ closed: true, closedNote: true }).extend({ validFrom: dayTime, validTo: dayTime }),
      },
      {
        ...base,
        key: "safety.incident_draft",
        name: "Draft an Incident Report",
        description: `Prepare an incident report and get the MOM reporting guidance and date. It is saved only after the user presses Approve. Types: ${INCIDENT_TYPES.join(", ")}. Ask for medical leave (MC) days or light duty if the user has not said. NEXUS never files with MOM; the user files on MOM's WSH Incident Reporting eService.`,
        inputSchema: IncidentSchema.omit({ reported: true, reportRef: true }).extend({ occurredAt: dayTime }),
      },
      {
        ...base,
        key: "safety.cert_add",
        name: "Track a Certificate or Equipment Check",
        description: "Track when a worker's course certificate or an equipment examination expires. NEXUS reminds 30 and 7 days before. Only use an expiry date the user gave or one printed on the certificate; never guess one.",
        inputSchema: CertSchema,
      },
      {
        ...base,
        key: "safety.list",
        name: "List Safety Records",
        description: "List the records in one register (or all), newest first, with what needs attention on each.",
        inputSchema: z.object({ kind: kindEnum.optional(), limit: z.number().int().min(1).max(100).optional() }),
      },
      {
        ...base,
        key: "safety.due",
        name: "What Safety Items Are Due",
        description: "Everything that is overdue or due soon: permits ending, certificates and equipment checks expiring, risk assessments due for review, MOM reports due.",
        inputSchema: z.object({}),
      },
      {
        ...base,
        key: "safety.update",
        name: "Update a Safety Record",
        description:
          "Change fields on a record: close a permit ({closed: true, closedNote}), mark an incident as reported ({reported: true, reportRef}) or add its MC days ({mcDays}), approve a risk assessment ({approved: true, approvedBy}), or change a date such as {expiresOn} or {validTo}. Only make the change the user asked for. Records cannot be deleted here; the user deletes them on the Site Safety page.",
        inputSchema: z.object({ kind: kindEnum, record: recordRef, changes: z.record(z.string(), z.any()).describe("Only the fields to change") }),
      },
    ];
  }

  /** Runs an incident action the user approved (queued by safety.incident_draft or safety.update). */
  async executeApproved(toolKey: string, context: ConnectorExecutionContext, input: Record<string, unknown>): Promise<ConnectorToolResult> {
    const fetchedAt = new Date().toISOString();
    const where = `Open Site Safety in NEXUS (/app/w/${context.workspaceId}/safety) to edit it or download it as Word.`;
    try {
      if (toolKey === "safety.incident_save") {
        const record = await createSafetyRecord(context.workspaceId, context.userId, "INCIDENT", input);
        return { success: true, status: "SUCCESS", data: { id: record.id, title: record.title, message: `Incident report saved. NEXUS has not sent anything to MOM. ${where}` }, fetchedAt, isLive: true };
      }
      if (toolKey === "safety.incident_change") {
        const record = await updateSafetyRecord(context.workspaceId, String(input.id || ""), (input.changes || {}) as Record<string, unknown>);
        return { success: true, status: "SUCCESS", data: { id: record.id, title: record.title, message: `Incident report updated. ${where}` }, fetchedAt, isLive: true };
      }
      return { success: false, status: "FAILED", error: { code: "UNKNOWN_TOOL", message: `${toolKey} cannot be approved here.`, recoverable: false }, fetchedAt, isLive: false };
    } catch (err) {
      return { success: false, status: "FAILED", error: { code: "SAFETY_SAVE_FAILED", message: errorMessage(err, "The incident report could not be saved."), recoverable: true }, fetchedAt, isLive: false };
    }
  }

  async executeTool(toolKey: string, context: ConnectorExecutionContext, input: Record<string, unknown>): Promise<ConnectorToolResult> {
    const fetchedAt = new Date().toISOString();
    const now = new Date();
    const ws = context.workspaceId;
    const where = `Open Site Safety in NEXUS (/app/w/${ws}/safety) to edit it or download it as Word or Excel.`;
    const ok = (data: Record<string, unknown>): ConnectorToolResult => ({ success: true, status: "SUCCESS", data: { ...data, note: DISCLAIMER }, fetchedAt, isLive: true });
    const fail = (code: string, message: string): ConnectorToolResult => ({ success: false, status: "FAILED", error: { code, message, recoverable: true }, fetchedAt, isLive: false });
    const one = async (kind: SafetyKind, ref: string): Promise<SafetyRecordView | ConnectorToolResult> => {
      const found = await findSafetyRecords(ws, kind, ref);
      if (found.length === 0) return fail("NOT_FOUND", `NEXUS found no ${KIND_LABELS[kind].toLowerCase()} record matching "${ref}".`);
      if (found.length > 1) return fail("AMBIGUOUS", `More than one record matches "${ref}": ${found.slice(0, 5).map((r) => r.title).join("; ")}. Say which one.`);
      return found[0];
    };
    try {
      switch (toolKey) {
        case "safety.ra_create": {
          const record = await createSafetyRecord(ws, context.userId, "RA", { ...input, assessedOn: input.assessedOn || sgDay(now) });
          const d = record.data as RaData;
          const scores = d.rows.map((r) => riskScore(r.severity, r.likelihood));
          const high = d.rows.filter((r) => riskBand(riskScore(r.residualSeverity ?? r.severity, r.residualLikelihood ?? r.likelihood)).band === "HIGH");
          return ok({
            id: record.id,
            activity: d.activity,
            steps: d.rows.length,
            highestScore: Math.max(...scores),
            stillHighAfterControls: high.map((r) => r.hazard),
            reviewBy: sgShow(d.reviewOn),
            reviewRule: RA_REVIEW_NOTE,
            message: `Saved as a draft risk assessment. ${high.length ? "Some risks are still High after controls: work must not start until they are brought down. " : ""}${where}`,
          });
        }
        case "safety.talk_log": {
          const record = await createSafetyRecord(ws, context.userId, "TALK", { ...input, date: input.date || sgDay(now) });
          return ok({ id: record.id, title: record.title, whatsappText: talkWhatsApp(record), message: `Saved. ${where}` });
        }
        case "safety.permit_add": {
          const record = await createSafetyRecord(ws, context.userId, "PERMIT", input);
          return ok({ ...brief(record, now), message: `Permit added. NEXUS will remind you before it ends. ${where}` });
        }
        case "safety.incident_draft": {
          // The user approves every incident report before NEXUS saves it.
          const data = parseSafetyData("INCIDENT", input) as IncidentData;
          const g = incidentGuidance(data);
          const reportBy = g.reportBy && g.reportable !== "NO" ? sgShow(g.reportBy) : null;
          const what = data.what.length > 120 ? `${data.what.slice(0, 117)}...` : data.what;
          const action = await queueApproval(context, "safety.incident_save", "Save incident report", `Save incident report: ${what} (${data.location}, ${sgShow(data.occurredAt)}). MOM report: ${g.reportable === "YES" ? "required" : g.reportable === "CHECK" ? "check" : "not required"}${reportBy ? `, by ${reportBy}` : ""}.`, data);
          return ok({
            pendingActionId: action.id,
            saved: false,
            momReport: g.reportable === "YES" ? "Required" : g.reportable === "CHECK" ? "Check" : "Not required",
            headline: g.headline,
            guidance: g.lines,
            reportBy,
            sources: g.sources,
            message: "Nothing is saved yet. The incident report is waiting for the user's Approve in NEXUS > Approvals (or the Approve button on Telegram). NEXUS has not sent anything to MOM. Tell the user to approve it; do not say it was saved.",
          });
        }
        case "safety.cert_add": {
          const record = await createSafetyRecord(ws, context.userId, "CERT", input);
          return ok({ ...brief(record, now), message: `Tracked. NEXUS reminds you 30 and 7 days before it expires. ${where}` });
        }
        case "safety.list": {
          const kind = input?.kind as SafetyKind | undefined;
          const records = await listSafetyRecords(ws, kind, Number(input?.limit) || 30);
          return ok({ register: kind ? KIND_LABELS[kind] : "All registers", count: records.length, records: records.map((r) => brief(r, now)), message: records.length ? where : "Nothing recorded yet." });
        }
        case "safety.due": {
          const summary = await safetySummary(ws, now);
          return ok({
            counts: Object.fromEntries(SAFETY_KINDS.map((k) => [KIND_LABELS[k], summary.counts[k]])),
            needsAttention: summary.attention.map((a) => ({ id: a.id, register: KIND_LABELS[a.kind], title: a.title, overdue: a.level === "overdue", what: a.text })),
            message: summary.attention.length ? where : "Nothing is overdue or due soon.",
          });
        }
        case "safety.update": {
          const found = await one(input.kind as SafetyKind, String(input.record || ""));
          if ("success" in found) return found;
          const changes = input.changes && typeof input.changes === "object" ? (input.changes as Record<string, unknown>) : {};
          if (Object.keys(changes).length === 0) return fail("NOTHING_TO_CHANGE", "Say what to change on the record.");
          if (found.kind === "INCIDENT") {
            // Changes to an incident report (for example marking it reported, which stops the MOM reminders) need the user's approval.
            parseSafetyData("INCIDENT", { ...(found.data as object), ...changes });
            const list = Object.entries(changes).map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`).join(", ").slice(0, 200);
            const action = await queueApproval(context, "safety.incident_change", "Change incident report", `Change incident report "${found.title}": ${list}`, { id: found.id, changes });
            return ok({
              pendingActionId: action.id,
              saved: false,
              message: "Nothing is changed yet. This change is waiting for the user's Approve in NEXUS > Approvals (or on Telegram). Do not say it was done.",
            });
          }
          const record = await updateSafetyRecord(ws, found.id, changes);
          return ok({ ...brief(record, now), message: `Updated. ${where}` });
        }
        default:
          return fail("UNKNOWN_TOOL", `Tool ${toolKey} is not supported by ${this.name}.`);
      }
    } catch (err) {
      if (err instanceof SafetyInputError) return fail("INVALID_INPUT", errorMessage(err, ""));
      return fail("SAFETY_TOOL_FAILED", errorMessage(err, "The safety record could not be saved."));
    }
  }
}
