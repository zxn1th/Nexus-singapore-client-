-- Money Chaser fixes: opt-in for Monday Gmail drafts (off by default), a hash of what was saved in
-- Gmail (to spot an out-of-date draft), and reminder drafts deleted with their workspace.

-- AlterTable
ALTER TABLE "BriefSettings" ADD COLUMN "chaserAutoGmail" BOOLEAN NOT NULL DEFAULT false;

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_PaymentReminderDraft" (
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
    "gmailTextHash" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PaymentReminderDraft_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
-- Drafts of a workspace that no longer exists are not copied.
INSERT INTO "new_PaymentReminderDraft" ("amount", "body", "createdAt", "customerKey", "customerName", "daysOverdue", "email", "gmailDraftId", "gmailStatus", "id", "invoiceNumbers", "subject", "updatedAt", "weekStart", "workspaceId") SELECT "amount", "body", "createdAt", "customerKey", "customerName", "daysOverdue", "email", "gmailDraftId", "gmailStatus", "id", "invoiceNumbers", "subject", "updatedAt", "weekStart", "workspaceId" FROM "PaymentReminderDraft" WHERE "workspaceId" IN (SELECT "id" FROM "Workspace");
DROP TABLE "PaymentReminderDraft";
ALTER TABLE "new_PaymentReminderDraft" RENAME TO "PaymentReminderDraft";
CREATE INDEX "PaymentReminderDraft_workspaceId_createdAt_idx" ON "PaymentReminderDraft"("workspaceId", "createdAt");
CREATE UNIQUE INDEX "PaymentReminderDraft_workspaceId_weekStart_customerKey_key" ON "PaymentReminderDraft"("workspaceId", "weekStart", "customerKey");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
