-- Winning Product Finder (owner-only test feature): products, saved products, searches, what was
-- sent to Business Systems, supplier message drafts, and a feature switch. New tables only: no
-- existing table or row is changed. Rows are deleted with their workspace.

-- CreateTable
CREATE TABLE "FinderProduct" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "niche" TEXT NOT NULL,
    "score" INTEGER,
    "verdict" TEXT,
    "saturation" TEXT,
    "priceLow" REAL,
    "priceHigh" REAL,
    "dataJson" TEXT NOT NULL DEFAULT '{}',
    "checkedAt" DATETIME,
    "searchId" TEXT,
    "createdBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "FinderProduct_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "FinderSaved" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FinderSaved_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "FinderSaved_productId_fkey" FOREIGN KEY ("productId") REFERENCES "FinderProduct" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "FinderSearch" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "filtersJson" TEXT NOT NULL DEFAULT '{}',
    "outcome" TEXT NOT NULL,
    "found" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FinderSearch_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "FinderHandoff" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "systemKey" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "itemsJson" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "FinderHandoff_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "FinderHandoff_productId_fkey" FOREIGN KEY ("productId") REFERENCES "FinderProduct" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "FinderSupplierMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "toEmail" TEXT,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "pendingActionId" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "FinderSupplierMessage_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "FinderSupplierMessage_productId_fkey" FOREIGN KEY ("productId") REFERENCES "FinderProduct" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "FeatureSwitch" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "mode" TEXT NOT NULL,
    "updatedBy" TEXT,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE INDEX "FinderProduct_workspaceId_score_idx" ON "FinderProduct"("workspaceId", "score");

-- CreateIndex
CREATE UNIQUE INDEX "FinderProduct_workspaceId_slug_key" ON "FinderProduct"("workspaceId", "slug");

-- CreateIndex
CREATE INDEX "FinderSaved_workspaceId_userId_idx" ON "FinderSaved"("workspaceId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "FinderSaved_productId_userId_key" ON "FinderSaved"("productId", "userId");

-- CreateIndex
CREATE INDEX "FinderSearch_workspaceId_createdAt_idx" ON "FinderSearch"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "FinderHandoff_workspaceId_systemKey_idx" ON "FinderHandoff"("workspaceId", "systemKey");

-- CreateIndex
CREATE UNIQUE INDEX "FinderHandoff_productId_systemKey_key" ON "FinderHandoff"("productId", "systemKey");

-- CreateIndex
CREATE INDEX "FinderSupplierMessage_workspaceId_productId_idx" ON "FinderSupplierMessage"("workspaceId", "productId");

