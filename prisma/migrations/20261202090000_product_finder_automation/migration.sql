-- Product Finder automation: per-workspace settings (auto-send supplier enquiries, daily run,
-- kill switch) and send-log columns on supplier messages. FinderSupplierMessage (added by the
-- previous migration, same unreleased branch) is rebuilt to add columns; its rows are copied over.
-- No other table is touched.
-- ReelLibraryItem gets a brand tag (default NEXUS, so every existing video keeps posting as before).

-- CreateTable
CREATE TABLE "FinderSettings" (
    "workspaceId" TEXT NOT NULL PRIMARY KEY,
    "ownerUserId" TEXT NOT NULL,
    "autoSendEnquiries" BOOLEAN NOT NULL DEFAULT true,
    "scheduleOn" BOOLEAN NOT NULL DEFAULT true,
    "scheduleHour" INTEGER NOT NULL DEFAULT 9,
    "picksPerRun" INTEGER NOT NULL DEFAULT 3,
    "stoppedAt" DATETIME,
    "lastRunOn" TEXT,
    "lastRunSummary" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "FinderSettings_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- ReelLibraryItem: one new column, existing rows untouched (they become NEXUS).
ALTER TABLE "ReelLibraryItem" ADD COLUMN "brand" TEXT NOT NULL DEFAULT 'NEXUS';

-- RedefineTables (FinderSupplierMessage only)
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_FinderSupplierMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "toEmail" TEXT,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'ENQUIRY',
    "quantity" INTEGER,
    "unitPriceSgd" REAL,
    "amountSgd" REAL,
    "sentBy" TEXT,
    "sentAt" DATETIME,
    "errorMessage" TEXT,
    "pendingActionId" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "FinderSupplierMessage_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "FinderSupplierMessage_productId_fkey" FOREIGN KEY ("productId") REFERENCES "FinderProduct" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_FinderSupplierMessage" ("body", "createdAt", "createdBy", "id", "pendingActionId", "productId", "status", "subject", "toEmail", "updatedAt", "workspaceId") SELECT "body", "createdAt", "createdBy", "id", "pendingActionId", "productId", "status", "subject", "toEmail", "updatedAt", "workspaceId" FROM "FinderSupplierMessage";
DROP TABLE "FinderSupplierMessage";
ALTER TABLE "new_FinderSupplierMessage" RENAME TO "FinderSupplierMessage";
CREATE INDEX "FinderSupplierMessage_workspaceId_productId_idx" ON "FinderSupplierMessage"("workspaceId", "productId");
CREATE INDEX "FinderSupplierMessage_workspaceId_sentAt_idx" ON "FinderSupplierMessage"("workspaceId", "sentAt");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

