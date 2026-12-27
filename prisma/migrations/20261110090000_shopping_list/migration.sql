-- CreateTable: shopping list items (FairPrice list)
CREATE TABLE "ShoppingListItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "quantity" TEXT,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "addedByUserId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable: weekly shopping list reminder
CREATE TABLE "ShoppingListSettings" (
    "workspaceId" TEXT NOT NULL PRIMARY KEY,
    "reminderDay" INTEGER,
    "reminderTime" TEXT,
    "lastRemindedOn" TEXT,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "ShoppingListItem_workspaceId_nameKey_key" ON "ShoppingListItem"("workspaceId", "nameKey");
CREATE INDEX "ShoppingListItem_workspaceId_done_idx" ON "ShoppingListItem"("workspaceId", "done");
