-- CreateTable
CREATE TABLE "PostingSlot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "time" TEXT NOT NULL,
    "trial" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ScheduledPost" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "slotId" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "time" TEXT NOT NULL,
    "runAt" DATETIME NOT NULL,
    "trial" BOOLEAN NOT NULL DEFAULT false,
    "filePath" TEXT,
    "caption" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PLANNED',
    "pendingActionId" TEXT,
    "permalink" TEXT,
    "errorMessage" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE INDEX "PostingSlot_workspaceId_idx" ON "PostingSlot"("workspaceId");

-- CreateIndex
CREATE INDEX "ScheduledPost_workspaceId_date_idx" ON "ScheduledPost"("workspaceId", "date");

-- CreateIndex
CREATE INDEX "ScheduledPost_status_runAt_idx" ON "ScheduledPost"("status", "runAt");

-- CreateIndex
CREATE UNIQUE INDEX "ScheduledPost_slotId_date_key" ON "ScheduledPost"("slotId", "date");

