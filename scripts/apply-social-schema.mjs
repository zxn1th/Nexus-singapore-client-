import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { execSync } from "node:child_process";

const dbPath = path.resolve(process.cwd(), "prisma/nexus.db");
const db = new DatabaseSync(dbPath);

console.log("Applying additive migration to:", dbPath);

db.exec(`
CREATE TABLE IF NOT EXISTS "SocialBrandProfile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "brandName" TEXT,
    "platforms" TEXT,
    "contentGoals" TEXT,
    "targetAudience" TEXT,
    "voiceTone" TEXT,
    "preferredLanguage" TEXT NOT NULL DEFAULT 'en',
    "avoidPhrases" TEXT,
    "approvedClaims" TEXT,
    "contentPillars" TEXT,
    "callsToAction" TEXT,
    "formattingNotes" TEXT,
    "youtubeChannelName" TEXT,
    "instagramHandle" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SocialBrandProfile_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "SocialBrandProfile_workspaceId_key" ON "SocialBrandProfile"("workspaceId");
CREATE INDEX IF NOT EXISTS "SocialBrandProfile_workspaceId_idx" ON "SocialBrandProfile"("workspaceId");

CREATE TABLE IF NOT EXISTS "SocialContentDraft" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "structuredData" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "scheduledFor" DATETIME,
    "createdById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SocialContentDraft_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "SocialContentDraft_workspaceId_idx" ON "SocialContentDraft"("workspaceId");
CREATE INDEX IF NOT EXISTS "SocialContentDraft_platform_idx" ON "SocialContentDraft"("platform");
CREATE INDEX IF NOT EXISTS "SocialContentDraft_contentType_idx" ON "SocialContentDraft"("contentType");
CREATE INDEX IF NOT EXISTS "SocialContentDraft_status_idx" ON "SocialContentDraft"("status");
`);

console.log("Additive tables created successfully.");

// Generate Prisma Client
const nodeExe = "C:\\Users\\BEING HUMAN\\AppData\\Local\\Programs\\Python\\Python312\\Lib\\site-packages\\playwright\\driver\\node.exe";
console.log("Regenerating Prisma client...");
execSync(`"${nodeExe}" ./node_modules/prisma/build/index.js generate`, { stdio: "inherit" });
console.log("Prisma client regenerated successfully.");
