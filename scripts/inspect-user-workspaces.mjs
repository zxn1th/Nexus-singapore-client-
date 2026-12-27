import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

async function main() {
  const users = await prisma.user.findMany({
    include: {
      workspaceMemberships: {
        include: {
          workspace: {
            include: {
              deployments: {
                include: { agentDefinition: true, entitlement: true },
              },
            },
          },
        },
      },
    },
  });

  for (const u of users) {
    console.log(`\nUser: ${u.id} | ${u.email} | ${u.name}`);
    for (const wm of u.workspaceMemberships) {
      const w = wm.workspace;
      console.log(`  Workspace: ${w.id} | ${w.name} (${w.type}) | status: ${w.status}`);
      console.log(`    Deployments (${w.deployments.length}):`);
      for (const d of w.deployments) {
        console.log(`      - [${d.id}] ${d.agentDefinition.key} (${d.displayName || d.agentDefinition.name}): depStatus=${d.status}, entStatus=${d.entitlement?.status}, defStatus=${d.agentDefinition.status}`);
      }
    }
  }
}

main().finally(() => prisma.$disconnect());
