-- CreateTable: Site Safety pack switch per workspace
CREATE TABLE "SafetyPackSettings" (
    "workspaceId" TEXT NOT NULL PRIMARY KEY,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "siteName" TEXT,
    "enabledBy" TEXT,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable: Site Safety pack registers (risk assessments, toolbox talks, permits, incidents, certificates)
CREATE TABLE "SafetyRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "dueAt" DATETIME,
    "occurredAt" DATETIME,
    "dataJson" TEXT NOT NULL,
    "remindedStages" TEXT NOT NULL DEFAULT '',
    "createdByUserId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE INDEX "SafetyRecord_workspaceId_kind_createdAt_idx" ON "SafetyRecord"("workspaceId", "kind", "createdAt");
CREATE INDEX "SafetyRecord_workspaceId_dueAt_idx" ON "SafetyRecord"("workspaceId", "dueAt");
