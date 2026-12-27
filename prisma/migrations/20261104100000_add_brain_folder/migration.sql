-- CreateTable
CREATE TABLE "BrainFolderSettings" (
    "workspaceId" TEXT NOT NULL PRIMARY KEY,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "folderPath" TEXT,
    "enabledBy" TEXT,
    "lastSyncAt" DATETIME,
    "lastError" TEXT,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "BrainFolderFile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "relPath" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "mtimeMs" REAL NOT NULL,
    "contentHash" TEXT,
    "documentId" TEXT,
    "ownsDocument" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL,
    "errorMessage" TEXT,
    "syncedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX "BrainFolderFile_workspaceId_idx" ON "BrainFolderFile"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "BrainFolderFile_workspaceId_relPath_key" ON "BrainFolderFile"("workspaceId", "relPath");
