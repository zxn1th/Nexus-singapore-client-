import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

async function run() {
  const users = await prisma.user.findMany({
    select: { id: true, email: true, firebaseUid: true, displayName: true },
  });

  const isMock = (u) => {
    const e = (u.email || "").toLowerCase();
    const id = (u.id || "").toLowerCase();
    const fb = (u.firebaseUid || "").toLowerCase();

    return (
      e.includes("test-phase") ||
      e.includes("test_trial") ||
      e.includes(".invalid") ||
      e.includes(".internal") ||
      e.includes("@test.nexus.ai") ||
      e.includes("example.com") ||
      e.includes("social-agent-test") ||
      id.startsWith("test_") ||
      id.startsWith("user_17") ||
      id.startsWith("admin_17") ||
      fb.startsWith("test_") ||
      fb.startsWith("uid-phase") ||
      fb.startsWith("uid-soc") ||
      fb.startsWith("user_17") ||
      fb.startsWith("admin_17")
    );
  };

  const toDelete = users.filter(isMock);
  const toKeep = users.filter((u) => !isMock(u));

  console.log("REAL USERS TO KEEP (" + toKeep.length + "):");
  for (const u of toKeep) {
    console.log(` - ${u.email} (${u.firebaseUid}) [${u.id}]`);
  }
  console.log("\nMOCK USERS TO DELETE: " + toDelete.length);

  await prisma.$disconnect();
}

run().catch(console.error);
