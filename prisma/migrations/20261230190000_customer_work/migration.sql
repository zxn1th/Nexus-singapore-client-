CREATE TABLE "CustomerTask" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "product" TEXT NOT NULL,
    "job" TEXT NOT NULL,
    "evidence" TEXT,
    "createdBy" TEXT NOT NULL,
    "customer" TEXT NOT NULL,
    "contact" TEXT NOT NULL,
    "request" TEXT NOT NULL,
    "dueOn" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "draft" TEXT,
    "model" TEXT,
    "actionId" TEXT,
    "outcome" TEXT,
    "completedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CustomerTask_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "CustomerTask_workspaceId_product_completedAt_dueOn_idx" ON "CustomerTask"("workspaceId", "product", "completedAt", "dueOn");
CREATE INDEX "CustomerTask_workspaceId_product_contact_idx" ON "CustomerTask"("workspaceId", "product", "contact");
