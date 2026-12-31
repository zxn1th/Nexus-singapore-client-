ALTER TABLE "ImmigrationCase" ADD COLUMN "intakeProfile" JSONB;
ALTER TABLE "ImmigrationCase" ADD COLUMN "followUpAt" DATETIME;
ALTER TABLE "ImmigrationCase" ADD COLUMN "followUpBy" TEXT;
CREATE INDEX "ImmigrationCase_followUpAt_idx" ON "ImmigrationCase"("followUpAt");
ALTER TABLE "CaseDocument" ADD COLUMN "expiresOn" TEXT;
