-- CreateTable: the user's PayNow details and invoice numbering
CREATE TABLE "InvoiceSettings" (
    "workspaceId" TEXT NOT NULL PRIMARY KEY,
    "businessName" TEXT NOT NULL,
    "proxyType" TEXT NOT NULL,
    "proxyValue" TEXT NOT NULL,
    "address" TEXT,
    "prefix" TEXT NOT NULL DEFAULT 'INV-',
    "nextNumber" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable: invoices
CREATE TABLE "Invoice" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "customerContact" TEXT,
    "itemsJson" TEXT NOT NULL,
    "total" REAL NOT NULL,
    "issuedOn" TEXT NOT NULL,
    "dueOn" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'UNPAID',
    "paidOn" TEXT,
    "notes" TEXT,
    "remindedStages" TEXT NOT NULL DEFAULT '',
    "createdByUserId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_workspaceId_number_key" ON "Invoice"("workspaceId", "number");
CREATE INDEX "Invoice_workspaceId_status_dueOn_idx" ON "Invoice"("workspaceId", "status", "dueOn");
