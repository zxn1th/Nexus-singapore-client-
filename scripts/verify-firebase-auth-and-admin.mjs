import "./lib/test-db.mjs";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { safeReturnPath } from "../lib/auth/types.ts";
import { isUserConfiguredAdmin } from "../lib/auth/subscription.ts";
import { syncIdentity } from "../lib/auth/server.ts";
import { requireAdminUser, listUsersForAdmin } from "../lib/auth/admin-service.ts";
import { AuthFailure } from "../lib/auth/types.ts";

const db = new PrismaClient();

async function runVerification() {
  console.log("=== VERIFYING FIREBASE AUTH & ADMIN ACCESS INTEGRATION ===\n");

  // 1. safeReturnPath validation
  console.log("[1] Testing safeReturnPath for Admin Panel and App Routes...");
  assert.equal(safeReturnPath("/karthik-nexusai"), "/karthik-nexusai", "Direct admin panel route allowed");
  assert.equal(safeReturnPath("/karthik-nexusai?tab=users"), "/karthik-nexusai?tab=users", "Admin panel with tab params allowed");
  assert.equal(safeReturnPath("/app"), "/app", "Main app route allowed");
  assert.equal(safeReturnPath("/app/settings"), "/app/settings", "App settings allowed");
  assert.equal(safeReturnPath("https://malicious.org/phish"), "/app", "External URLs redirected to /app");
  assert.equal(safeReturnPath("//attacker.org/steal"), "/app", "Protocol relative URLs redirected to /app");
  assert.equal(safeReturnPath("javascript:alert(1)"), "/app", "Javascript URLs redirected to /app");
  assert.equal(safeReturnPath(null), "/app", "Null redirects to /app");
  console.log("PASS · safeReturnPath permits admin panel & protects against open redirects.\n");

  // 2. isUserConfiguredAdmin with Firebase custom claims & env vars
  console.log("[2] Testing isUserConfiguredAdmin with Claims and Server Env...");
  process.env.NEXUS_ADMIN_EMAIL = "karthik.admin@nexusaios.space, root@nexusai.local";
  process.env.NEXUS_ADMIN_UID = "firebase_admin_uid_999";

  assert.equal(isUserConfiguredAdmin({ email: "karthik.admin@nexusaios.space" }), false, "Email alone is ignored");
  assert.equal(isUserConfiguredAdmin({ email: "KARTHIK.ADMIN@NEXUSAIOS.SPACE" }), false, "Case cannot change access");
  assert.equal(isUserConfiguredAdmin({ email: "root@nexusai.local" }), false, "Secondary email alone is ignored");
  assert.equal(isUserConfiguredAdmin({ firebaseUid: "firebase_admin_uid_999" }), true, "Matches NEXUS_ADMIN_UID");
  assert.equal(isUserConfiguredAdmin({ claims: { admin: true } }), true, "Matches Firebase custom claim admin: true");
  assert.equal(isUserConfiguredAdmin({ claims: { role: "admin" } }), true, "Matches Firebase custom claim role: admin");
  assert.equal(isUserConfiguredAdmin({ claims: { isAdmin: true } }), true, "Matches Firebase custom claim isAdmin: true");
  assert.equal(isUserConfiguredAdmin({ role: "admin" }), true, "Matches user role: admin");
  assert.equal(isUserConfiguredAdmin({ username: "KarthikNexusAIOS" }), false, "A reserved username is never an access grant");
  assert.equal(isUserConfiguredAdmin({ email: "regular.user@example.com", firebaseUid: "user_uid_123" }), false, "Regular user is not admin");
  console.log("PASS · Admin detection requires provisioned claims, server grants or an immutable UID.\n");

  // 3. syncIdentity with existing user account linking (preventing unique constraint crashes)
  console.log("[3] Testing syncIdentity Account Linking & Provisioning...");
  const timestamp = Date.now();
  const preExistingEmail = `preexisting_${timestamp}@testnexus.io`;
  const initialUid = `temp_placeholder_${timestamp}`;
  const actualFirebaseUid = `firebase_real_uid_${timestamp}`;

  // Seed pre-existing user (like an invited or pre-seeded admin user)
  const seeded = await db.user.create({
    data: {
      firebaseUid: initialUid,
      email: preExistingEmail,
      displayName: "Pre-existing User",
      accessStatus: "PENDING_APPROVAL",
      subscriptionStatus: "INACTIVE",
      settings: { create: {} },
    },
  });
  assert.ok(seeded.id, "Pre-existing user created");

  // Now simulate Firebase Auth sign-in with actual Firebase UID
  const fakeClaims = {
    uid: actualFirebaseUid,
    email: preExistingEmail,
    email_verified: true,
    auth_time: Math.floor(Date.now() / 1000),
    firebase: { sign_in_provider: "password" },
  };

  await assert.rejects(syncIdentity(fakeClaims), (error) => error.status === 409);
  await assert.rejects(syncIdentity({ ...fakeClaims, email_verified: false }), (error) => [403, 409].includes(error.status));
  const syncedUser = await syncIdentity({ ...fakeClaims, uid: initialUid });
  assert.equal(syncedUser.id, seeded.id, "the provisioned identity still signs in");
  assert.equal(syncedUser.firebaseUid, initialUid, "Firebase UID cannot be silently replaced");
  console.log("PASS · A mailbox collision cannot transfer an existing row.");

  // 4. syncIdentity for Admin Firebase User
  console.log("[4] Testing syncIdentity for Admin User...");
  const adminEmail = `admin_${timestamp}@nexusaios.space`;
  process.env.NEXUS_ADMIN_EMAIL = adminEmail;

  const adminClaims = {
    uid: `firebase_admin_${timestamp}`,
    email: adminEmail,
    name: "Master Admin Karthik",
    email_verified: true,
    auth_time: Math.floor(Date.now() / 1000),
    firebase: { sign_in_provider: "google.com" },
    admin: true,
  };

  const syncedAdmin = await syncIdentity(adminClaims);
  assert.equal(syncedAdmin.isAdmin, true, "Admin status granted");
  assert.equal(syncedAdmin.accessStatus, "ACTIVE", "Admin accessStatus set to ACTIVE");
  assert.equal(syncedAdmin.subscriptionStatus, "ACTIVE", "Admin subscriptionStatus set to ACTIVE");
  assert.equal(syncedAdmin.isSubscriptionValid, true, "Admin subscription is valid");

  // Test Admin Panel Service access
  const verifiedAdmin = await requireAdminUser(syncedAdmin.id);
  assert.equal(verifiedAdmin.isAdmin, true, "requireAdminUser approves admin");

  const userList = await listUsersForAdmin({ page: 1, limit: 10 });
  assert.ok(Array.isArray(userList.users), "listUsersForAdmin executes successfully for admin");
  console.log("PASS · Admin user granted instant panel access and subscription gate clearance.\n");

  // 5. Non-admin access restriction to admin panel
  console.log("[5] Testing Non-Admin Rejection from Admin Panel...");
  const nonAdminClaims = {
    uid: `regular_user_${timestamp}`,
    email: `regular_${timestamp}@example.com`,
    email_verified: true,
    auth_time: Math.floor(Date.now() / 1000),
    firebase: { sign_in_provider: "password" },
  };
  const regularUser = await syncIdentity(nonAdminClaims);
  assert.equal(regularUser.isAdmin, false, "Regular user isAdmin is false");
  assert.equal(regularUser.trialStatus, "ACTIVE", "Regular user granted 72h free trial");

  await assert.rejects(
    async () => {
      await requireAdminUser(regularUser.id);
    },
    (err) => {
      assert.ok(err instanceof AuthFailure);
      assert.equal(err.status, 403, "requireAdminUser throws 403 Forbidden for non-admins");
      return true;
    },
    "Non-admin user blocked from admin panel"
  );
  console.log("PASS · Non-admin access strictly blocked with 403 Forbidden.\n");

  // Cleanup test users
  await db.user.deleteMany({
    where: {
      id: { in: [seeded.id, syncedAdmin.id, regularUser.id] },
    },
  });

  console.log("=== ALL FIREBASE AUTH & ADMIN ACCESS TESTS PASSED! ===");
}

runVerification()
  .catch((err) => {
    console.error("FAILED:", err);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
