-- CreateTable: Money Chaser payment reminder drafts (drafts only, never sent by NEXUS)
CREATE TABLE "PaymentReminderDraft" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "weekStart" TEXT NOT NULL,
    "customerKey" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "email" TEXT,
    "invoiceNumbers" TEXT NOT NULL,
    "amount" REAL NOT NULL,
    "daysOverdue" INTEGER NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "gmailStatus" TEXT NOT NULL DEFAULT 'NOT_TRIED',
    "gmailDraftId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "PaymentReminderDraft_workspaceId_weekStart_customerKey_key" ON "PaymentReminderDraft"("workspaceId", "weekStart", "customerKey");
CREATE INDEX "PaymentReminderDraft_workspaceId_createdAt_idx" ON "PaymentReminderDraft"("workspaceId", "createdAt");
