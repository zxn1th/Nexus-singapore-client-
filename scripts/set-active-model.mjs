import { DatabaseSync } from "node:sqlite";
import path from "node:path";

const dbPath = path.resolve(process.cwd(), "prisma/nexus.db");
const db = new DatabaseSync(dbPath);

db.prepare("UPDATE LLMModelProfile SET modelId = 'meta/llama-3.2-11b-vision-instruct', displayName = 'Llama 3.2 11B Vision Instruct' WHERE modelId = 'z-ai/glm-5.3'").run();
console.log("Updated LLMModelProfile to meta/llama-3.2-11b-vision-instruct");

const updated = db.prepare("SELECT * FROM LLMModelProfile").all();
console.log("Updated rows:", updated);
