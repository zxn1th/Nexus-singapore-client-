-- CreateTable: flats the user asked NEXUS to watch (daily brief reports value changes)
CREATE TABLE "FlatWatch" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "town" TEXT NOT NULL,
    "flatType" TEXT NOT NULL,
    "street" TEXT,
    "block" TEXT,
    "lastMedian" INTEGER,
    "lastP25" INTEGER,
    "lastP75" INTEGER,
    "lastSalesN" INTEGER,
    "lastRentMedian" INTEGER,
    "lastLatestMonth" TEXT,
    "lastCheckedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE INDEX "FlatWatch_workspaceId_idx" ON "FlatWatch"("workspaceId");
CREATE UNIQUE INDEX "FlatWatch_workspaceId_town_flatType_street_block_key" ON "FlatWatch"("workspaceId", "town", "flatType", "street", "block");
