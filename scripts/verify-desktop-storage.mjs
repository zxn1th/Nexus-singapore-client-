import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { finished } from "node:stream/promises";
import { createRequire } from "node:module";
import { clearDesktopStorage, loadDesktopStorage } from "../lib/storage/desktop.ts";

const { createRotatingLog } = createRequire(import.meta.url)("../desktop/lib/rotating-log.js");
const temp = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-storage-test-"));
const profile = path.join(temp, "profile");
const runtime = path.join(profile, "runtime", "test-build");

async function write(root, name, data) {
  const file = path.join(root, name);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, data);
}

try {
  await write(profile, "nexus.db", "database");
  await write(profile, "nexus.db-wal", "journal");
  await write(profile, "case-files/document.pdf", "document");
  await write(runtime, "data/second-brain/note.txt", "note");
  await write(runtime, "nexus-desktop-build.json", '{"bundleBytes":1024}');
  await write(runtime, ".next/cache/webpack/cache.bin", "build cache");
  await write(runtime, ".next/cache/fetch-cache/cache.bin", "9 bytes!!");
  await write(profile, "runtime-recovery/old/note.txt", "old note");
  await write(profile, "logs/main.log", "current");
  await write(profile, "logs/main.log.1", "archived");
  const external = path.join(temp, "external");
  await write(external, "untouched", "external data");
  await fs.symlink(external, path.join(runtime, ".next/cache/images"), "junction");
  const before = await loadDesktopStorage(profile, runtime);
  assert.equal(before.workspaceBytes, 27);
  assert.equal(before.cacheBytes, 9);
  assert.equal(before.diagnosticsBytes, 15);
  assert.equal(before.runtimeBytes, 1024);
  assert.equal(before.recoverableBytes, 8);
  assert.equal(before.reclaimableBytes, 17);

  const { usage, skipped } = await clearDesktopStorage(profile, runtime);
  assert.equal(skipped, 0);
  assert.equal(usage.reclaimableBytes, 0);
  assert.equal(usage.workspaceBytes, before.workspaceBytes);
  assert.equal(usage.recoverableBytes, before.recoverableBytes);
  assert.equal(await fs.readFile(path.join(external, "untouched"), "utf8"), "external data");
  assert.equal(await fs.readFile(path.join(runtime, ".next/cache/webpack/cache.bin"), "utf8"), "build cache");
  assert.equal(await fs.readFile(path.join(profile, "logs/main.log"), "utf8"), "current");

  const inPlace = path.join(temp, "checkout");
  await write(inPlace, ".next/cache/fetch-cache/keep", "developer cache");
  await clearDesktopStorage(profile, inPlace);
  assert.equal(await fs.readFile(path.join(inPlace, ".next/cache/fetch-cache/keep"), "utf8"), "developer cache");

  const serverLog = path.join(profile, "logs", "server.log");
  await write(profile, "logs/server.log", "old file exceeds retention");
  const rotating = createRotatingLog(serverLog, 8);
  rotating.write("11111");
  rotating.write("22222");
  rotating.end("33333");
  await finished(rotating);
  const logContents = await Promise.all(["", ".1", ".2"].map((suffix) => fs.readFile(serverLog + suffix, "utf8")));
  assert.deepEqual(logContents, ["33333", "22222", "11111"]);
  console.log("Desktop storage: usage, safe cleanup, in-place preservation and log rotation passed.");
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}
