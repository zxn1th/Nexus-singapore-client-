// A clean production build and the same server used by the desktop runtime.
// Everything runs on loopback against temporary databases and fictional people.
import { execFileSync } from "node:child_process";
const env = {
  ...process.env,
  NEXT_TELEMETRY_DISABLED: "1",
  NEXUS_DEMO_STANDALONE: "1",
  NEXUS_IMMIGRATION: "off",
  NEXT_PUBLIC_NEXUS_PRODUCT_PROFILE: "core",
};
const run = (...args) =>
  execFileSync(process.execPath, args, { env, stdio: "inherit" });
const test = (file) => run("--import", "tsx", "scripts/" + file + ".mjs");
run("node_modules/prisma/build/index.js", "generate");
test("verify-bootstrap");
test("verify-immigration-preflight");
test("immigration-evidence");
test("verify-immigration");
test("verify-ksk-workflow");
run("node_modules/next/dist/bin/next", "build", "--webpack");
run("scripts/clean-standalone.mjs");
run("desktop/scripts/prepare-standalone.mjs");
test("immigration-http");
test("immigration-browser");
test("verify-interface");
test("verify-worker-audit");
