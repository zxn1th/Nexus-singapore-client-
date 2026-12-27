-- CreateTable: trade pack on/off switch per workspace (pack contents live in code)
CREATE TABLE "TradePackSettings" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "packKey" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "enabledBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "TradePackSettings_workspaceId_packKey_key" ON "TradePackSettings"("workspaceId", "packKey");
