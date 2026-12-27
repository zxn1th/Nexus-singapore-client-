-- CreateTable
CREATE TABLE "ReelSettings" (
    "workspaceId" TEXT NOT NULL PRIMARY KEY,
    "autoApprove" BOOLEAN NOT NULL DEFAULT false,
    "autoApproveBy" TEXT,
    "captionFooter" TEXT,
    "updatedAt" DATETIME NOT NULL
);
