import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

async function run() {
  const all = await prisma.user.findMany({
    select: { id: true, email: true, firebaseUid: true },
  });

  // Real users to preserve
  const realEmails = [
    "karthiknexusaios@nexusaios.space",
    "admin@nexusaios.space",
    "testoffalconai@gmail.com",
    "testoffalcon@gmail.com",
    "utkarshrishiog@gmail.com",
  ];

  const toDelete = all.filter(
    (u) =>
      !realEmails.includes(u.email?.toLowerCase()) &&
      !u.email?.endsWith("@gmail.com") &&
      !u.email?.endsWith("@nexusaios.space")
  );

  // Also catch test users that have @nexusaios.space but are panel-hub-test or test-phase
  const testPhaseUsers = all.filter(
    (u) =>
      u.email.includes("test-phase") ||
      u.email.includes("panel-hub-test") ||
      u.email.includes("window-test") ||
      u.email.includes("intruder") ||
      u.email.includes("test_trial") ||
      u.email.includes("social-agent-test")
  );

  const combinedIds = Array.from(new Set([...toDelete.map((u) => u.id), ...testPhaseUsers.map((u) => u.id)]));
  console.log(`Purging ${combinedIds.length} synthetic test mockup users from database...`);

  for (const id of combinedIds) {
    try {
      // Clean up related foreign key tables first
      await prisma.adminAuditLog.deleteMany({ where: { targetUserId: id } }).catch(() => {});
      await prisma.subscriptionInvoice.deleteMany({ where: { userId: id } }).catch(() => {});
      await prisma.workspaceMember.deleteMany({ where: { userId: id } }).catch(() => {});
      await prisma.workspace.deleteMany({ where: { ownerId: id } }).catch(() => {});
      await prisma.userSettings.deleteMany({ where: { userId: id } }).catch(() => {});
      await prisma.user.delete({ where: { id } }).catch(() => {});
    } catch (e) {
      console.warn("Failed to delete user", id, e.message);
    }
  }

  const remaining = await prisma.user.findMany({
    select: { id: true, email: true, firebaseUid: true, displayName: true, isAdmin: true, accessStatus: true },
  });

  console.log(`\nRemaining Genuine Users (${remaining.length}):`);
  for (const u of remaining) {
    console.log(` - ${u.email} [Firebase UID: ${u.firebaseUid}] (Access: ${u.accessStatus})`);
  }

  await prisma.$disconnect();
}

run().catch(console.error);
