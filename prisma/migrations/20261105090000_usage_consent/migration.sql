-- CreateTable
CREATE TABLE "UsageTelemetry" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'device',
    "consent" BOOLEAN,
    "consentAt" DATETIME,
    "telemetryId" TEXT,
    "firstStartAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentEvents" TEXT NOT NULL DEFAULT '',
    "updatedAt" DATETIME NOT NULL
);
