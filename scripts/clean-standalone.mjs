// Next copies .env and .env.production independently of output file tracing.
// Only the generated standalone copies may be removed.
import fs from "node:fs";
import path from "node:path";
const dir = path.resolve(process.env.NEXUS_DIST_DIR || ".next", "standalone");
if (!fs.existsSync(path.join(dir, "server.js")) || !fs.lstatSync(dir).isDirectory()) throw Error("Missing standalone output");
for (const name of fs.readdirSync(dir)) {
  if (/^\.env(?:\.|$)/.test(name)) fs.unlinkSync(path.join(dir, name));
}

// A local start can otherwise resolve missing modules from the development
// node_modules directory, hiding a broken server until it leaves the checkout.
for (const relative of [
  "node_modules/next/dist/lib/metadata/get-metadata-route.js",
  "node_modules/next/dist/lib/metadata/is-metadata-route.js",
  "node_modules/gcp-metadata/package.json",
]) {
  if (!fs.existsSync(path.join(dir, relative))) throw Error("Incomplete standalone trace. Missing " + relative);
}
