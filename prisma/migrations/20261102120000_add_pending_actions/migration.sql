-- CreateTable
CREATE TABLE "PendingAction" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "requestedByUserId" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "connectorKey" TEXT NOT NULL,
    "toolKey" TEXT NOT NULL,
    "toolName" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "inputJson" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "commandId" TEXT,
    "agentDeploymentId" TEXT,
    "resultJson" TEXT,
    "errorMessage" TEXT,
    "decidedByUserId" TEXT,
    "decidedAt" DATETIME,
    "executedAt" DATETIME,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE INDEX "PendingAction_workspaceId_status_idx" ON "PendingAction"("workspaceId", "status");

-- CreateIndex
CREATE INDEX "PendingAction_createdAt_idx" ON "PendingAction"("createdAt");

