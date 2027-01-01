import type { CaseWorkflowJob } from "@prisma/client";
import { prisma } from "../../prisma";
import { draft, reminderItems, type WorkflowStage } from "./delivery";
import { kskConsultant, kskWorkflowAvailable } from "./ksk";
import { CaseError, caseAccess, ensure, recordEvent, type Tx } from "./policy";
import { prepareReviewPack } from "./review-approval";
import { loadCase, type RecordData } from "./rules";
import { jobLabels, type WorkflowKind } from "./workflow-jobs";

const attemptLimit = 3;
const leaseMs = 60_000;
const deferMs = 30_000;

async function runStep(db: Tx, job: CaseWorkflowJob, record: RecordData, now: Date) {
  const scope = { workspaceId: job.workspaceId, caseId: job.caseId };
  const consultant = record.consultantId ?? kskConsultant;
  ensure(record.kskVersion && kskWorkflowAvailable(scope.workspaceId));
  const actor = await caseAccess(db, scope, consultant);
  ensure(actor.prepare && actor.review);
  if (job.kind === "PREPARE_PACK") {
    return (await prepareReviewPack(db, scope, record, "system")) ? "COMPLETED" : "SKIPPED";
  }
  const stage: WorkflowStage = job.kind === "PREPARE_INTAKE" ? "initial" : "follow-up";
  if (stage === "follow-up") {
    const receipt = await db.caseDeliveryEvent.findFirst({
      where: { status: "TEST_INBOX", reminder: { ...scope, OR: [
        { workflowStage: "initial" }, { workflowStage: null, receipts: { some: { key: "ksk-initial-" + scope.caseId } } },
      ] } },
      include: { reminder: { include: { grant: true } } },
    });
    if (!receipt || receipt.reminder.grant.revokedAt) {
      await recordEvent(db, scope, "system", "Skipped follow-up because the initial request has no active test inbox receipt.");
      await clearDue(db, record);
      return "SKIPPED";
    }
  }
  const missing = reminderItems(record, stage);
  if (!missing.length) {
    await clearDue(db, record);
    await recordEvent(db, scope, "system", "Skipped reminder draft because all required documents were received.");
    return "SKIPPED";
  }
  if (missing.some(item => item.uploads.some(upload => upload.status === "PENDING" && upload.leaseUntil > now))) return "DEFERRED";
  const existing = await db.caseReminder.findFirst({
    where: { ...scope, workflowStage: stage, status: { in: ["DRAFT", "APPROVED", "DISPATCHING", "DELIVERED", "UNKNOWN", "FAILED", "REJECTED", "REVIEWED"] } },
  });
  if (existing) return "SKIPPED";
  await draft(db, scope, record, consultant, stage);
  if (stage === "follow-up") await clearDue(db, record);
  return "COMPLETED";
}

async function clearDue(db: Tx, record: RecordData) {
  if (record.followUpAt) await db.immigrationCase.update({
    where: { id: record.id }, data: { followUpAt: null, followUpBy: null },
  });
}

export async function runCaseWorkflow(now = new Date()) {
  const eligible = { OR: [
    { status: "PENDING", dueAt: { lte: now } },
    { status: "RUNNING", leaseUntil: { lte: now } },
  ] };
  const jobs = await prisma.caseWorkflowJob.findMany({
    where: eligible, orderBy: [{ dueAt: "asc" }, { id: "asc" }], take: 20,
  });
  for (const job of jobs) {
    const scope = { workspaceId: job.workspaceId, caseId: job.caseId };
    const leaseUntil = new Date(now.getTime() + leaseMs);
    const label = jobLabels[job.kind as WorkflowKind];
    const claim = { id: job.id, status: "RUNNING", leaseUntil };
    const claimed = await prisma.caseWorkflowJob.updateMany({
      where: { id: job.id, ...eligible, attempts: job.attempts },
      data: { status: "RUNNING", leaseUntil, attempts: { increment: 1 } },
    });
    if (!claimed.count) continue;
    try {
      await prisma.$transaction(async db => {
        if (!await db.caseWorkflowJob.count({ where: claim })) return;
        const record = await db.immigrationCase.findUniqueOrThrow({
          where: { workspaceId_id: { workspaceId: scope.workspaceId, id: scope.caseId } }, include: loadCase,
        });
        const result = record.revision !== job.revision ? "CANCELLED" :
          job.attempts >= attemptLimit ? "FAILED" : await runStep(db, job, record, now);
        await db.caseWorkflowJob.updateMany({
          where: claim,
          data: result === "DEFERRED"
            ? { status: "PENDING", leaseUntil: null, dueAt: new Date(now.getTime() + deferMs), attempts: { decrement: 1 } }
            : { status: result, leaseUntil: null, lastError: result === "FAILED" ? "Retry limit reached after an interrupted job." : null },
        });
        if (result === "FAILED") await recordEvent(db, scope, "system", `${label} reached its retry limit.`);
      });
    } catch (error) {
      const lastError = error instanceof CaseError ? "Check case access and workflow configuration." : "The workflow step could not finish.";
      const terminal = job.attempts + 1 >= attemptLimit;
      await prisma.$transaction(async db => {
        const updated = await db.caseWorkflowJob.updateMany({
          where: claim,
          data: { status: terminal ? "FAILED" : "PENDING", leaseUntil: null, lastError, dueAt: new Date(now.getTime() + deferMs) },
        });
        if (updated.count) await recordEvent(db, scope, "system", `${label} failed. ${lastError}`);
      });
    }
  }
}
