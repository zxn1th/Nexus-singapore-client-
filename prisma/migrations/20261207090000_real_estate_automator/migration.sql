-- Real Estate Automator (Property Agent Pack): settings, listings, leads, chat messages, site visits,
-- follow-ups and each lead's timeline. New tables only: no existing table or row is changed.
-- Rows are deleted with their workspace.

-- CreateTable
CREATE TABLE "ReaSettings" (
    "workspaceId" TEXT NOT NULL PRIMARY KEY,
    "scoringJson" TEXT NOT NULL DEFAULT '{}',
    "commissionRate" REAL,
    "profileJson" TEXT NOT NULL DEFAULT '{}',
    "extraAgentsJson" TEXT NOT NULL DEFAULT '[]',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ReaSettings_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ReaListing" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "propertyType" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "priceSgd" INTEGER NOT NULL,
    "bedrooms" INTEGER,
    "sizeSqft" INTEGER,
    "notes" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ReaListing_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ReaLead" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "sourcesJson" TEXT NOT NULL DEFAULT '[]',
    "sourceNote" TEXT NOT NULL DEFAULT '',
    "language" TEXT NOT NULL DEFAULT 'EN',
    "budgetSgd" INTEGER,
    "location" TEXT,
    "propertyType" TEXT,
    "timeline" TEXT,
    "purpose" TEXT,
    "paymentJson" TEXT NOT NULL DEFAULT '[]',
    "consent" TEXT NOT NULL DEFAULT 'NOT_RECORDED',
    "consentConfirmedBy" TEXT,
    "optedOut" BOOLEAN NOT NULL DEFAULT false,
    "doNotContact" BOOLEAN NOT NULL DEFAULT false,
    "needsAnswer" BOOLEAN NOT NULL DEFAULT false,
    "score" INTEGER,
    "band" TEXT,
    "breakdownJson" TEXT NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "assignedTo" TEXT,
    "followUpStartedOn" TEXT,
    "followUpPaused" BOOLEAN NOT NULL DEFAULT false,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ReaLead_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ReaMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "questionKey" TEXT,
    "text" TEXT NOT NULL,
    "textEn" TEXT,
    "status" TEXT NOT NULL,
    "simulated" BOOLEAN NOT NULL DEFAULT false,
    "draftSource" TEXT NOT NULL DEFAULT 'TEMPLATE',
    "decidedBy" TEXT,
    "decidedAt" DATETIME,
    "visitId" TEXT,
    "followUpId" TEXT,
    "createdBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReaMessage_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ReaMessage_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "ReaLead" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ReaVisit" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "listingId" TEXT,
    "propertyText" TEXT NOT NULL,
    "startsAt" DATETIME NOT NULL,
    "agentUserId" TEXT,
    "agentName" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'BOOKED',
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ReaVisit_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ReaVisit_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "ReaLead" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ReaFollowUp" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "dayOffset" INTEGER NOT NULL,
    "dueOn" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DUE',
    "messageId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ReaFollowUp_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ReaFollowUp_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "ReaLead" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ReaEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "step" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "systemsJson" TEXT NOT NULL DEFAULT '[]',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReaEvent_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ReaEvent_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "ReaLead" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ReaListing_workspaceId_active_idx" ON "ReaListing"("workspaceId", "active");

-- CreateIndex
CREATE INDEX "ReaLead_workspaceId_createdAt_idx" ON "ReaLead"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "ReaLead_workspaceId_phone_idx" ON "ReaLead"("workspaceId", "phone");

-- CreateIndex
CREATE INDEX "ReaLead_workspaceId_email_idx" ON "ReaLead"("workspaceId", "email");

-- CreateIndex
CREATE INDEX "ReaMessage_workspaceId_status_idx" ON "ReaMessage"("workspaceId", "status");

-- CreateIndex
CREATE INDEX "ReaMessage_leadId_createdAt_idx" ON "ReaMessage"("leadId", "createdAt");

-- CreateIndex
CREATE INDEX "ReaVisit_workspaceId_startsAt_idx" ON "ReaVisit"("workspaceId", "startsAt");

-- CreateIndex
CREATE INDEX "ReaFollowUp_workspaceId_dueOn_idx" ON "ReaFollowUp"("workspaceId", "dueOn");

-- CreateIndex
CREATE UNIQUE INDEX "ReaFollowUp_leadId_dayOffset_key" ON "ReaFollowUp"("leadId", "dayOffset");

-- CreateIndex
CREATE INDEX "ReaEvent_leadId_createdAt_idx" ON "ReaEvent"("leadId", "createdAt");
