import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

async function main() {
  const ws = await prisma.workspace.findMany({
    include: {
      deployments: true,
      connectorConnections: {
        include: { connectorDefinition: true },
      },
    },
  });

  console.log("Workspaces count:", ws.length);
  for (const w of ws) {
    console.log(`\nWorkspace: ${w.id} | ${w.name} (${w.type})`);
    console.log(`  Deployments (${w.deployments.length}):`, w.deployments.map((d) => `${d.agentKey} (${d.status})`).join(", ") || "None");
    console.log(`  Connections (${w.connectorConnections.length}):`, w.connectorConnections.map((c) => `${c.connectorDefinition.name} (${c.status})`).join(", ") || "None");
  }
}

main().finally(() => prisma.$disconnect());
