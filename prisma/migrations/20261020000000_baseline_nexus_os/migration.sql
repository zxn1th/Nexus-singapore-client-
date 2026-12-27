-- CreateTable
CREATE TABLE IF NOT EXISTS "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "firebaseUid" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "displayName" TEXT,
    "firstName" TEXT,
    "lastName" TEXT,
    "avatarUrl" TEXT,
    "accountStatus" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "lastLoginAt" DATETIME,
    "accessStatus" TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
    "subscriptionStatus" TEXT NOT NULL DEFAULT 'INACTIVE',
    "subscriptionStartedAt" DATETIME,
    "subscriptionExpiresAt" DATETIME,
    "subscriptionPlan" TEXT DEFAULT 'monthly',
    "approvedAt" DATETIME,
    "approvedBy" TEXT,
    "lastAccessChangeAt" DATETIME,
    "lastAccessChangedBy" TEXT,
    "accessReason" TEXT,
    "isAdmin" BOOLEAN NOT NULL DEFAULT false,
    "username" TEXT,
    "passwordHash" TEXT,
    "trialStartedAt" DATETIME,
    "trialEndsAt" DATETIME,
    "trialGrantedBy" TEXT,
    "trialReason" TEXT
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AdminAuditLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "actorId" TEXT NOT NULL,
    "actorEmail" TEXT,
    "targetUserId" TEXT NOT NULL,
    "targetUserEmail" TEXT,
    "action" TEXT NOT NULL,
    "previousState" TEXT,
    "newState" TEXT,
    "reason" TEXT,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "result" TEXT NOT NULL DEFAULT 'SUCCESS',
    "errorMessage" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "UserSettings" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'en-SG',
    "region" TEXT NOT NULL DEFAULT 'SG',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Singapore',
    "currency" TEXT NOT NULL DEFAULT 'SGD',
    "timeFormat" TEXT NOT NULL DEFAULT '24h',
    "dateFormat" TEXT NOT NULL DEFAULT 'DD MMM YYYY',
    "reduceMotion" BOOLEAN NOT NULL DEFAULT false,
    "neuralAnimationLevel" TEXT NOT NULL DEFAULT 'FULL',
    "soundEnabled" BOOLEAN NOT NULL DEFAULT false,
    "emailNotifications" BOOLEAN NOT NULL DEFAULT true,
    "approvalNotifications" BOOLEAN NOT NULL DEFAULT true,
    "taskNotifications" BOOLEAN NOT NULL DEFAULT true,
    "lastWorkspaceId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "UserSettings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Workspace" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "ownerId" TEXT NOT NULL,
    "region" TEXT NOT NULL DEFAULT 'SG',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Singapore',
    "currency" TEXT NOT NULL DEFAULT 'SGD',
    "locale" TEXT NOT NULL DEFAULT 'en-SG',
    "icon" TEXT,
    "logoUrl" TEXT,
    "description" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "archivedAt" DATETIME,
    CONSTRAINT "Workspace_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "WorkspaceMember" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "joinedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "WorkspaceMember_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "WorkspaceMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "WorkspaceSettings" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'en-SG',
    "region" TEXT NOT NULL DEFAULT 'SG',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Singapore',
    "currency" TEXT NOT NULL DEFAULT 'SGD',
    "weekStartsOn" INTEGER NOT NULL DEFAULT 1,
    "dateFormat" TEXT NOT NULL DEFAULT 'DD MMM YYYY',
    "timeFormat" TEXT NOT NULL DEFAULT '24h',
    "defaultApprovalMode" TEXT NOT NULL DEFAULT 'STANDARD',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "WorkspaceSettings_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AgentDefinition" (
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
CREATE TABLE IF NOT EXISTS "AgentEntitlement" (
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
CREATE TABLE IF NOT EXISTS "AgentAccessRequest" (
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
CREATE TABLE IF NOT EXISTS "AgentDeployment" (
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

-- CreateTable
CREATE TABLE IF NOT EXISTS "NexusCommand" (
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
CREATE TABLE IF NOT EXISTS "Conversation" (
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
CREATE TABLE IF NOT EXISTS "Message" (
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
CREATE TABLE IF NOT EXISTS "AgentRun" (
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
CREATE TABLE IF NOT EXISTS "RoutingDecision" (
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

-- CreateTable
CREATE TABLE IF NOT EXISTS "LLMProviderConnection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT,
    "workspaceId" TEXT,
    "name" TEXT NOT NULL,
    "providerType" TEXT NOT NULL,
    "baseUrl" TEXT,
    "encryptedApiKey" TEXT,
    "customHeaders" TEXT,
    "status" TEXT NOT NULL DEFAULT 'NOT_CONFIGURED',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "lastTestedAt" DATETIME,
    "lastSuccessfulAt" DATETIME,
    "lastErrorCode" TEXT,
    "lastErrorMessage" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LLMModelProfile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "providerConnectionId" TEXT NOT NULL,
    "modelId" TEXT NOT NULL,
    "displayName" TEXT,
    "temperature" REAL NOT NULL DEFAULT 0.2,
    "maxOutputTokens" INTEGER,
    "supportsTools" BOOLEAN NOT NULL DEFAULT false,
    "supportsStreaming" BOOLEAN NOT NULL DEFAULT true,
    "supportsStructuredOutput" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "LLMModelProfile_providerConnectionId_fkey" FOREIGN KEY ("providerConnectionId") REFERENCES "LLMProviderConnection" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "MemoryRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerUserId" TEXT NOT NULL,
    "workspaceId" TEXT,
    "agentDeploymentId" TEXT,
    "conversationId" TEXT,
    "scope" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "summary" TEXT,
    "importance" TEXT NOT NULL DEFAULT 'NORMAL',
    "confidence" REAL DEFAULT 1.0,
    "sourceType" TEXT NOT NULL DEFAULT 'USER_EXPLICIT',
    "sourceId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "lastAccessedAt" DATETIME,
    "expiresAt" DATETIME,
    "archivedAt" DATETIME
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ToolExecution" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "commandId" TEXT,
    "agentRunId" TEXT,
    "workspaceId" TEXT NOT NULL,
    "toolKey" TEXT NOT NULL,
    "connectorConnectionId" TEXT,
    "status" TEXT NOT NULL,
    "safeInputSummary" TEXT,
    "safeOutputSummary" TEXT,
    "executionDurationMs" INTEGER,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" DATETIME,
    "errorCode" TEXT,
    "errorMessage" TEXT
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ConnectorDefinition" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "authType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "iconKey" TEXT,
    "docsUrl" TEXT,
    "workspaceCompatibility" TEXT NOT NULL DEFAULT 'ALL',
    "capabilities" TEXT,
    "supportsWebhooks" BOOLEAN NOT NULL DEFAULT false,
    "supportsPolling" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ConnectorConnection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "connectorDefinitionId" TEXT NOT NULL,
    "connectedByUserId" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'CONNECTED',
    "accountIdentifier" TEXT,
    "encryptedCredentialData" TEXT NOT NULL,
    "encryptedRefreshData" TEXT,
    "scopes" TEXT,
    "metadata" TEXT,
    "connectedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastVerifiedAt" DATETIME,
    "lastSuccessfulAt" DATETIME,
    "lastErrorCode" TEXT,
    "lastErrorMessage" TEXT,
    "expiresAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ConnectorConnection_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ConnectorConnection_connectorDefinitionId_fkey" FOREIGN KEY ("connectorDefinitionId") REFERENCES "ConnectorDefinition" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ConnectorConnection_connectedByUserId_fkey" FOREIGN KEY ("connectedByUserId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AgentConnectorPermission" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agentDeploymentId" TEXT NOT NULL,
    "connectorConnectionId" TEXT NOT NULL,
    "allowedToolKeys" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "AgentConnectorPermission_agentDeploymentId_fkey" FOREIGN KEY ("agentDeploymentId") REFERENCES "AgentDeployment" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AgentConnectorPermission_connectorConnectionId_fkey" FOREIGN KEY ("connectorConnectionId") REFERENCES "ConnectorConnection" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ConnectorEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "connectorKey" TEXT NOT NULL,
    "connectionId" TEXT,
    "workspaceId" TEXT,
    "eventType" TEXT NOT NULL,
    "externalEventId" TEXT,
    "occurredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "payloadNormalized" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ConnectorEvent_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "ConnectorConnection" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SocialBrandProfile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "brandName" TEXT,
    "platforms" TEXT,
    "contentGoals" TEXT,
    "targetAudience" TEXT,
    "voiceTone" TEXT,
    "preferredLanguage" TEXT NOT NULL DEFAULT 'en',
    "avoidPhrases" TEXT,
    "approvedClaims" TEXT,
    "contentPillars" TEXT,
    "callsToAction" TEXT,
    "formattingNotes" TEXT,
    "youtubeChannelName" TEXT,
    "instagramHandle" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SocialBrandProfile_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SocialContentDraft" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "structuredData" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "scheduledFor" DATETIME,
    "createdById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SocialContentDraft_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "User_firebaseUid_key" ON "User"("firebaseUid");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "User_username_key" ON "User"("username");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "User_accessStatus_idx" ON "User"("accessStatus");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "User_subscriptionStatus_idx" ON "User"("subscriptionStatus");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "User_subscriptionExpiresAt_idx" ON "User"("subscriptionExpiresAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "User_trialEndsAt_idx" ON "User"("trialEndsAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AdminAuditLog_targetUserId_idx" ON "AdminAuditLog"("targetUserId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AdminAuditLog_actorId_idx" ON "AdminAuditLog"("actorId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AdminAuditLog_createdAt_idx" ON "AdminAuditLog"("createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AdminAuditLog_action_idx" ON "AdminAuditLog"("action");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "UserSettings_userId_key" ON "UserSettings"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Workspace_ownerId_idx" ON "Workspace"("ownerId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Workspace_status_idx" ON "Workspace"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Workspace_slug_idx" ON "Workspace"("slug");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WorkspaceMember_userId_idx" ON "WorkspaceMember"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WorkspaceMember_workspaceId_idx" ON "WorkspaceMember"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "WorkspaceMember_workspaceId_userId_key" ON "WorkspaceMember"("workspaceId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "WorkspaceSettings_workspaceId_key" ON "WorkspaceSettings"("workspaceId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WorkspaceSettings_workspaceId_idx" ON "WorkspaceSettings"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "AgentDefinition_key_key" ON "AgentDefinition"("key");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AgentDefinition_status_idx" ON "AgentDefinition"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AgentDefinition_category_idx" ON "AgentDefinition"("category");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AgentDefinition_workspaceType_idx" ON "AgentDefinition"("workspaceType");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AgentEntitlement_workspaceId_idx" ON "AgentEntitlement"("workspaceId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AgentEntitlement_agentDefinitionId_idx" ON "AgentEntitlement"("agentDefinitionId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AgentEntitlement_status_idx" ON "AgentEntitlement"("status");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "AgentEntitlement_workspaceId_agentDefinitionId_key" ON "AgentEntitlement"("workspaceId", "agentDefinitionId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AgentAccessRequest_workspaceId_idx" ON "AgentAccessRequest"("workspaceId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AgentAccessRequest_agentDefinitionId_idx" ON "AgentAccessRequest"("agentDefinitionId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AgentAccessRequest_requestedById_idx" ON "AgentAccessRequest"("requestedById");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AgentAccessRequest_status_idx" ON "AgentAccessRequest"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AgentDeployment_workspaceId_idx" ON "AgentDeployment"("workspaceId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AgentDeployment_agentDefinitionId_idx" ON "AgentDeployment"("agentDefinitionId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AgentDeployment_status_idx" ON "AgentDeployment"("status");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "AgentDeployment_workspaceId_agentDefinitionId_key" ON "AgentDeployment"("workspaceId", "agentDefinitionId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NexusCommand_userId_idx" ON "NexusCommand"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NexusCommand_workspaceId_idx" ON "NexusCommand"("workspaceId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NexusCommand_conversationId_idx" ON "NexusCommand"("conversationId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NexusCommand_status_idx" ON "NexusCommand"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Conversation_workspaceId_idx" ON "Conversation"("workspaceId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Conversation_createdById_idx" ON "Conversation"("createdById");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Conversation_status_idx" ON "Conversation"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Message_conversationId_idx" ON "Message"("conversationId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Message_commandId_idx" ON "Message"("commandId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Message_role_idx" ON "Message"("role");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AgentRun_commandId_idx" ON "AgentRun"("commandId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AgentRun_workspaceId_idx" ON "AgentRun"("workspaceId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AgentRun_agentDeploymentId_idx" ON "AgentRun"("agentDeploymentId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AgentRun_status_idx" ON "AgentRun"("status");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "RoutingDecision_commandId_key" ON "RoutingDecision"("commandId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RoutingDecision_commandId_idx" ON "RoutingDecision"("commandId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LLMProviderConnection_workspaceId_idx" ON "LLMProviderConnection"("workspaceId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LLMProviderConnection_userId_idx" ON "LLMProviderConnection"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LLMProviderConnection_providerType_idx" ON "LLMProviderConnection"("providerType");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LLMProviderConnection_status_idx" ON "LLMProviderConnection"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LLMModelProfile_providerConnectionId_idx" ON "LLMModelProfile"("providerConnectionId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LLMModelProfile_modelId_idx" ON "LLMModelProfile"("modelId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "MemoryRecord_ownerUserId_idx" ON "MemoryRecord"("ownerUserId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "MemoryRecord_workspaceId_idx" ON "MemoryRecord"("workspaceId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "MemoryRecord_agentDeploymentId_idx" ON "MemoryRecord"("agentDeploymentId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "MemoryRecord_conversationId_idx" ON "MemoryRecord"("conversationId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "MemoryRecord_scope_idx" ON "MemoryRecord"("scope");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "MemoryRecord_type_idx" ON "MemoryRecord"("type");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "MemoryRecord_createdAt_idx" ON "MemoryRecord"("createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ToolExecution_workspaceId_idx" ON "ToolExecution"("workspaceId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ToolExecution_commandId_idx" ON "ToolExecution"("commandId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ToolExecution_agentRunId_idx" ON "ToolExecution"("agentRunId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ToolExecution_toolKey_idx" ON "ToolExecution"("toolKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ToolExecution_connectorConnectionId_idx" ON "ToolExecution"("connectorConnectionId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ToolExecution_status_idx" ON "ToolExecution"("status");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ConnectorDefinition_key_key" ON "ConnectorDefinition"("key");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ConnectorDefinition_category_idx" ON "ConnectorDefinition"("category");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ConnectorDefinition_status_idx" ON "ConnectorDefinition"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ConnectorConnection_workspaceId_idx" ON "ConnectorConnection"("workspaceId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ConnectorConnection_connectorDefinitionId_idx" ON "ConnectorConnection"("connectorDefinitionId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ConnectorConnection_status_idx" ON "ConnectorConnection"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AgentConnectorPermission_agentDeploymentId_idx" ON "AgentConnectorPermission"("agentDeploymentId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AgentConnectorPermission_connectorConnectionId_idx" ON "AgentConnectorPermission"("connectorConnectionId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "AgentConnectorPermission_agentDeploymentId_connectorConnectionId_key" ON "AgentConnectorPermission"("agentDeploymentId", "connectorConnectionId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ConnectorEvent_workspaceId_idx" ON "ConnectorEvent"("workspaceId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ConnectorEvent_connectorKey_idx" ON "ConnectorEvent"("connectorKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ConnectorEvent_externalEventId_idx" ON "ConnectorEvent"("externalEventId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "SocialBrandProfile_workspaceId_key" ON "SocialBrandProfile"("workspaceId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SocialBrandProfile_workspaceId_idx" ON "SocialBrandProfile"("workspaceId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SocialContentDraft_workspaceId_idx" ON "SocialContentDraft"("workspaceId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SocialContentDraft_platform_idx" ON "SocialContentDraft"("platform");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SocialContentDraft_contentType_idx" ON "SocialContentDraft"("contentType");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SocialContentDraft_status_idx" ON "SocialContentDraft"("status");

