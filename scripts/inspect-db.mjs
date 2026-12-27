import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

async function main() {
  const workspaces = await prisma.workspace.findMany();
  console.log("WORKSPACES:", workspaces.map(w => ({ id: w.id, name: w.name, slug: w.slug })));
  
  const connections = await prisma.lLMProviderConnection.findMany({
    include: { models: true }
  });
  console.log("CONNECTIONS COUNT:", connections.length);
  for (const c of connections) {
    console.log(`- Connection ${c.id}: name=${c.name}, provider=${c.providerType}, isDefault=${c.isDefault}, status=${c.status}`);
    console.log(`  Models:`, c.models.map(m => m.modelId));
  }

  const connectors = await prisma.connector.findMany();
  console.log("CONNECTORS:", connectors.map(c => ({ id: c.id, type: c.type, status: c.status, workspaceId: c.workspaceId })));
}

main().finally(() => prisma.$disconnect());
