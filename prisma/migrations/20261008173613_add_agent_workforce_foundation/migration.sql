-- CreateTable
CREATE TABLE "AgentDefinition" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "shortDescription" TEXT NOT NULL,
    "longDescription" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "workspaceType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "version" TEXT NOT NULL DEFAULT '1.0.0',
    "iconKey" TEXT,
    "visualSignature" TEXT,
    "capabilities" TEXT,
    "configurationSchema" TEXT,
    "systemInstructions" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "AgentEntitlement" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "agentDefinitionId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "source" TEXT NOT NULL DEFAULT 'CUSTOM_QUOTE',
    "grantedBy" TEXT,
    "grantedAt" DATETIME,
    "startsAt" DATETIME,
    "expiresAt" DATETIME,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "AgentEntitlement_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AgentEntitlement_agentDefinitionId_fkey" FOREIGN KEY ("agentDefinitionId") REFERENCES "AgentDefinition" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AgentAccessRequest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "agentDefinitionId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "message" TEXT,
    "reviewedAt" DATETIME,
    "reviewedBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "AgentAccessRequest_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AgentAccessRequest_agentDefinitionId_fkey" FOREIGN KEY ("agentDefinitionId") REFERENCES "AgentDefinition" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AgentAccessRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AgentDeployment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "agentDefinitionId" TEXT NOT NULL,
    "entitlementId" TEXT NOT NULL,
    "displayName" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DEPLOYED',
    "configuration" TEXT,
    "deployedById" TEXT NOT NULL,
    "deployedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "pausedAt" DATETIME,
    "retiredAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "AgentDeployment_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AgentDeployment_agentDefinitionId_fkey" FOREIGN KEY ("agentDefinitionId") REFERENCES "AgentDefinition" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AgentDeployment_entitlementId_fkey" FOREIGN KEY ("entitlementId") REFERENCES "AgentEntitlement" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AgentDeployment_deployedById_fkey" FOREIGN KEY ("deployedById") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "AgentDefinition_key_key" ON "AgentDefinition"("key");

-- CreateIndex
CREATE INDEX "AgentDefinition_status_idx" ON "AgentDefinition"("status");

-- CreateIndex
CREATE INDEX "AgentDefinition_category_idx" ON "AgentDefinition"("category");

-- CreateIndex
CREATE INDEX "AgentDefinition_workspaceType_idx" ON "AgentDefinition"("workspaceType");

-- CreateIndex
CREATE INDEX "AgentEntitlement_workspaceId_idx" ON "AgentEntitlement"("workspaceId");

-- CreateIndex
CREATE INDEX "AgentEntitlement_agentDefinitionId_idx" ON "AgentEntitlement"("agentDefinitionId");

-- CreateIndex
CREATE INDEX "AgentEntitlement_status_idx" ON "AgentEntitlement"("status");

-- CreateIndex
CREATE UNIQUE INDEX "AgentEntitlement_workspaceId_agentDefinitionId_key" ON "AgentEntitlement"("workspaceId", "agentDefinitionId");

-- CreateIndex
CREATE INDEX "AgentAccessRequest_workspaceId_idx" ON "AgentAccessRequest"("workspaceId");

-- CreateIndex
CREATE INDEX "AgentAccessRequest_agentDefinitionId_idx" ON "AgentAccessRequest"("agentDefinitionId");

-- CreateIndex
CREATE INDEX "AgentAccessRequest_requestedById_idx" ON "AgentAccessRequest"("requestedById");

-- CreateIndex
CREATE INDEX "AgentAccessRequest_status_idx" ON "AgentAccessRequest"("status");

-- CreateIndex
CREATE INDEX "AgentDeployment_workspaceId_idx" ON "AgentDeployment"("workspaceId");

-- CreateIndex
CREATE INDEX "AgentDeployment_agentDefinitionId_idx" ON "AgentDeployment"("agentDefinitionId");

-- CreateIndex
CREATE INDEX "AgentDeployment_status_idx" ON "AgentDeployment"("status");

-- CreateIndex
CREATE UNIQUE INDEX "AgentDeployment_workspaceId_agentDefinitionId_key" ON "AgentDeployment"("workspaceId", "agentDefinitionId");
