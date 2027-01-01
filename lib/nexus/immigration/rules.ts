import { expired, singaporeDay } from "./dates";
import { profileSchema } from "./profile";
import type { Prisma } from "@prisma/client";
import type {
  CaseSummary,
  ChecklistInput,
  ChecklistItem,
  CaseDetail,
  Finding,
  Reminder,
  Assignment,
  CaseDocument,
} from "./types";
import type { Actor } from "./policy";
import { canPrepare, canReview, caseOrigin } from "./policy";
import { caseTemplate, kskConsultant, kskFields, kskResponseFor } from "./ksk";

import { activeKskFields } from "./ksk-template";
import { coverLetter } from "./cover-letter";
import { jobLabels, type WorkflowKind } from "./workflow-jobs";

export function packMatchesOrigin(snapshot: Prisma.JsonValue): boolean {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return false;
  const { documents, manifestVersion } = snapshot;
  if (manifestVersion !== 2) return false;
  const origin = caseOrigin();
  return Array.isArray(documents) && documents.length > 0 && documents.every((doc) =>
    doc && typeof doc === "object" && !Array.isArray(doc) &&
    typeof doc.original === "string" && URL.parse(doc.original)?.origin === origin
  );
}

export function sampleList(): ChecklistInput[] {
  return ["Passport", "Employment letter", "Payslip"].map((label) => ({
    label,
    required: true,
    applicable: true,
    category: "SUPPORTING",
    source: "Illustrative consultancy checklist",
    checkedAt: new Date().toISOString().slice(0, 10),
  }));
}
export const loadCase = {
  assignments: {
    include: {
      member: {
        include: { user: { select: { displayName: true, username: true } } },
      },
    },
  },
  items: {
    orderBy: { position: "asc" },
    include: {
      documents: { orderBy: { version: "desc" } },
      uploads: { where: { status: { in: ["PENDING", "FAILED"] } } },
    },
  },
  findings: true,
} satisfies Prisma.ImmigrationCaseInclude;
// Listing and polling must not materialize original pages or extracted facts from every case.
export const loadSummary = {
  ...loadCase,
  items: {
    ...loadCase.items,
    include: {
      ...loadCase.items.include,
      documents: { select: { id: true, verifiedAt: true, expiresOn: true } },
    },
  },
  findings: { select: { resolvedAt: true, sources: true } },
  reviewApprovals: { where: { revokedAt: null }, select: { revision: true }, take: 3 },
} satisfies Prisma.ImmigrationCaseInclude;
type ListData = Prisma.ImmigrationCaseGetPayload<{
  include: typeof loadSummary;
}>;
export const loadDetail = {
  ...loadCase,
  reviewApprovals: loadSummary.reviewApprovals,
  grants: { orderBy: { createdAt: "desc" } },
  reminders: {
    orderBy: { createdAt: "desc" },
    include: { receipts: { where: { status: "TEST_INBOX" } } },
  },
  events: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] },
  exports: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1, include: { approval: true } },
  workflowJobs: { orderBy: { dueAt: "asc" }, where: { status: { in: ["PENDING", "RUNNING", "FAILED"] } }, take: 12 },
} satisfies Prisma.ImmigrationCaseInclude;
export type RecordData = Prisma.ImmigrationCaseGetPayload<{
  include: typeof loadCase;
}>;
type Full = Prisma.ImmigrationCaseGetPayload<{ include: typeof loadDetail }>;
export const currentItems = <T extends ListData["items"][number]>(c: {
  items: T[];
  checklistVersion: number;
}) => c.items.filter((item) => item.checklistVersion === c.checklistVersion);
export const outstanding = (c: Pick<ListData, "items" | "checklistVersion">) =>
  currentItems(c).filter(
    (i) => i.required && i.applicable && !i.currentId && !i.uploads.length,
  );
export const isAffected = (c: Pick<ListData, "findings">, id: string) =>
  c.findings.some(
    (f) =>
      !f.resolvedAt &&
      (f.sources as Finding["sources"]).some((s) => s.documentId === id),
  );
