-- AlterTable
ALTER TABLE "ImmigrationCase" ADD COLUMN "consultantId" TEXT;
ALTER TABLE "ImmigrationCase" ADD COLUMN "kskTemplate" JSONB;

-- AlterTable
ALTER TABLE "CaseReminder" ADD COLUMN "workflowStage" TEXT;

-- CreateTable
CREATE TABLE "CaseReviewApproval" (
    "packId" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "approvedBy" TEXT NOT NULL,
    "approvedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" DATETIME,
    CONSTRAINT "CaseReviewApproval_packId_fkey" FOREIGN KEY ("packId") REFERENCES "CaseExport" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CaseReviewApproval_workspaceId_caseId_fkey" FOREIGN KEY ("workspaceId", "caseId") REFERENCES "ImmigrationCase" ("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CaseWorkflowJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "cycle" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "dueAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseUntil" DATETIME,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CaseWorkflowJob_workspaceId_caseId_fkey" FOREIGN KEY ("workspaceId", "caseId") REFERENCES "ImmigrationCase" ("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "CaseReviewApproval_workspaceId_caseId_revision_idx" ON "CaseReviewApproval"("workspaceId", "caseId", "revision");

-- CreateIndex
CREATE INDEX "CaseWorkflowJob_status_dueAt_idx" ON "CaseWorkflowJob"("status", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "CaseWorkflowJob_workspaceId_caseId_revision_kind_cycle_key" ON "CaseWorkflowJob"("workspaceId", "caseId", "revision", "kind", "cycle");


-- Preserve the existing schedule for cases from the earlier synthetic demo.
ALTER TABLE "ImmigrationSettings" ADD COLUMN "kskTemplates" JSONB;

INSERT INTO "CaseWorkflowJob" ("id", "workspaceId", "caseId", "revision", "kind", "dueAt", "updatedAt")
SELECT 'legacy-' || "id", "workspaceId", "id", "revision", 'FOLLOWUP_DUE', "followUpAt", CURRENT_TIMESTAMP
FROM "ImmigrationCase"
WHERE "kskVersion" IS NOT NULL AND "followUpAt" IS NOT NULL;

INSERT INTO "CaseWorkflowJob" ("id", "workspaceId", "caseId", "revision", "kind", "updatedAt")
SELECT 'legacy-pack-' || "id", "workspaceId", "id", "revision", 'PREPARE_PACK', CURRENT_TIMESTAMP
FROM "ImmigrationCase" WHERE "kskVersion" IS NOT NULL;
