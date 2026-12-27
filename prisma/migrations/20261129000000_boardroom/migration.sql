-- NEXUS Boardroom: saved decision sessions (brief, rounds, verdict, 7-day test and its outcome).
-- Deleted with their workspace. Advice only: nothing here sends, posts, pays or changes anything.

-- CreateTable
CREATE TABLE "BoardroomSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "decision" TEXT NOT NULL,
    "briefJson" TEXT NOT NULL,
    "numbersJson" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'QUICK',
    "lenses" TEXT NOT NULL,
    "topics" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "roundsJson" TEXT NOT NULL DEFAULT '[]',
    "verdictJson" TEXT,
    "aiCalls" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,
    "reviewOn" TEXT,
    "outcome" TEXT,
    "outcomeNote" TEXT,
    "outcomeAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BoardroomSession_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "BoardroomSession_workspaceId_createdAt_idx" ON "BoardroomSession"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "BoardroomSession_workspaceId_reviewOn_idx" ON "BoardroomSession"("workspaceId", "reviewOn");
