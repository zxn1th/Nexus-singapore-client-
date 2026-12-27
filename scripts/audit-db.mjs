import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient({
  datasources: {
    db: {
      url: "file:./nexus.db",
    },
  },
});

async function main() {
  const users = await prisma.user.count();
  const workspaces = await prisma.workspace.count();
  const agentDefs = await prisma.agentDefinition.count();
  const agentDeps = await prisma.agentDeployment.count();
  const connDefs = await prisma.connectorDefinition.count();
  const connConns = await prisma.connectorConnection.count();
  const llmConns = await prisma.lLMProviderConnection.count();
  const memRecords = await prisma.memoryRecord.count();
  const toolExecs = await prisma.toolExecution.count();
  const commands = await prisma.nexusCommand.count();

  const userList = await prisma.user.findMany({ select: { id: true, email: true, displayName: true } });
  const wsList = await prisma.workspace.findMany({ select: { id: true, name: true, type: true, status: true } });
  const deployedAgents = await prisma.agentDeployment.findMany({
    include: { agentDefinition: true },
  });
  const llmList = await prisma.lLMProviderConnection.findMany({
    include: { models: true },
  });

  console.log("=== DATABASE RECORD COUNTS ===");
  console.log(JSON.stringify({
    users,
    workspaces,
    agentDefs,
    agentDeps,
    connDefs,
    connConns,
    llmConns,
    memRecords,
    toolExecs,
    commands,
  }, null, 2));

  console.log("\n=== USERS ===");
  console.log(JSON.stringify(userList, null, 2));

  console.log("\n=== WORKSPACES ===");
  console.log(JSON.stringify(wsList, null, 2));

  console.log("\n=== DEPLOYED AGENTS ===");
  console.log(JSON.stringify(deployedAgents.map(a => ({
    id: a.id,
    workspaceId: a.workspaceId,
    name: a.displayName || a.agentDefinition.name,
    key: a.agentDefinition.key,
    status: a.status,
  })), null, 2));

  console.log("\n=== LLM PROVIDER CONNECTIONS ===");
  console.log(JSON.stringify(llmList.map(l => ({
    id: l.id,
    workspaceId: l.workspaceId,
    name: l.name,
    providerType: l.providerType,
    status: l.status,
    isDefault: l.isDefault,
    models: l.models.map(m => m.modelId),
  })), null, 2));
}

main().catch(console.error).finally(() => prisma.$disconnect());
