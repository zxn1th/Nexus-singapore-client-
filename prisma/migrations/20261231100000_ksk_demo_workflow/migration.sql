ALTER TABLE "ImmigrationCase" ADD COLUMN "kskVersion" TEXT;
ALTER TABLE "ImmigrationCase" ADD COLUMN "kskDeadline" DATETIME;
ALTER TABLE "ImmigrationCase" ADD COLUMN "kskResponse" JSONB;
ALTER TABLE "ImmigrationCase" ADD COLUMN "kskApprovedPackId" TEXT;
ALTER TABLE "ImmigrationCase" ADD COLUMN "kskApprovedRevision" INTEGER;
ALTER TABLE "ImmigrationCase" ADD COLUMN "kskApprovedBy" TEXT;
ALTER TABLE "ImmigrationCase" ADD COLUMN "kskApprovedAt" DATETIME;
