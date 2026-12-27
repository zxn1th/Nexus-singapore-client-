import { DatabaseSync } from "node:sqlite";
import path from "node:path";

const dbPath = path.resolve(process.cwd(), "prisma/nexus.db");
const db = new DatabaseSync(dbPath);

const workspaces = db.prepare("SELECT id, name, slug FROM Workspace").all();
console.log("Workspaces:", workspaces);

const deployments = db.prepare("SELECT id, workspaceId, agentDefinitionId, displayName, status FROM AgentDeployment").all();
console.log("Deployments:", deployments);

const users = db.prepare("SELECT id, email FROM User").all();
console.log("Users:", users);
