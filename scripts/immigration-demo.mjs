import { startDemo } from "./lib/synthetic-demo.mjs";
if (process.argv.includes("--built")) {
  const { existsSync } = await import("node:fs");
  const files = [
    ".next/standalone/server.js",
    ".next/standalone/.next/static",
    ".next/standalone/prisma/migrations",
    ".next/standalone/public/nexus-mark.svg",
  ];
  if (!files.every((name) => existsSync(name))) {
    console.error(
      "Prepare the production build first with npm run build and npm run desktop:prepare.",
    );
    process.exit(1);
  }
  process.env.NEXUS_DEMO_STANDALONE = "1";
}
const demo = await startDemo({
  persistent: true,
  reset: process.argv.includes("--reset"),
});
console.log("Synthetic workspace ready at " + demo.origin + "/demo");
process.once("SIGINT", () => demo.stop());
process.once("SIGTERM", () => demo.stop());