function actorName(c: Pick<ListData, "assignments">, id: string) {
  const user = c.assignments.find((a) => a.userId === id)?.member.user;
  return (
    user?.displayName ||
    user?.username ||
    (
      {
        system: "Nexus",
        applicant: "Applicant",
        provider: "Provider",
      } as Record<string, string>
    )[id] ||
    "Former assignee"
  );
}
function state(
  c: Pick<ListData, "findings">,
  item: ListData["items"][number],
): ChecklistItem["status"] {
  const doc = item.documents.find((d) => d.id === item.currentId);
  if (item.uploads.length || expired(doc?.expiresOn) || (doc && isAffected(c, doc.id)))
    return "Needs review";
  if (!doc) return "Missing";
  return doc.verifiedAt ? "Verified" : "Received";
}
type SummaryData = Omit<ListData, "reviewApprovals"> & { reviewApprovals?: ListData["reviewApprovals"]; reminders?: { status: string; createdAt: Date }[] };
function followUp(c: SummaryData): string | null {
  const last = c.reminders?.[0];
  if (last?.status === "DRAFT") return "Review reminder draft";
  if (last?.status === "UNKNOWN" || last?.status === "FAILED") return "Check delivery";
  if (last && ["DISPATCHING", "APPROVED"].includes(last.status)) return null;
  if (c.followUpAt) return singaporeDay(c.followUpAt.getTime()) <= singaporeDay() ? "Scheduled today or overdue" : null;
  if (last && ["ACCEPTED", "SENT", "DELIVERED"].includes(last.status)
      && singaporeDay(last.createdAt.getTime()) === singaporeDay()) return null;
  return "Outstanding documents";
}

