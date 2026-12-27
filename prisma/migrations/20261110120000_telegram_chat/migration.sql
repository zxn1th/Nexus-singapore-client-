-- CreateTable: chat with NEXUS through the user's own Telegram bot
CREATE TABLE "TelegramChatSettings" (
    "workspaceId" TEXT NOT NULL PRIMARY KEY,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "userId" TEXT NOT NULL,
    "conversationId" TEXT,
    "lastPullAt" DATETIME,
    "lastError" TEXT,
    "updatedAt" DATETIME NOT NULL
);
