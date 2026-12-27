import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

async function run() {
  const all = await prisma.user.findMany({
    select: {
      id: true,
      email: true,
      firebaseUid: true,
      displayName: true,
      isAdmin: true,
      accessStatus: true,
      subscriptionStatus: true,
    },
    orderBy: { createdAt: "desc" },
  });

  const isFake = (u) =>
    u.email.endsWith(".invalid") ||
    u.email.endsWith(".internal") ||
    u.email.includes("@test.nexus.ai") ||
    u.email.includes("example.com") ||
    u.id.startsWith("test_") ||
    u.id.startsWith("admin_17") ||
    u.id.startsWith("user_17");

  const real = all.filter((u) => !isFake(u));
  const fake = all.filter((u) => isFake(u));

  console.log("TOTAL USERS:", all.length);
  console.log("REAL USERS (" + real.length + "):");
  console.log(JSON.stringify(real, null, 2));
  console.log("FAKE USERS COUNT:", fake.length);

  await prisma.$disconnect();
}

run().catch(console.error);