export function summary(c: SummaryData): CaseSummary {
  const items = currentItems(c).filter((i) => i.applicable);
  const required = items.filter((i) => i.required);
  const verified = required.filter((i) => state(c, i) === "Verified").length;
  const missingItems = outstanding(c).map(i => i.label);
  const missing = missingItems.length;
  const expiredItems = items.filter(i => expired(i.documents.find(d => d.id === i.currentId)?.expiresOn)).map(i => i.label);
  const confirmed = !!c.confirmedAt;
  const kskConfirmed = !!c.kskVersion && !!kskResponseFor(c.kskResponse, items);
  const blocked =
    c.findings.some((f) => !f.resolvedAt) ||
    expiredItems.length > 0 || items.some((i) => i.uploads.length);
  const ready =
    confirmed &&
    required.length > 0 &&
    verified === required.length &&
    !blocked && (!c.kskVersion || kskConfirmed);
  const needsReview =
    !ready &&
    (!confirmed || blocked || required.some((i) => state(c, i) === "Received"));
  const approved = !!c.reviewApprovals?.some(approval => approval.revision === c.revision);
  const approvalPending = (!approved && ready) || c.reminders?.[0]?.status === "DRAFT";
  const nextAction = !confirmed
    ? "Confirm checklist"
    : expiredItems.length ? "Request a current document"
    : blocked
      ? "Review flagged documents"
      : missing
        ? c.reminders?.[0]?.status === "DRAFT" ? "Approve reminder draft" : "Collect outstanding files"
        : c.kskVersion && !kskConfirmed && items.every(item => !item.required || item.currentId)
          ? "Await client confirmation"
        : ready
          ? approved ? "Download approved pack" : "Review and approve pack"
          : "Verify received documents";
  return {
    id: c.id,
    reference: c.reference,
    applicant: c.applicant,
    owner: actorName(c, c.ownerId),
    ownerId: c.ownerId,
    revision: c.revision,
    confirmed,
    verified,
    required: required.length,
    missing,
    missingItems,
    expiredItems,
    profileReceived: c.kskVersion ? kskConfirmed : !!c.intakeProfile,
    followUpAt: c.followUpAt?.toISOString() ?? null,
    followUp: confirmed && missing ? followUp(c) : null,
    needsReview,
    ready,
    approvalPending,
    nextAction,
    updatedAt: c.updatedAt.toISOString(),
  };
}
export function detail(c: Full, a: Actor): CaseDetail {
  const role = c.assignments.find((x) => x.userId === a.userId)!.role;
  const base = summary(c);
  const items = currentItems(c);
  const pack = c.exports[0];
  const draftPackId = canReview(role) && base.ready && pack?.revision === c.revision && packMatchesOrigin(pack.manifest) ? pack.id : null;
  const approval = draftPackId && pack.approval && !pack.approval.revokedAt &&
    pack.approval.revision === c.revision && c.assignments.some(assignment =>
      assignment.userId === pack.approval?.approvedBy && canReview(assignment.role) && assignment.member.status === "ACTIVE")
    ? pack.approval : null;
  const consultantId = c.consultantId ?? (c.kskVersion ? kskConsultant : null);
  const canSignOff = !!draftPackId && (!consultantId || a.userId === consultantId) && !approval;
  const response = c.kskVersion ? kskResponseFor(c.kskResponse, items) : null;
  const template = caseTemplate(c.kskTemplate, c.kskVersion);
  return {
    ...base,
    profile: c.intakeProfile ? profileSchema.parse(c.intakeProfile) : null,
    channel: c.channel as CaseDetail["channel"],
    contact: c.contact,
    checklistVersion: c.checklistVersion,
    canPrepare: canPrepare(role),
    canReview: canReview(role),
    canApprove: c.kskVersion ? canReview(role) && a.userId === consultantId : a.admin,
    items: items.map((i) => ({
      id: i.id,
      label: i.label,
      required: i.required,
      applicable: i.applicable,
      category: i.category as ChecklistInput["category"],
      source: i.source,
      checkedAt: i.checkedAt,
      status: state(c, i),
      uploadStatus: i.uploads.some((u) => u.status === "PENDING")
        ? "PENDING"
        : i.uploads.length
          ? "FAILED"
          : undefined,
      documents: i.documents.map((d) => ({
        id: d.id,
        version: d.version,
        current: i.currentId === d.id,
        expiresOn: d.expiresOn,
        createdAt: d.createdAt.toISOString(),
        mime: d.mime,
        pages: (d.pages as unknown[]).length,
        verifiedAt: d.verifiedAt?.toISOString() ?? null,
        verifiedBy: d.verifiedBy ? actorName(c, d.verifiedBy) : null,
        facts: d.facts as CaseDocument["facts"],
      })),
    })),
    findings: c.findings.map((f) => ({
      id: f.id,
      message: f.message,
      kind: f.kind,
      sources: f.sources as Finding["sources"],
      reason: f.reason,
      resolvedAt: f.resolvedAt?.toISOString() ?? null,
    })),
    assignments: c.assignments.map((x) => ({
      userId: x.userId,
      role: x.role as Assignment,
      name: actorName(c, x.userId),
    })),
    reminders: c.reminders.map((r) => ({
      id: r.id,
      status: r.status as Reminder["status"],
      retryable: r.status === "FAILED" && !!r.sealedLink && !r.providerId,
      text: r.text,
      createdAt: r.createdAt.toISOString(),
      error: r.error,
      testInbox: r.receipts.length > 0,
    })),
    grants: c.grants.map((g) => ({
      id: g.id,
      expiresAt: g.expiresAt.toISOString(),
      revoked: !!g.revokedAt,
      expired: g.expiresAt.getTime() <= Date.now(),
    })),
    events: c.events.map((e) => ({
      id: e.id,
      at: e.createdAt.toISOString(),
      actor: actorName(c, e.actorId),
      message: e.message,
    })),
    packId: approval ? draftPackId : null,
    draftPackId,
    coverLetterDraft: draftPackId ? coverLetter({
      applicant: c.applicant, reference: c.reference, ksk: c.kskVersion,
      documents: items.filter(item => item.applicable && item.documents.some(doc => doc.id === item.currentId && doc.verifiedAt)).map(item => ({ item: item.label })),
      supportingNote: c.kskVersion ? template.supportingNote : undefined,
    }) : null,
    canSignOff,
    signedOffAt: approval?.approvedAt.toISOString() ?? null,
    signedOffBy: approval ? actorName(c, approval.approvedBy) : null,
    workflow: c.workflowJobs.filter(job => job.revision === c.revision).map(job => ({
      id: job.id, label: jobLabels[job.kind as WorkflowKind], status: job.status,
      dueAt: job.dueAt.toISOString(), lastError: job.lastError,
    })),
    ksk: c.kskVersion ? {
      version: c.kskVersion, deadline: c.kskDeadline?.toISOString() ?? null,
      declaration: template.declaration,
      fields: activeKskFields(kskFields(items, c.applicant, template), response?.answers ?? {}, response?.corrections ?? {}),
      answers: response?.answers ?? {}, corrections: response?.corrections ?? {}, declaredAt: response?.declaredAt ?? null,
    } : null,
  };
}
