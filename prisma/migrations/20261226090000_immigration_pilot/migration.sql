-- CreateTable
CREATE TABLE "ImmigrationSettings" (
    "workspaceId" TEXT NOT NULL PRIMARY KEY,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "updatedBy" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ImmigrationSettings_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ImmigrationSettingsEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ImmigrationSettingsEvent_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "ImmigrationSettings" ("workspaceId") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ImmigrationCase" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "applicant" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "contact" TEXT NOT NULL,
    "route" TEXT NOT NULL DEFAULT 'EP',
    "ownerId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "checklistVersion" INTEGER NOT NULL DEFAULT 1,
    "confirmedAt" DATETIME,
    "confirmedBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ImmigrationCase_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "ImmigrationSettings" ("workspaceId") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CaseAssignment" (
    "workspaceId" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL,

    PRIMARY KEY ("workspaceId", "caseId", "userId"),
    CONSTRAINT "CaseAssignment_workspaceId_caseId_fkey" FOREIGN KEY ("workspaceId", "caseId") REFERENCES "ImmigrationCase" ("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CaseAssignment_workspaceId_userId_fkey" FOREIGN KEY ("workspaceId", "userId") REFERENCES "WorkspaceMember" ("workspaceId", "userId") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ChecklistItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "checklistVersion" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "required" BOOLEAN NOT NULL,
    "applicable" BOOLEAN NOT NULL,
    "category" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "checkedAt" TEXT NOT NULL,
    "currentId" TEXT,
    CONSTRAINT "ChecklistItem_workspaceId_caseId_fkey" FOREIGN KEY ("workspaceId", "caseId") REFERENCES "ImmigrationCase" ("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CaseUpload" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "leaseUntil" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CaseUpload_workspaceId_caseId_itemId_fkey" FOREIGN KEY ("workspaceId", "caseId", "itemId") REFERENCES "ChecklistItem" ("workspaceId", "caseId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CaseDocument" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "mime" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "storage" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "scan" TEXT NOT NULL,
    "pages" JSONB NOT NULL,
    "facts" JSONB NOT NULL,
    "verifiedAt" DATETIME,
    "verifiedBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CaseDocument_workspaceId_caseId_itemId_fkey" FOREIGN KEY ("workspaceId", "caseId", "itemId") REFERENCES "ChecklistItem" ("workspaceId", "caseId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CaseFinding" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "sources" JSONB NOT NULL,
    "reason" TEXT,
    "resolvedAt" DATETIME,
    "resolvedBy" TEXT,
    CONSTRAINT "CaseFinding_workspaceId_caseId_fkey" FOREIGN KEY ("workspaceId", "caseId") REFERENCES "ImmigrationCase" ("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CaseUploadGrant" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "verifier" TEXT NOT NULL,
    "sessionHash" TEXT,
    "issuedBy" TEXT NOT NULL,
    "checklistVersion" INTEGER NOT NULL,
    "itemIds" JSONB NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "revokedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CaseUploadGrant_workspaceId_caseId_fkey" FOREIGN KEY ("workspaceId", "caseId") REFERENCES "ImmigrationCase" ("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CaseReminder" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "grantId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "sealedLink" TEXT,
    "itemIds" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "approvedBy" TEXT,
    "leaseUntil" DATETIME,
    "nextAttempt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "providerId" TEXT,
    "error" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CaseReminder_workspaceId_caseId_fkey" FOREIGN KEY ("workspaceId", "caseId") REFERENCES "ImmigrationCase" ("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CaseReminder_workspaceId_caseId_grantId_fkey" FOREIGN KEY ("workspaceId", "caseId", "grantId") REFERENCES "CaseUploadGrant" ("workspaceId", "caseId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CaseAttempt" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "reminderId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CaseAttempt_reminderId_fkey" FOREIGN KEY ("reminderId") REFERENCES "CaseReminder" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CaseDeliveryEvent" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "reminderId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CaseDeliveryEvent_reminderId_fkey" FOREIGN KEY ("reminderId") REFERENCES "CaseReminder" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CaseExport" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "actorId" TEXT NOT NULL,
    "manifest" JSONB NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CaseExport_workspaceId_caseId_fkey" FOREIGN KEY ("workspaceId", "caseId") REFERENCES "ImmigrationCase" ("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CaseEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CaseEvent_workspaceId_caseId_fkey" FOREIGN KEY ("workspaceId", "caseId") REFERENCES "ImmigrationCase" ("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "ImmigrationCase_workspaceId_id_key" ON "ImmigrationCase"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ImmigrationCase_workspaceId_reference_key" ON "ImmigrationCase"("workspaceId", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "ChecklistItem_workspaceId_caseId_id_key" ON "ChecklistItem"("workspaceId", "caseId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ChecklistItem_caseId_checklistVersion_position_key" ON "ChecklistItem"("caseId", "checklistVersion", "position");

-- CreateIndex
CREATE UNIQUE INDEX "CaseUpload_caseId_operation_key" ON "CaseUpload"("caseId", "operation");

-- CreateIndex
CREATE UNIQUE INDEX "CaseUpload_itemId_digest_key" ON "CaseUpload"("itemId", "digest");

-- CreateIndex
CREATE INDEX "CaseDocument_workspaceId_caseId_idx" ON "CaseDocument"("workspaceId", "caseId");

-- CreateIndex
CREATE UNIQUE INDEX "CaseDocument_itemId_version_key" ON "CaseDocument"("itemId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "CaseDocument_itemId_digest_key" ON "CaseDocument"("itemId", "digest");

-- CreateIndex
CREATE UNIQUE INDEX "CaseFinding_caseId_key_key" ON "CaseFinding"("caseId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "CaseUploadGrant_verifier_key" ON "CaseUploadGrant"("verifier");

-- CreateIndex
CREATE UNIQUE INDEX "CaseUploadGrant_sessionHash_key" ON "CaseUploadGrant"("sessionHash");

-- CreateIndex
CREATE UNIQUE INDEX "CaseUploadGrant_workspaceId_caseId_id_key" ON "CaseUploadGrant"("workspaceId", "caseId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CaseReminder_providerId_key" ON "CaseReminder"("providerId");

-- CreateIndex
CREATE INDEX "CaseReminder_workspaceId_caseId_idx" ON "CaseReminder"("workspaceId", "caseId");

-- CreateIndex
CREATE INDEX "CaseReminder_status_nextAttempt_idx" ON "CaseReminder"("status", "nextAttempt");

-- CreateIndex
CREATE INDEX "CaseExport_workspaceId_caseId_revision_idx" ON "CaseExport"("workspaceId", "caseId", "revision");

-- CreateIndex
CREATE INDEX "CaseEvent_workspaceId_caseId_createdAt_idx" ON "CaseEvent"("workspaceId", "caseId", "createdAt");

