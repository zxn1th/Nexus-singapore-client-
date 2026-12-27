import "./lib/test-db.mjs";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import {
  evaluateSubscription,
  calculateSubscriptionPeriod,
  getValidatedInstagramUrl,
  isUserConfiguredAdmin,
  requireActiveSubscription,
  SubscriptionAccessError,
} from "../lib/auth/subscription.ts";
import {
  approveAndActivateUser,
  renewUserSubscription,
  revokeUserSubscription,
  suspendUser,
  unsuspendUser,
  banUser,
  unbanUser,
  updateUserNote,
  getAdminOverview,
  listUsersForAdmin,
  listAuditLogs,
  getUserDetailForAdmin,
} from "../lib/auth/admin-service.ts";

// Never look up a fixture identity using Firebase credentials from the shell.
process.env.NEXUS_CASE_DEMO = "1";
const db = new PrismaClient();

async function runTests() {
  console.log("=== STARTING NEXUS SUBSCRIPTION GATE & ADMIN SUITE ===");

  // ---------------------------------------------------------
  // Test Set 1: Pure Evaluation Rules (Fail-closed)
  // ---------------------------------------------------------
  console.log("\n[1] Testing Pure Evaluation Rules (Fail-Closed)...");

  // A. Null/undefined/empty fails closed
  assert.equal(evaluateSubscription(null).hasActiveSubscription, false);
  assert.equal(evaluateSubscription({}).hasActiveSubscription, false);

  // B. Default new signup / backfilled user (PENDING_APPROVAL + INACTIVE)
  const pendingUser = {
    accessStatus: "PENDING_APPROVAL",
    subscriptionStatus: "INACTIVE",
    subscriptionExpiresAt: null,
  };
  const evalPending = evaluateSubscription(pendingUser);
  assert.equal(evalPending.hasActiveSubscription, false);
  assert.equal(evalPending.reason, "PENDING_APPROVAL");

  // C. Active status but no expiry date fails closed
  const noExpiryUser = {
    accessStatus: "ACTIVE",
    subscriptionStatus: "ACTIVE",
    subscriptionExpiresAt: null,
  };
  assert.equal(evaluateSubscription(noExpiryUser).hasActiveSubscription, false);

  // D. Stored status ACTIVE but expiry in the PAST fails closed immediately
  const expiredUser = {
    accessStatus: "ACTIVE",
    subscriptionStatus: "ACTIVE",
    subscriptionExpiresAt: new Date(Date.now() - 3600 * 1000), // 1 hour ago
  };
  const evalExpired = evaluateSubscription(expiredUser);
  assert.equal(evalExpired.hasActiveSubscription, false);
  assert.equal(evalExpired.reason, "SUBSCRIPTION_EXPIRED");

  // E. Valid active subscription with future expiry passes
  const validActiveUser = {
    accessStatus: "ACTIVE",
    subscriptionStatus: "ACTIVE",
    subscriptionExpiresAt: new Date(Date.now() + 30 * 24 * 3600 * 1000), // +30 days
  };
  const evalActive = evaluateSubscription(validActiveUser);
  assert.equal(evalActive.hasActiveSubscription, true);
  assert.equal(evalActive.reason, "ACTIVE");

  // F. Rejected user fails closed
  const rejectedUser = {
    accessStatus: "REJECTED",
    subscriptionStatus: "INACTIVE",
    subscriptionExpiresAt: null,
  };
  assert.equal(evaluateSubscription(rejectedUser).hasActiveSubscription, false);
  assert.equal(evaluateSubscription(rejectedUser).reason, "REJECTED");

  // G. Revoked subscription fails closed even with future date
  const revokedUser = {
    accessStatus: "ACTIVE",
    subscriptionStatus: "REVOKED",
    subscriptionExpiresAt: new Date(Date.now() + 30 * 24 * 3600 * 1000),
  };
  assert.equal(evaluateSubscription(revokedUser).hasActiveSubscription, false);
  assert.equal(evaluateSubscription(revokedUser).reason, "REVOKED");

  // H. Suspended and banned accounts fail closed
  const suspendedUser = {
    accessStatus: "SUSPENDED",
    subscriptionStatus: "ACTIVE",
    subscriptionExpiresAt: new Date(Date.now() + 30 * 24 * 3600 * 1000),
  };
  assert.equal(evaluateSubscription(suspendedUser).hasActiveSubscription, false);
  assert.equal(evaluateSubscription(suspendedUser).reason, "SUSPENDED");

  const bannedUser = {
    accessStatus: "BANNED",
    subscriptionStatus: "ACTIVE",
    subscriptionExpiresAt: new Date(Date.now() + 30 * 24 * 3600 * 1000),
  };
  assert.equal(evaluateSubscription(bannedUser).hasActiveSubscription, false);
  assert.equal(evaluateSubscription(bannedUser).reason, "BANNED");

  console.log("PASS · Pure evaluation rules fail-closed on all edge cases.");

  // ---------------------------------------------------------
  // Test Set 2: Calendar-Aware Date Calculations
  // ---------------------------------------------------------
  console.log("\n[2] Testing Subscription Period Calculation...");

  const baseDate = new Date("2026-01-31T12:00:00Z");
  const period = calculateSubscriptionPeriod(null, 1, baseDate);
  assert.equal(period.startAt.toISOString(), baseDate.toISOString());
  // Jan 31 + 1 month in standard calendar ends Feb 28
  assert.equal(period.expiresAt.getUTCMonth(), 1); // February (0-indexed)
  assert.equal(period.expiresAt.getUTCDate(), 28);

  // Renewal with future expiry extends from future expiry
  const futureDate = new Date(Date.now() + 10 * 24 * 3600 * 1000);
  const extendedPeriod = calculateSubscriptionPeriod(futureDate, 1);
  assert.ok(extendedPeriod.expiresAt.getTime() > futureDate.getTime());

  // Renewal with past expiry extends from current server time
  const pastDate = new Date(Date.now() - 10 * 24 * 3600 * 1000);
  const fromNowPeriod = calculateSubscriptionPeriod(pastDate, 1);
  assert.ok(fromNowPeriod.startAt.getTime() >= Date.now() - 2000);

  console.log("PASS · Calendar-aware monthly periods & edge cases handled accurately.");

  // ---------------------------------------------------------
  // Test Set 3: Instagram URL & Configuration Validation
  // ---------------------------------------------------------
  console.log("\n[3] Testing Instagram URL Validation...");

  assert.equal(getValidatedInstagramUrl("https://instagram.com/nexus_official").url, "https://instagram.com/nexus_official");
  assert.equal(getValidatedInstagramUrl("http://insecure.com").url, null, "HTTP must be rejected");
  assert.equal(getValidatedInstagramUrl("javascript:alert(1)").url, null, "Malicious URL rejected");
  assert.equal(getValidatedInstagramUrl("").url, null, "Empty string returns null");
  assert.equal(getValidatedInstagramUrl(undefined).url, null, "Undefined returns null");

  console.log("PASS · External contact URL validated strictly (HTTPS only).");

  // ---------------------------------------------------------
  // Test Set 4: Admin Bootstrap & Role Checks
  // ---------------------------------------------------------
  console.log("\n[4] Testing Admin Bootstrap Logic...");

  process.env.NEXUS_ADMIN_EMAIL = "karthik.admin@nexusaios.space";
  process.env.NEXUS_ADMIN_UID = "admin_uid_karthik_123";

  assert.equal(isUserConfiguredAdmin({ email: "karthik.admin@nexusaios.space", id: "other" }), false);
  assert.equal(isUserConfiguredAdmin({ email: "random@nexusaios.space", id: "admin_uid_karthik_123" }), false);
  assert.equal(isUserConfiguredAdmin({ firebaseUid: "admin_uid_karthik_123" }), true);
  assert.equal(isUserConfiguredAdmin({ email: "attacker@nexusaios.space", id: "attacker_uid" }), false);
  assert.equal(isUserConfiguredAdmin({ email: "", id: "" }), false);

  console.log("PASS · Admin bootstrap respects server configuration securely.");

  // ---------------------------------------------------------
  // Test Set 5: Database Lifecycle & Audit Mutations
  // ---------------------------------------------------------
  console.log("\n[5] Testing Database Admin Lifecycle & Audit Log...");

  const timestamp = Date.now();
  const testAdminId = `admin_${timestamp}`;
  const testUserId = `user_${timestamp}`;

  // Create test admin and target user
  await db.user.create({
    data: {
      id: testAdminId,
      firebaseUid: testAdminId,
      email: `admin_${timestamp}@nexus.invalid`,
      displayName: "Karthik Admin",
      isAdmin: true,
      accessStatus: "ACTIVE",
      subscriptionStatus: "ACTIVE",
      subscriptionExpiresAt: new Date(Date.now() + 365 * 24 * 3600 * 1000),
      settings: { create: {} },
    },
  });

  await db.user.create({
    data: {
      id: testUserId,
      firebaseUid: testUserId,
      email: `user_${timestamp}@nexus.invalid`,
      displayName: "Subscriber Bob",
      passwordHash: "fixture-private-field",
      sessionsValidAfter: new Date(0),
      isAdmin: false,
      accessStatus: "PENDING_APPROVAL",
      subscriptionStatus: "INACTIVE",
      settings: { create: {} },
    },
  });

  // Check 5A: Newly created user fails gate
  await assert.rejects(
    async () => {
      await requireActiveSubscription(testUserId);
    },
    (err) => {
      assert.ok(err instanceof SubscriptionAccessError);
      assert.equal(err.code, "SUBSCRIPTION_REQUIRED");
      assert.equal(err.accessStatus, "PENDING_APPROVAL");
      return true;
    },
    "Pending user must be denied access"
  );

  // Check 5B: Approve and Activate (1 Month)
  const approved = await approveAndActivateUser(testAdminId, testUserId, {
    note: "Paid via Instagram invoice #9901",
  });
  assert.equal(approved.accessStatus, "ACTIVE");
  assert.equal(approved.subscriptionStatus, "ACTIVE");
  assert.ok(approved.subscriptionExpiresAt);
  assert.ok(new Date(approved.subscriptionExpiresAt).getTime() > Date.now());

  // Target user should now pass requireActiveSubscription!
  const allowed = await requireActiveSubscription(testUserId);
  assert.equal(allowed.isAllowed, true);

  // Verify Audit Log was recorded
  const auditLogs = await listAuditLogs({ targetUserId: testUserId });
  assert.ok(auditLogs.logs.length >= 1);
  const approveLog = auditLogs.logs.find((l) => l.action === "APPROVE_AND_ACTIVATE");
  assert.ok(approveLog);
  assert.equal(approveLog.actorId, testAdminId);
  const parsedNewState = JSON.parse(approveLog.newState);
  assert.equal(parsedNewState.accessStatus, "ACTIVE");
  assert.equal(parsedNewState.subscriptionStatus, "ACTIVE");

  // Check 5C: Renew Subscription (extends 1 month)
  const priorExpiry = approved.subscriptionExpiresAt.getTime();
  const renewed = await renewUserSubscription(testAdminId, testUserId, {
    note: "Monthly renewal via Instagram",
  });
  assert.ok(renewed.subscriptionExpiresAt.getTime() > priorExpiry);

  // Check 5D: Revoke Subscription
  const revoked = await revokeUserSubscription(testAdminId, testUserId, {
    reason: "Chargeback or policy cancellation",
  });
  assert.equal(revoked.subscriptionStatus, "REVOKED");

  // Immediately denied on next check!
  await assert.rejects(
    async () => {
      await requireActiveSubscription(testUserId);
    },
    (err) => {
      assert.ok(err instanceof SubscriptionAccessError);
      assert.equal(err.code, "SUBSCRIPTION_REQUIRED");
      assert.equal(err.subscriptionStatus, "REVOKED");
      return true;
    },
    "Revoked user must immediately be denied access"
  );

  // Check 5E: Suspend and Unsuspend
  await suspendUser(testAdminId, testUserId, { reason: "Terms review" });
  let userRecord = await db.user.findUnique({ where: { id: testUserId } });
  assert.equal(userRecord.accessStatus, "SUSPENDED");

  await unsuspendUser(testAdminId, testUserId, { note: "Review cleared" });
  userRecord = await db.user.findUnique({ where: { id: testUserId } });
  assert.equal(userRecord.accessStatus, "ACTIVE");

  // Check 5F: Ban and Unban
  await banUser(testAdminId, testUserId, { reason: "Prohibited activity" });
  userRecord = await db.user.findUnique({ where: { id: testUserId } });
  assert.equal(userRecord.accessStatus, "BANNED");

  await unbanUser(testAdminId, testUserId, { note: "Reinstated" });
  userRecord = await db.user.findUnique({ where: { id: testUserId } });
  assert.equal(userRecord.accessStatus, "PENDING_APPROVAL", "Unbanning safely restores to pending approval rather than free active subscription");

  // Check 5G: Update Admin Note
  await updateUserNote(testAdminId, testUserId, "VIP customer on Instagram @bob_ai");
  userRecord = await db.user.findUnique({ where: { id: testUserId } });
  assert.equal(userRecord.accessReason, "VIP customer on Instagram @bob_ai");

  // Check 5H: Self-Revocation Protection (Admin cannot revoke self)
  await assert.rejects(
    async () => {
      await revokeUserSubscription(testAdminId, testAdminId, { reason: "Self test" });
    },
    (err) => {
      assert.ok(err.message.includes("cannot modify your own"));
      return true;
    },
    "Admin must be protected against self-revocation"
  );

  console.log("PASS · Database lifecycle mutations, audit logs, and self-lockout guards verified.");

  // ---------------------------------------------------------
  // Test Set 6: Overview Stats Aggregation & User Directory
  // ---------------------------------------------------------
  console.log("\n[6] Testing Admin Overview Stats & Pagination...");

  const overview = await getAdminOverview();
  assert.ok(overview.totalUsers >= 2);
  assert.ok(typeof overview.pendingApprovals === "number");
  assert.ok(typeof overview.activeSubscriptions === "number");
  assert.ok(typeof overview.expiredSubscriptions === "number");

  const userList = await listUsersForAdmin({
    page: 1,
    pageSize: 10,
    search: `user_${timestamp}`,
  });
  assert.equal(userList.users.length, 1);
  assert.equal(userList.users[0].id, testUserId);
  const detail = await getUserDetailForAdmin(testUserId);
  for (const record of [approved, renewed, revoked, detail.user, userList.users[0]]) {
    assert.equal(Object.hasOwn(record, "passwordHash"), false, "admin response excludes password hashes");
    assert.equal(Object.hasOwn(record, "sessionsValidAfter"), false, "admin response excludes session cutoffs");
  }
  assert.equal(JSON.stringify(detail).includes("fixture-private-field"), false);
  const stored = await db.user.findUniqueOrThrow({ where: { id: testUserId } });
  assert.equal(stored.passwordHash, "fixture-private-field", "admin changes preserve credentials");

  console.log("PASS · Real-time overview aggregation and bounded user search passed.");

  // ---------------------------------------------------------
  // Clean up test data
  // ---------------------------------------------------------
  await db.adminAuditLog.deleteMany({
    where: {
      OR: [{ actorId: testAdminId }, { targetUserId: testUserId }],
    },
  });
  await db.userSettings.deleteMany({
    where: { userId: { in: [testAdminId, testUserId] } },
  });
  await db.user.deleteMany({
    where: { id: { in: [testAdminId, testUserId] } },
  });

  console.log("\n=== ALL NEXUS SUBSCRIPTION GATE & ADMIN TESTS PASSED ===");
}

runTests()
  .catch((err) => {
    console.error("FATAL TEST FAILURE:", err);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
