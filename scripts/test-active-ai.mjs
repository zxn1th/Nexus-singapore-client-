import { DatabaseSync } from "node:sqlite";
import path from "node:path";

const dbPath = path.resolve(process.cwd(), "prisma/nexus.db");
const db = new DatabaseSync(dbPath);

const p = db.prepare("SELECT * FROM LLMProviderConnection WHERE isDefault = 1").get();
console.log("Default Connection:", p);

const m = db.prepare("SELECT * FROM LLMModelProfile WHERE providerConnectionId = ?").all(p.id);
console.log("Models for default connection:", m);

// Check if any other provider connections exist
const allConns = db.prepare("SELECT * FROM LLMProviderConnection").all();
console.log("All Connections count:", allConns.length);
