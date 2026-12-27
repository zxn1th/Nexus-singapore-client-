-- Reel auto-import (Owner only): a log of source videos looked at, an on/off switch per
-- workspace, and the posted-reel clean-up log (clean-up is OFF until the Owner switches it on).
-- New tables only; no existing table or row is changed.

-- CreateTable
CREATE TABLE "ReelAutoImport" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "sourcePath" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "mtimeMs" REAL NOT NULL,
    "sha256" TEXT,
    "status" TEXT NOT NULL,
    "reason" TEXT,
    "title" TEXT,
    "libraryItemId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ReelAutoImportSettings" (
    "workspaceId" TEXT NOT NULL PRIMARY KEY,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedBy" TEXT,
    "lastScanAt" DATETIME,
    "lastScanSummary" TEXT,
    "cleanupEnabled" BOOLEAN NOT NULL DEFAULT false,
    "lastCleanupOn" TEXT,
    "lastCleanupSummary" TEXT,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ReelCleanup" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "libraryItemId" TEXT,
    "videoName" TEXT NOT NULL,
    "postedOn" TEXT,
    "status" TEXT NOT NULL,
    "bytesFreed" REAL NOT NULL DEFAULT 0,
    "freeGbAfter" REAL,
    "output" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX "ReelAutoImport_workspaceId_createdAt_idx" ON "ReelAutoImport"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "ReelAutoImport_workspaceId_sha256_idx" ON "ReelAutoImport"("workspaceId", "sha256");

-- CreateIndex
CREATE UNIQUE INDEX "ReelAutoImport_workspaceId_sourcePath_sizeBytes_mtimeMs_key" ON "ReelAutoImport"("workspaceId", "sourcePath", "sizeBytes", "mtimeMs");

-- CreateIndex
CREATE INDEX "ReelCleanup_workspaceId_createdAt_idx" ON "ReelCleanup"("workspaceId", "createdAt");

