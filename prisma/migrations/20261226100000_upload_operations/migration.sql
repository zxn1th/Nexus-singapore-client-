-- AlterTable
ALTER TABLE "CaseReminder" ADD COLUMN "deliveryBinding" TEXT;

-- CreateTable
CREATE TABLE "CaseUploadOperation" (
    "caseId" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "originalOperation" TEXT NOT NULL,

    PRIMARY KEY ("caseId", "operation"),
    CONSTRAINT "CaseUploadOperation_caseId_originalOperation_fkey" FOREIGN KEY ("caseId", "originalOperation") REFERENCES "CaseUpload" ("caseId", "operation") ON DELETE CASCADE ON UPDATE CASCADE
);

-- Each original key also occupies the new replay ledger.
INSERT INTO "CaseUploadOperation" ("caseId","operation","originalOperation")
 SELECT "caseId","operation","operation" FROM "CaseUpload";

-- Historical approvals did not bind a specific template configuration.
UPDATE "CaseReminder" SET "status"='CANCELLED',"sealedLink"=NULL
 WHERE "status" IN ('DRAFT','APPROVED','FAILED') AND "sealedLink" IS NOT NULL;
