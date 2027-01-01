import { prisma } from "../../prisma";
import { createCaseStore } from "./evidence";
import { caseRoot, ensure, storageMode } from "./policy";

type RetentionOptions = { workspaceId: string; before: Date; apply: boolean };

export async function purgeExpiredCases({ workspaceId, before, apply }: RetentionOptions) {
  ensure(Number.isFinite(before.getTime()) && before < new Date(), "Choose an explicit cutoff in the past.");
  ensure(storageMode() === "local", "The retention command only supports local originals.");
  const settings = await prisma.immigrationSettings.findUnique({ where: { workspaceId } });
  ensure(settings && !settings.enabled, "Disable the workspace after stopping the application before running retention.");
  const where = { workspaceId, updatedAt: { lt: before } };
  const cases = await prisma.immigrationCase.findMany({
    where, select: { id: true, updatedAt: true },
  });
  let deleted = 0;
  if (apply) for (const record of cases) {
    const scope = { workspaceId, caseId: record.id };
    const root = caseRoot();
    const [documents, uploads] = await Promise.all([
      prisma.caseDocument.findMany({ where: scope, select: { id: true, storage: true } }),
      prisma.caseUpload.findMany({ where: scope, select: { id: true, provider: true, status: true, leaseUntil: true } }),
    ]);
    ensure(documents.every(doc => doc.storage === "local") && uploads.every(upload => upload.provider === "local"),
      "The selected cases contain originals from a different storage provider.");
    ensure(!uploads.some(upload => upload.status === "PENDING" && upload.leaseUntil > new Date()),
      "Wait for pending uploads to finish or their leases to expire.");
    const store = createCaseStore(root, workspaceId, record.id);
    const selected = { ...where, id: record.id, updatedAt: record.updatedAt, settings: { enabled: false } };
    // Keep the case available for retry if local file deletion fails.
    const result = await prisma.$transaction(async db => {
      await db.$queryRaw`PRAGMA secure_delete = ON`;
      ensure(await db.immigrationCase.count({ where: selected }), "The selected case changed.");
      for (const key of new Set([...documents, ...uploads].map(entry => entry.id))) await store.remove(key);
      return db.immigrationCase.deleteMany({ where: selected });
    }, { timeout: 30_000 });
    ensure(result.count, "Case state changed. Keep the application stopped and review the retention outcome.");
    deleted += result.count;
  }
  return { matching: cases.length, deleted };
}
