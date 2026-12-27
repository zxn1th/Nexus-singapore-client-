-- CreateTable
CREATE TABLE "ReelLibraryItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "caption" TEXT,
    "series" TEXT,
    "episode" INTEGER,
    "onHold" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE INDEX "ReelLibraryItem_workspaceId_idx" ON "ReelLibraryItem"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "ReelLibraryItem_workspaceId_originalName_sizeBytes_key" ON "ReelLibraryItem"("workspaceId", "originalName", "sizeBytes");
