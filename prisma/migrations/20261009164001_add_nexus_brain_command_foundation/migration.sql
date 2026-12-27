-- CreateTable
CREATE TABLE "NexusCommand" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "workspaceId" TEXT,
    "conversationId" TEXT,
    "contextType" TEXT NOT NULL DEFAULT 'WORKSPACE',
    "input" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RECEIVED',
    "intent" TEXT,
    "errorCode" TEXT,
    "errorMessageSafe" TEXT,
    "resultSummary" TEXT,
    "resultData" TEXT,
    "startedAt" DATETIME,
    "completedAt" DATETIME,
    "failedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "NexusCommand_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "NexusCommand_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "NexusCommand_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Conversation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT,
    "createdById" TEXT NOT NULL,
    "title" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Conversation_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Conversation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Message" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "conversationId" TEXT NOT NULL,
    "userId" TEXT,
    "agentDeploymentId" TEXT,
    "commandId" TEXT,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "structuredData" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Message_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Message_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Message_agentDeploymentId_fkey" FOREIGN KEY ("agentDeploymentId") REFERENCES "AgentDeployment" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AgentRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "commandId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "agentDeploymentId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "inputSummary" TEXT NOT NULL,
    "outputSummary" TEXT,
    "outputData" TEXT,
    "tokenUsage" INTEGER,
    "model" TEXT,
    "errorCode" TEXT,
    "startedAt" DATETIME,
    "completedAt" DATETIME,
    "failedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "AgentRun_commandId_fkey" FOREIGN KEY ("commandId") REFERENCES "NexusCommand" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AgentRun_agentDeploymentId_fkey" FOREIGN KEY ("agentDeploymentId") REFERENCES "AgentDeployment" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "RoutingDecision" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "commandId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "selectedAgents" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "confidence" TEXT,
    "requiresConnector" BOOLEAN NOT NULL DEFAULT false,
    "requiredConnectors" TEXT,
    "requiresApproval" BOOLEAN NOT NULL DEFAULT false,
    "missingCapabilities" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RoutingDecision_commandId_fkey" FOREIGN KEY ("commandId") REFERENCES "NexusCommand" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "NexusCommand_userId_idx" ON "NexusCommand"("userId");

-- CreateIndex
CREATE INDEX "NexusCommand_workspaceId_idx" ON "NexusCommand"("workspaceId");

-- CreateIndex
CREATE INDEX "NexusCommand_conversationId_idx" ON "NexusCommand"("conversationId");

-- CreateIndex
CREATE INDEX "NexusCommand_status_idx" ON "NexusCommand"("status");

-- CreateIndex
CREATE INDEX "Conversation_workspaceId_idx" ON "Conversation"("workspaceId");

-- CreateIndex
CREATE INDEX "Conversation_createdById_idx" ON "Conversation"("createdById");

-- CreateIndex
CREATE INDEX "Conversation_status_idx" ON "Conversation"("status");

-- CreateIndex
CREATE INDEX "Message_conversationId_idx" ON "Message"("conversationId");

-- CreateIndex
CREATE INDEX "Message_commandId_idx" ON "Message"("commandId");

-- CreateIndex
CREATE INDEX "Message_role_idx" ON "Message"("role");

-- CreateIndex
CREATE INDEX "AgentRun_commandId_idx" ON "AgentRun"("commandId");

-- CreateIndex
CREATE INDEX "AgentRun_workspaceId_idx" ON "AgentRun"("workspaceId");

-- CreateIndex
CREATE INDEX "AgentRun_agentDeploymentId_idx" ON "AgentRun"("agentDeploymentId");

-- CreateIndex
CREATE INDEX "AgentRun_status_idx" ON "AgentRun"("status");

-- CreateIndex
CREATE UNIQUE INDEX "RoutingDecision_commandId_key" ON "RoutingDecision"("commandId");

-- CreateIndex
CREATE INDEX "RoutingDecision_commandId_idx" ON "RoutingDecision"("commandId");
