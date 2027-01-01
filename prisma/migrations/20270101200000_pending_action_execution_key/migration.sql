ALTER TABLE "PendingAction" ADD COLUMN "executionKey" TEXT;
CREATE UNIQUE INDEX "PendingAction_executionKey_key" ON "PendingAction"("executionKey");

-- Earlier Xero proposals did not verify the bill, bank account or organisation.
UPDATE "PendingAction"
SET "status" = 'EXPIRED', "errorMessage" = 'Request a new approval for the verified Xero bill and bank account.'
WHERE "connectorKey" = 'xero'
  AND "toolKey" = 'record_supplier_payment'
  AND "status" IN ('PENDING', 'APPROVED');
