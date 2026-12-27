-- CreateTable: weekly chat summary settings (no chat content)
CREATE TABLE "ChatReaderSettings" (
    "workspaceId" TEXT NOT NULL PRIMARY KEY,
    "noticeAcceptedAt" DATETIME,
    "noticeAcceptedBy" TEXT,
    "photosMode" TEXT NOT NULL DEFAULT 'all',
    "retentionDays" INTEGER NOT NULL DEFAULT 90,
    "groupsJson" TEXT NOT NULL DEFAULT '[]',
    "lastExportReminder" TEXT,
    "lastHeadlineWeek" TEXT,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable: one chosen export file and its counts (never message text)
CREATE TABLE "ChatImport" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "groupName" TEXT NOT NULL,
    "weekStart" TEXT NOT NULL,
    "fileKind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'UPLOADING',
    "bytesExpected" INTEGER NOT NULL,
    "bytesReceived" INTEGER NOT NULL DEFAULT 0,
    "layout" TEXT,
    "dateOrderAssumed" BOOLEAN NOT NULL DEFAULT false,
    "messagesRead" INTEGER NOT NULL DEFAULT 0,
    "linesNotUnderstood" INTEGER NOT NULL DEFAULT 0,
    "messagesInWeek" INTEGER NOT NULL DEFAULT 0,
    "photosTotal" INTEGER NOT NULL DEFAULT 0,
    "photosInWeek" INTEGER NOT NULL DEFAULT 0,
    "photosToRead" INTEGER NOT NULL DEFAULT 0,
    "chunksTotal" INTEGER NOT NULL DEFAULT 0,
    "chunksDone" INTEGER NOT NULL DEFAULT 0,
    "photosDone" INTEGER NOT NULL DEFAULT 0,
    "itemsFound" INTEGER NOT NULL DEFAULT 0,
    "itemsDropped" INTEGER NOT NULL DEFAULT 0,
    "stopRequested" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "createdByUserId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "finishedAt" DATETIME
);
CREATE INDEX "ChatImport_workspaceId_createdAt_idx" ON "ChatImport"("workspaceId", "createdAt");

-- CreateTable: safety items found in work chats, deleted after the retention days
CREATE TABLE "ChatSafetyItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "importId" TEXT,
    "groupName" TEXT NOT NULL,
    "weekStart" TEXT NOT NULL,
    "lastSeenWeek" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "what" TEXT NOT NULL,
    "place" TEXT,
    "whenText" TEXT,
    "raisedBy" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "evidenceAt" DATETIME NOT NULL,
    "photoRef" TEXT,
    "photoNote" TEXT,
    "reminder" TEXT,
    "reminderDone" BOOLEAN NOT NULL DEFAULT false,
    "matchKey" TEXT NOT NULL,
    "closedAt" DATETIME,
    "closedBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "expiresAt" DATETIME NOT NULL
);
CREATE INDEX "ChatSafetyItem_workspaceId_weekStart_idx" ON "ChatSafetyItem"("workspaceId", "weekStart");
CREATE INDEX "ChatSafetyItem_workspaceId_status_idx" ON "ChatSafetyItem"("workspaceId", "status");
CREATE INDEX "ChatSafetyItem_expiresAt_idx" ON "ChatSafetyItem"("expiresAt");
