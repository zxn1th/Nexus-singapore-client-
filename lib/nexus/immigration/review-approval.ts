import { caseAccess, ensure, recordEvent, type Scope, type Tx } from "./policy";
import { createPack } from "./pack";
import { packMatchesOrigin, summary, type RecordData } from "./rules";

export async function prepareReviewPack(db: Tx, scope: Scope, record: RecordData, actor: string) {
  if (!summary(record).ready) return;
  const existing = await db.caseExport.findFirst({
    where: { ...scope, revision: record.revision, OR: [{ approval: { is: null } }, { approval: { is: { revokedAt: null } } }] },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  if (existing && packMatchesOrigin(existing.manifest)) return existing.id;
  return createPack(db, scope, record, actor);
}

export async function approveReviewPack(db: Tx, scope: Scope, record: RecordData, userId: string, packId: string) {
  ensure((await caseAccess(db, scope, userId)).review && (!record.consultantId || record.consultantId === userId),
    "Only the assigned consultant can approve this revision.", 403);
  ensure(summary(record).ready, "Finish reviewing the current evidence before approving the pack.", 409);
  const pack = await db.caseExport.findFirst({
    where: { ...scope, id: packId, revision: record.revision },
    include: { approval: true },
  });
  ensure(pack && packMatchesOrigin(pack.manifest), "Prepare a new draft for the current revision.", 409);
  if (pack.approval && !pack.approval.revokedAt) return;
  ensure(!pack.approval, "This draft approval was revoked.", 409);
  await db.caseReviewApproval.create({ data: { ...scope, packId, revision: record.revision, approvedBy: userId } });
  await recordEvent(db, scope, userId, `Approved the review pack for revision ${record.revision}.`);
}

export async function requireReviewApproval(db: Tx, scope: Scope, revision: number, packId: string) {
  const approval = await db.caseReviewApproval.findFirst({
    where: { ...scope, revision, packId, revokedAt: null },
  });
  ensure(approval && (await caseAccess(db, scope, approval.approvedBy)).review,
    "The assigned consultant must approve the current revision before export.", 409);
  return approval;
}
