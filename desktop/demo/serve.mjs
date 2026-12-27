// Runs in a dedicated Electron Node child. No shell, CLI secrets or external server.
import path from "node:path";
import { createRequire } from "node:module";
import { randomBytes, scryptSync } from "node:crypto";
import { seedSynthetic } from "./fixtures.mjs";

const env = process.env;
if (
  !process.send ||
  env.NEXUS_CASE_DEMO !== "1" ||
  env.HOSTNAME !== "127.0.0.1" ||
  env.NEXUS_CASE_REMOTE !== "off" ||
  env.NEXUS_CASE_SCANNER !== "fixture" ||
  env.DATABASE_URL !==
    "file:" + path.join(path.dirname(env.NEXUS_CASE_ROOT), "synthetic.db")
) {
  throw Error("Missing isolated demo environment");
}
process.once("disconnect", () => process.exit(0));
const entry = path.join(process.cwd(), "server.js");
const fromRuntime = createRequire(entry);
const { PrismaClient } = fromRuntime("@prisma/client");
const db = new PrismaClient({ datasourceUrl: env.DATABASE_URL });
try {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(env.NEXUS_CASE_DEMO_PASSWORD, salt, 64).toString(
    "hex",
  );
  await seedSynthetic(db, salt + ":" + hash);
} finally {
  await db.$disconnect();
}
process.send("seeded");
fromRuntime(entry);
