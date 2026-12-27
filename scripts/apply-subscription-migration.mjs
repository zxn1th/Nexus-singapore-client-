import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dbPath = path.resolve(process.cwd(), "prisma/nexus.db");
console.log("Applying subscription migration to:", dbPath);
const db = new DatabaseSync(dbPath);

// Check if columns already exist on User table
const tableInfo = db.prepare("PRAGMA table_info('User')").all();
const existingCols = new Set(tableInfo.map((col) => col.name));

console.log("Current User table columns:", Array.from(existingCols).join(", "));

const colsToAdd = [
  { name: "accessStatus", def: "TEXT NOT NULL DEFAULT 'PENDING_APPROVAL'" },
  { name: "subscriptionStatus", def: "TEXT NOT NULL DEFAULT 'INACTIVE'" },
  { name: "subscriptionStartedAt", def: "DATETIME" },
  { name: "subscriptionExpiresAt", def: "DATETIME" },
  { name: "subscriptionPlan", def: "TEXT DEFAULT 'monthly'" },
  { name: "approvedAt", def: "DATETIME" },
  { name: "approvedBy", def: "TEXT" },
  { name: "lastAccessChangeAt", def: "DATETIME" },
  { name: "lastAccessChangedBy", def: "TEXT" },
  { name: "accessReason", def: "TEXT" },
  { name: "isAdmin", def: "BOOLEAN NOT NULL DEFAULT 0" },
];

for (const col of colsToAdd) {
  if (!existingCols.has(col.name)) {
    console.log(`Adding column ${col.name}...`);
    db.exec(`ALTER TABLE "User" ADD COLUMN "${col.name}" ${col.def};`);
  } else {
    console.log(`Column ${col.name} already exists.`);
  }
}

// Create AdminAuditLog table if not exists
console.log("Creating AdminAuditLog table...");
db.exec(`
CREATE TABLE IF NOT EXISTS "AdminAuditLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "actorId" TEXT NOT NULL,
    "actorEmail" TEXT,
    "targetUserId" TEXT NOT NULL,
    "targetUserEmail" TEXT,
    "action" TEXT NOT NULL,
    "previousState" TEXT,
    "newState" TEXT,
    "reason" TEXT,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "result" TEXT NOT NULL DEFAULT 'SUCCESS',
    "errorMessage" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);

// Create Indexes
console.log("Creating indexes...");
db.exec(`
CREATE INDEX IF NOT EXISTS "User_accessStatus_idx" ON "User"("accessStatus");
CREATE INDEX IF NOT EXISTS "User_subscriptionStatus_idx" ON "User"("subscriptionStatus");
CREATE INDEX IF NOT EXISTS "User_subscriptionExpiresAt_idx" ON "User"("subscriptionExpiresAt");
CREATE INDEX IF NOT EXISTS "AdminAuditLog_targetUserId_idx" ON "AdminAuditLog"("targetUserId");
CREATE INDEX IF NOT EXISTS "AdminAuditLog_actorId_idx" ON "AdminAuditLog"("actorId");
CREATE INDEX IF NOT EXISTS "AdminAuditLog_createdAt_idx" ON "AdminAuditLog"("createdAt");
CREATE INDEX IF NOT EXISTS "AdminAuditLog_action_idx" ON "AdminAuditLog"("action");
`);

// Safe Backfill: All users default to PENDING_APPROVAL and INACTIVE
console.log("Executing safe backfill for existing users...");
const updateRes = db.prepare(`
  UPDATE "User"
  SET "accessStatus" = 'PENDING_APPROVAL',
      "subscriptionStatus" = 'INACTIVE',
      "subscriptionExpiresAt" = NULL
  WHERE "accessStatus" IS NULL OR "accessStatus" = '' OR "accessStatus" = 'PENDING_APPROVAL'
`).run();
console.log("Backfill completed. Rows affected:", updateRes.changes);

// Verify users
const count = db.prepare("SELECT COUNT(*) as total FROM User").get();
console.log(`Total users in DB: ${count.total}`);
const sampleUsers = db.prepare("SELECT id, email, accessStatus, subscriptionStatus, isAdmin FROM User LIMIT 5").all();
console.log("Sample users post-migration:", sampleUsers);

db.close();
console.log("Migration executed successfully!");
