import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import archiver from "archiver";
import { auditSourceZip, knownSecrets, sourceManifest } from "./audit-distribution.mjs";

/** The final path is replaced only after reading and verifying every ZIP member. */
export async function packageCleanSource(root) {
  const output = path.join(root, "dist-release");
  const target = path.join(output, "nexus-ai-os-clean-source.zip");
  const temporary = path.join(output, randomUUID() + ".partial");
  const secrets = knownSecrets(root);
  const expected = sourceManifest(root, secrets);
  fs.mkdirSync(output, { recursive: true, mode: 0o700 });
  if (!fs.lstatSync(output).isDirectory()) throw new Error("Use a private output directory.");
  try {
    const archive = archiver("zip", { zlib: { level: 9 } });
    archive.on("warning", error => archive.destroy(error));
    const done = pipeline(archive, fs.createWriteStream(temporary, { flags: "wx", mode: 0o600 }));
    for (const name of expected.keys()) archive.file(path.join(root, name), { name });
    await Promise.all([archive.finalize(), done]);
    const entries = await auditSourceZip(temporary, secrets, expected);
    fs.renameSync(temporary, target);
    return { target, entries };
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { entries } = await packageCleanSource(process.cwd());
  console.log(`Verified ${entries} files in dist-release/nexus-ai-os-clean-source.zip`);
}
