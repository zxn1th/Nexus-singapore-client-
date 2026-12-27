-- AlterTable User with Subscription and Admin fields
ALTER TABLE "User" ADD COLUMN "accessStatus" TEXT NOT NULL DEFAULT 'PENDING_APPROVAL';
ALTER TABLE "User" ADD COLUMN "subscriptionStatus" TEXT NOT NULL DEFAULT 'INACTIVE';
ALTER TABLE "User" ADD COLUMN "subscriptionStartedAt" DATETIME;
ALTER TABLE "User" ADD COLUMN "subscriptionExpiresAt" DATETIME;
ALTER TABLE "User" ADD COLUMN "subscriptionPlan" TEXT DEFAULT 'monthly';
ALTER TABLE "User" ADD COLUMN "approvedAt" DATETIME;
ALTER TABLE "User" ADD COLUMN "approvedBy" TEXT;
ALTER TABLE "User" ADD COLUMN "lastAccessChangeAt" DATETIME;
ALTER TABLE "User" ADD COLUMN "lastAccessChangedBy" TEXT;
ALTER TABLE "User" ADD COLUMN "accessReason" TEXT;
ALTER TABLE "User" ADD COLUMN "isAdmin" BOOLEAN NOT NULL DEFAULT 0;

-- CreateTable AdminAuditLog
CREATE TABLE "AdminAuditLog" (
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

-- CreateIndex
CREATE INDEX "User_accessStatus_idx" ON "User"("accessStatus");
CREATE INDEX "User_subscriptionStatus_idx" ON "User"("subscriptionStatus");
CREATE INDEX "User_subscriptionExpiresAt_idx" ON "User"("subscriptionExpiresAt");

-- CreateIndex
CREATE INDEX "AdminAuditLog_targetUserId_idx" ON "AdminAuditLog"("targetUserId");
CREATE INDEX "AdminAuditLog_actorId_idx" ON "AdminAuditLog"("actorId");
CREATE INDEX "AdminAuditLog_createdAt_idx" ON "AdminAuditLog"("createdAt");
CREATE INDEX "AdminAuditLog_action_idx" ON "AdminAuditLog"("action");

-- Safe Backfill: Ensure all existing users are set to safe non-active states
UPDATE "User"
SET "accessStatus" = 'PENDING_APPROVAL',
    "subscriptionStatus" = 'INACTIVE',
    "subscriptionExpiresAt" = NULL
WHERE "accessStatus" IS NULL OR "accessStatus" = '';
