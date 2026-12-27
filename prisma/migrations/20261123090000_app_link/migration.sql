-- CreateTable: the NEXUS phone app paired with this PC
CREATE TABLE "AppLinkSettings" (
    "workspaceId" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "paired" BOOLEAN NOT NULL DEFAULT false,
    "phoneLabel" TEXT,
    "conversationId" TEXT,
    "pairedAt" DATETIME,
    "updatedAt" DATETIME NOT NULL
);
