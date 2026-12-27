-- CreateTable
CREATE TABLE "BriefSettings" (
    "workspaceId" TEXT NOT NULL PRIMARY KEY,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "time" TEXT NOT NULL DEFAULT '08:00',
    "sendTelegram" BOOLEAN NOT NULL DEFAULT false,
    "telegramChatId" TEXT,
    "enabledBy" TEXT,
    "lastRunAt" DATETIME,
    "lastRunDate" TEXT,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "DailyBrief" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "sectionsJson" TEXT NOT NULL,
    "focus" TEXT,
    "text" TEXT NOT NULL,
    "telegramStatus" TEXT,
    "telegramError" TEXT,
    "pendingActionId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE INDEX "DailyBrief_workspaceId_createdAt_idx" ON "DailyBrief"("workspaceId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "DailyBrief_workspaceId_date_key" ON "DailyBrief"("workspaceId", "date");
