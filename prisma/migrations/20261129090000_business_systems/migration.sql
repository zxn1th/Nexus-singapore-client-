-- Business Systems: setup answers, the 8 systems' text, and checklist ticks. New tables only:
-- no existing table or row is changed. Rows are deleted with their workspace.

-- CreateTable
CREATE TABLE "BusinessSystemsProfile" (
    "workspaceId" TEXT NOT NULL PRIMARY KEY,
    "answersJson" TEXT NOT NULL DEFAULT '{}',
    "draftedAt" DATETIME,
    "draftedBy" TEXT,
    "draftSource" TEXT NOT NULL DEFAULT 'DEFAULT',
    "briefOn" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BusinessSystemsProfile_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BusinessSystem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "systemKey" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "inputsJson" TEXT NOT NULL,
    "outputsJson" TEXT NOT NULL,
    "ownerRole" TEXT NOT NULL,
    "routineJson" TEXT NOT NULL,
    "draftJson" TEXT NOT NULL,
    "editedByUser" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BusinessSystem_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SystemCheck" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "systemKey" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "doneBy" TEXT,
    "doneAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SystemCheck_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "BusinessSystem_workspaceId_systemKey_key" ON "BusinessSystem"("workspaceId", "systemKey");

-- CreateIndex
CREATE UNIQUE INDEX "SystemCheck_workspaceId_systemKey_itemId_period_key" ON "SystemCheck"("workspaceId", "systemKey", "itemId", "period");

-- CreateIndex
CREATE INDEX "SystemCheck_workspaceId_period_idx" ON "SystemCheck"("workspaceId", "period");
