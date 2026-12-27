-- AlterTable
ALTER TABLE "ToolExecution" ADD COLUMN "actorUserId" TEXT;
ALTER TABLE "ToolExecution" ADD COLUMN "approvedActionId" TEXT;
ALTER TABLE "ToolExecution" ADD COLUMN "approvedByUserId" TEXT;
ALTER TABLE "ToolExecution" ADD COLUMN "correlationId" TEXT;

-- CreateIndex
CREATE INDEX "ToolExecution_correlationId_idx" ON "ToolExecution"("correlationId");
