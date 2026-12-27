-- AlterTable
ALTER TABLE "ReelSettings" ADD COLUMN "cloudPosting" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "ScheduledPost" ADD COLUMN "cloudSyncedAt" DATETIME;

-- CreateTable
CREATE TABLE "CloudMedia" (
    "filePath" TEXT NOT NULL PRIMARY KEY,
    "sha256" TEXT NOT NULL,
    "cloudPath" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
