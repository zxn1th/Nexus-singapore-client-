import { DatabaseSync } from "node:sqlite";
import path from "node:path";

const dbPath = path.resolve(process.cwd(), "prisma/nexus.db");
const db = new DatabaseSync(dbPath);

const latestWs = db.prepare("SELECT id, name, slug, updatedAt FROM Workspace ORDER BY updatedAt DESC LIMIT 5").all();
console.log("Latest Workspaces:", latestWs);

for (const ws of latestWs) {
  const deps = db.prepare("SELECT d.id, d.displayName, d.status, a.key, a.name FROM AgentDeployment d JOIN AgentDefinition a ON d.agentDefinitionId = a.id WHERE d.workspaceId = ?").all(ws.id);
  console.log(`Deployments for ${ws.name} (${ws.id}):`, deps);
}
