import { DatabaseSync } from "node:sqlite";
import path from "node:path";

const dbPath = path.resolve(process.cwd(), "prisma/nexus.db");
const db = new DatabaseSync(dbPath);

const providers = db.prepare("SELECT * FROM LLMProviderConnection").all();
console.log("Providers in DB:", providers.length);
for (const p of providers) {
  console.log({
    id: p.id,
    name: p.name,
    providerType: p.providerType,
    status: p.status,
    baseUrl: p.baseUrl,
    hasEncryptedKey: Boolean(p.encryptedApiKey),
    isDefault: p.isDefault,
  });
}

const models = db.prepare("SELECT * FROM LLMModelProfile").all();
console.log("Models in DB:", models.length);
for (const m of models) {
  console.log({
    id: m.id,
    providerConnectionId: m.providerConnectionId,
    modelId: m.modelId,
    displayName: m.displayName,
    enabled: m.enabled,
  });
}
