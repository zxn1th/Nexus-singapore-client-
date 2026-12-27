-- AlterTable User with 3-Day Free Trial fields
ALTER TABLE "User" ADD COLUMN "trialStartedAt" DATETIME;
ALTER TABLE "User" ADD COLUMN "trialEndsAt" DATETIME;
ALTER TABLE "User" ADD COLUMN "trialGrantedBy" TEXT;
ALTER TABLE "User" ADD COLUMN "trialReason" TEXT;

-- CreateIndex
CREATE INDEX "User_trialEndsAt_idx" ON "User"("trialEndsAt");
