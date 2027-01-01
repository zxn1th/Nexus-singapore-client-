import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: { workspace: { type: "string" }, before: { type: "string" }, apply: { type: "boolean" } },
});
if (!values.workspace || !/^\d{4}-\d{2}-\d{2}$/.test(values.before ?? "")) {
  console.error("Supply --workspace ID and --before YYYY-MM-DD. The default is a dry run.");
  process.exit(1);
}
const before = new Date(values.before + "T00:00:00Z");
if (Number.isNaN(before.getTime()) || !before.toISOString().startsWith(values.before)) {
  console.error("Choose a valid UTC calendar date.");
  process.exit(1);
}
if (!process.env.DATABASE_URL?.startsWith("file:") || !process.env.NEXUS_CASE_ROOT) {
  console.error("Set the explicit SQLite DATABASE_URL and private NEXUS_CASE_ROOT for the chosen profile.");
  process.exit(1);
}
const { purgeExpiredCases } = await import("../lib/nexus/immigration/retention.ts");
const { prisma } = await import("../lib/prisma.ts");
try {
  const { matching, deleted } = await purgeExpiredCases({ workspaceId: values.workspace, before, apply: !!values.apply });
  console.log(`Matching cases ${matching}. Deleted cases ${deleted}.`);
} catch {
  console.error("Retention did not complete. Verify the workspace is disabled, local storage is available and uploads have stopped.");
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
