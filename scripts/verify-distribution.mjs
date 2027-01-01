// Tests use only locally generated, throwaway inputs. Never reads live secrets.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import asar from "@electron/asar";
import { tsImport } from "tsx/esm/api";
import { auditDesktop, auditSourceZip, checkBytes, sourcePath } from "./audit-distribution.mjs";
import { packageCleanSource } from "./package-clean-source.mjs";
import hosted from "../desktop/lib/hosted-cases.js";

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-private-dist-test-"));
const marker = randomBytes(24).toString("hex");
const credentials = ["sk", "proj", marker].join("-");
function write(file, content) {
  const p = path.join(temp, file);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
  return p;
}
try {
  const settings = {
    NEXUS_IMMIGRATION: "on", NEXUS_CASE_REMOTE: "on", NEXUS_CASE_ORIGIN: "https://consultant.example",
    NEXUS_CASE_DRIVE_TOKEN: marker,
  };
  assert.equal(hosted.hostedCasesUrl(settings), "https://consultant.example/app");
  assert.equal(hosted.hostedCasesUrl({ ...settings, NEXUS_IMMIGRATION: "off" }), null);
  assert.deepEqual(hosted.desktopServerEnv(settings), { NEXUS_IMMIGRATION: "off" });
  assert.deepEqual(hosted.desktopServerEnv({ ...settings, NEXUS_CASE_REMOTE: "wrong" }), { NEXUS_IMMIGRATION: "off" });
  assert.deepEqual(hosted.desktopServerEnv({
    ...settings, NEXUS_CASE_REMOTE: "off", NEXUS_CASE_WA_SECRET: marker, NEXUS_CASE_STORAGE: "local",
    NEXUS_CASE_DEMO: "1", NEXUS_CASE_DEMO_PASSWORD: marker, NEXUS_CASE_SCANNER: "fixture",
  }), { NEXUS_IMMIGRATION: "on", NEXUS_CASE_STORAGE: "local", NEXUS_CASE_SCANNER: "fixture" });
  const local = "http://localhost:4123";
  assert.equal(hosted.intakeTarget(local + "/intake#" + marker, local), true);
  for (const rel of ["/intake", "/api/intake", "/api/intake/upload?itemId=sample", "/_next/static/chunks/example.js"]) {
    assert.equal(hosted.intakeRequest(local + rel, local), true);
  }
  for (const url of ["http://localhost:4231/intake", "https://consultant.example/intake", local + "/app",
    local + "/api/workspaces/workspace/immigration", local + "/api/intake-admin", local + "/api/intake/../me"]) {
    assert.equal(hosted.intakeTarget(url, local), false);
    assert.equal(hosted.intakeRequest(url, local), false);
  }
  for (const origin of ["http://consultant.example", "https://127.0.0.1", "file:///tmp", "https://example.com/app",
    "https://user@example.com", "https://example.com#token", "https://example.com/?secret=1", "https://staff.local"]) {
    assert.equal(hosted.hostedCasesUrl({ ...settings, NEXUS_CASE_ORIGIN: origin }), null);
  }
  console.log("PASS  Remote browser target, no local case authority or cloud token forwarding");
  const templates = ["ICA-PR-EP-REVIEW.json", "KSK-TEMPLATE-EXAMPLE.json"];
  for (const template of templates) write("docs/immigration-pilot/" + template, "{}");
  const forbidden = [
    "docs/immigration-pilot/customer.json", "next-env.d.ts",
    ".env.local", "desktop/connectors.env", "case-files/originals/record.pdf", "data/db.sqlite3-wal",
    ".next/server/case.js", ".next-demo/server/entry.js", ".next-preview/page.tsx", ".next-auth-test/config.ts",
    "desktop/.next-demo/render.js", "desktop/credentials.json", "public/artifacts/review.txt", "app/secret.PEM",
    "lib/nexus-oauth.json", "lib/drive-ids/id", "app/quarantine/file", "public/incoming/passport.pdf",
    "scripts/service-account.json", "app/upload.db", "desktop/.env.production", "test-results/run.ts",
  ];
  for (const rel of forbidden) {
    assert.equal(sourcePath(rel), false);
    write(rel, marker);
  }
  write(".env.local", "SESSION_SECRET=" + marker);
  write(".env.example", 'SESSION_SECRET=""');
  write("build/sites-vite-plugin.LICENSE", "MIT License");
  write("package.json", "{}");
  write("lib/keep.ts", "export const x=1;");
  const { target, entries } = await packageCleanSource(temp);
  assert.equal(entries, 4 + templates.length);
  assert.equal(await auditSourceZip(target, [marker]), 4 + templates.length);
  write("lib/keep.ts", marker);
  await assert.rejects(packageCleanSource(temp), /Private data/);
  assert.equal(await auditSourceZip(target, [marker]), 4 + templates.length);
  assert.throws(() => checkBytes("lib/keep.ts", Buffer.from(credentials)), /Credential/);
  const { zip } = await tsImport("../lib/nexus/office/ooxml.ts", import.meta.url);
  const unsafe = write("invalid.zip", zip([{ path: "lib/unsafe.ts", content: marker }]));
  await assert.rejects(auditSourceZip(unsafe, [marker]), /Private data/);
  console.log("PASS  ZIP re-read, checksums, private paths, secret redaction and post-archive sentinels");

  const resources = path.join(temp, "resources");
  write("resources/nexus-app/server.js", '"use strict";');
  write("shell/main.js", '"use strict";');
  write("shell/node_modules/argparse/LICENSE", "fixture license");
  const create = async () => {
    const filename = path.join(resources, "app.asar");
    fs.rmSync(filename, { force: true });
    await asar.createPackage(path.join(temp, "shell"), filename);
  };
  await create();
  assert.equal(auditDesktop(resources, [marker]), 3);
  const asset = write("resources/nexus-app/sample.png", Buffer.concat([Buffer.alloc(2 ** 20 - 8), Buffer.from(marker)]));
  assert.throws(() => auditDesktop(resources, [marker]), /Private data/);
  fs.rmSync(asset);
  write("shell/node_modules/argparse/LICENSE", marker);
  await create();
  assert.throws(() => auditDesktop(resources, [marker]), /Private data/);
  console.log("PASS  Packaged ASAR and binary assets reject synthetic private data");
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
