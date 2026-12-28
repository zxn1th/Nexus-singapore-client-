// Checks the watched "NEXUS Brain" folder: files added, changed, deleted and renamed reach
// the Second Brain; hidden, temporary and unsupported files are skipped; OneDrive and
// system folders are refused; a restart adds nothing twice; the user's files are never changed.
// Creates its own throwaway database, home folder and data folder:
//   npm run test:brain-folder
import assert from "node:assert/strict";
import { migrateDatabase } from "./lib/migrate-db.mjs";
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const PROJECT = process.cwd();
// macOS resolves its temp folder under /private, which the watcher must reject.
const scratch = process.platform === "darwin" ? os.homedir() : os.tmpdir();
const TMP = fs.realpathSync.native(fs.mkdtempSync(path.join(scratch, ".nexus-brain-folder-test-")));
const DB_URL = `file:${path.join(TMP, "test.db").replace(/\\/g, "/")}`;
migrateDatabase(DB_URL);
process.env.DATABASE_URL = DB_URL;
process.env.NEXUS_BRAIN_FOLDER = "off";
// A pretend user folder, so the test folder isn't inside the real AppData (which is refused).
const HOME = path.join(TMP, "home");
fs.mkdirSync(HOME, { recursive: true });
for (const key of ["OneDrive", "OneDriveCommercial", "OneDriveConsumer"]) delete process.env[key];
process.env.USERPROFILE = HOME;
process.env.HOME = HOME;
process.env.APPDATA = path.join(HOME, "AppData", "Roaming");
process.env.LOCALAPPDATA = path.join(HOME, "AppData", "Local");
const WORK = path.join(TMP, "work");
fs.mkdirSync(WORK, { recursive: true });
process.chdir(WORK); // the Second Brain keeps its files under <cwd>/data

const { prisma } = await import("../lib/prisma.ts");
const { secondBrainStore } = await import("../lib/nexus/second-brain/store.ts");
const rules = await import("../lib/nexus/brain-folder/rules.ts");
const folder = await import("../lib/nexus/brain-folder/sync.ts");
const parsers = await import("../lib/nexus/second-brain/parsers.ts");
const zlib = await import("node:zlib");

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const RUN = `brain_${Date.now()}`;
const userId = `${RUN}_user`;
const workspaceId = `${RUN}_ws`;
await prisma.user.create({ data: { id: userId, firebaseUid: `fb_${RUN}`, email: `${RUN}@nexus.test` } });
await prisma.workspace.create({ data: { id: workspaceId, name: workspaceId, slug: workspaceId, type: "PERSONAL", ownerId: userId } });

const BRAIN = path.join(HOME, "NEXUS Brain");
const put = (rel, content) => {
  const file = path.join(BRAIN, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
};
const docs = () => secondBrainStore.listDocuments(workspaceId);
const docByTitle = (title) => docs().find((d) => d.title === title);
const rows = () => prisma.brainFolderFile.findMany({ where: { workspaceId }, orderBy: { relPath: "asc" } });

/** Every file in the folder with its bytes and modified time, to prove NEXUS never changed one. */
function snapshot(dir) {
  const out = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out[path.relative(dir, p)] = `${crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex")}:${fs.statSync(p).mtimeMs}`;
    }
  };
  walk(dir);
  return out;
}

try {
  await check("the default folder is <user folder>\\NEXUS Brain, not Documents or Desktop", () => {
    assert.equal(rules.defaultBrainFolder(), BRAIN);
    assert.equal(rules.defaultBrainFolder({ platform: "win32", env: { USERPROFILE: "C:\\Users\\karthik.pandiyan" } }), "C:\\Users\\karthik.pandiyan\\NEXUS Brain");
  });

  await check("OneDrive, Windows and program folders are refused with a plain reason", () => {
    const opts = {
      env: { USERPROFILE: "C:\\Users\\k", OneDriveCommercial: "C:\\Users\\k\\Work Drive", SystemRoot: "C:\\Windows", ProgramFiles: "C:\\Program Files", ProgramData: "C:\\ProgramData", LOCALAPPDATA: "C:\\Users\\k\\AppData\\Local" },
      platform: "win32",
      homedir: "C:\\Users\\k",
    };
    const refused = (p) => {
      const r = rules.checkFolderPath(p, opts);
      assert.equal(r.ok, false, p);
      return r.reason;
    };
    assert.match(refused("C:\\Users\\k\\OneDrive - Acme Pte Ltd\\Documents\\Brain"), /inside OneDrive/);
    assert.match(refused("C:\\Users\\k\\OneDrive\\Brain"), /inside OneDrive/);
    assert.match(refused("C:\\Users\\k\\Work Drive\\Notes"), /inside OneDrive/, "the folder Windows says OneDrive uses");
    assert.match(refused("C:\\Windows\\System32\\Brain"), /Windows or program folder/);
    assert.match(refused("C:/Users/k/../../WINDOWS/System32/Brain"), /Windows or program folder/);
    assert.match(rules.checkFolderPath("/private/tmp/Brain", { platform: "darwin" }).reason, /system folders/);
    assert.match(refused("C:\\Program Files\\Brain"), /Windows or program folder/);
    assert.match(refused("C:\\ProgramData\\Brain"), /Windows or program folder/);
    assert.match(refused("C:\\Users\\k\\AppData\\Local\\Brain"), /Windows or program folder/);
    assert.match(refused("C:\\"), /whole drive/);
    assert.match(refused("C:\\Users\\k"), /whole user folder/);
    assert.match(refused("Brain"), /full folder path/);
    assert.match(refused(""), /Enter a folder path/);
    assert.deepEqual(rules.checkFolderPath("C:\\Users\\k\\NEXUS Brain", opts), { ok: true, path: "C:\\Users\\k\\NEXUS Brain" });
    assert.equal(rules.checkFolderPath("D:\\Work\\Brain", opts).ok, true);
    assert.match(rules.checkFolderPath(path.join(WORK, "data", "brain"), { dataDir: path.join(WORK, "data") }).reason, /NEXUS keeps its own files/);
  });

  await check("a link that points into OneDrive is refused too", () => {
    const target = path.join(TMP, "OneDrive - Test", "Brain");
    fs.mkdirSync(target, { recursive: true });
    const link = path.join(HOME, "LinkedBrain");
    try {
      fs.symlinkSync(target, link, "junction");
    } catch {
      console.log("  (skip: this PC can't make folder links)");
      return;
    }
    const r = rules.checkFolderPath(link);
    assert.equal(r.ok, false);
    assert.match(r.reason, /inside OneDrive/);
    assert.match(rules.checkFolderPath(path.join(link, "Not yet made")).reason, /inside OneDrive/, "even for a folder that doesn't exist yet");
  });

  await check("hidden, temporary and system files are skipped; supported types are read", () => {
    for (const name of [".hidden.md", "~$report.docx", "~lock.txt", "node_modules", ".git", "draft.tmp", "movie.crdownload", "Thumbs.db", "desktop.ini", "$RECYCLE.BIN"]) {
      assert.notEqual(rules.skipReason(name), null, name);
    }
    for (const name of ["report.pdf", "Price List.xlsx", "notes.md", "README.txt"]) assert.equal(rules.skipReason(name), null, name);
    assert.equal(rules.formatFor("a.HTM"), "html");
    assert.equal(rules.formatFor("photo.png"), null);
    assert.equal(rules.formatFor("photo.constructor"), null);
    assert.equal(rules.formatFor("photo.__proto__"), null);
  });

  await check("only the desktop app may watch or open a folder (an env flag, never the Host header)", () => {
    assert.equal(rules.brainFolderAvailable({ NEXUS_DESKTOP: "1" }), true);
    assert.equal(rules.brainFolderAvailable({}), false);
    assert.equal(rules.brainFolderAvailable({ NODE_ENV: "development" }), false);
    assert.equal(rules.brainFolderWatcherAllowed({ NODE_ENV: "production" }), false, "a cloud server never starts the watcher");
    assert.equal(rules.brainFolderWatcherAllowed({ NODE_ENV: "production", NEXUS_DESKTOP: "1" }), true);
    assert.equal(rules.brainFolderWatcherAllowed({ NODE_ENV: "development" }), true);
    const server = fs.readFileSync(path.join(PROJECT, "desktop", "lib", "server.js"), "utf8");
    assert.match(server, /NEXUS_DESKTOP: "1"/, "the desktop app sets the flag for its server");
  });

  await check("network (UNC) folders are refused before anything touches them", async () => {
    for (const p of ["\\\\fileserver\\share\\Brain", "//fileserver/share/Brain", "\\\\?\\C:\\Brain"]) {
      const r = rules.checkFolderPath(p);
      assert.equal(r.ok, false, p);
      assert.match(r.reason, /Network folders/);
    }
    await assert.rejects(folder.updateFolderSettings(workspaceId, userId, { folderPath: "\\\\fileserver\\share\\Brain" }), /Network folders/);
  });

  await check("a file that keeps failing is retried when it changes or after a day, not every minute", () => {
    const now = new Date("2026-11-04T12:00:00Z");
    const failedAt = (ms, errorMessage = "Bigger than 25 MB, so it wasn't added.") => ({ status: "FAILED", errorMessage, syncedAt: new Date(now.getTime() - ms) });
    assert.equal(folder.retryDue(failedAt(60 * 1000), now), false);
    assert.equal(folder.retryDue(failedAt(23 * 3600 * 1000), now), false);
    assert.equal(folder.retryDue(failedAt(24 * 3600 * 1000), now), true);
    const locked = "Couldn't open the file (it may still be copying). NEXUS will try again.";
    assert.equal(folder.retryDue(failedAt(5 * 60 * 1000, locked), now), false);
    assert.equal(folder.retryDue(failedAt(15 * 60 * 1000, locked), now), true, "a locked file is tried again sooner");
    assert.equal(folder.retryDue({ status: "SYNCED", errorMessage: null, syncedAt: new Date(0) }, now), false);
  });

  await check("a .docx that unpacks to hundreds of MB (a zip bomb) is cut off, not unpacked", () => {
    const name = Buffer.from("word/document.xml");
    const data = zlib.deflateRawSync(Buffer.alloc(120 * 1024 * 1024, 0x20));
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(8, 8);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(120 * 1024 * 1024, 22);
    header.writeUInt16LE(name.length, 26);
    const zip = Buffer.concat([header, name, data]);
    assert.ok(zip.length < 1024 * 1024, "small on disk");
    const before = process.memoryUsage().rss;
    const parsed = parsers.parseDocumentContent(zip, "docx", "bomb");
    assert.ok(parsed.text.length < 2 * 1024 * 1024, "the oversized part was never unpacked");
    assert.ok(process.memoryUsage().rss - before < 100 * 1024 * 1024);
  });

  await check("first use creates the folder with a README, which is not added to the Second Brain", async () => {
    assert.equal(fs.existsSync(BRAIN), false);
    const status = await folder.updateFolderSettings(workspaceId, userId, { enabled: true });
    assert.equal(status.enabled, true);
    assert.equal(status.folderPath, BRAIN);
    assert.match(fs.readFileSync(path.join(BRAIN, "README.txt"), "utf8"), /Drop documents here/);
    assert.equal(docs().length, 0);
    assert.equal((await rows()).length, 0);
  });

  let before;
  await check("new files are added; skipped and too-big files are listed with a reason", async () => {
    put("notes.md", "# Opening hours\nMon to Fri, 9am to 6pm.");
    put("sub/price.txt", "Kaya toast set: SGD 4.50");
    put("~$notes.docx", "office lock file");
    put(".hidden.md", "hidden");
    put("node_modules/pkg/readme.md", "dependency");
    put(".git/HEAD.txt", "ref");
    put("photo.png", "not really a png");
    put("empty.txt", "");
    put("huge.txt", Buffer.alloc(25 * 1024 * 1024 + 1, 97));
    before = snapshot(BRAIN);
    const result = await folder.syncFolder(workspaceId);
    assert.deepEqual(result, { added: 2, updated: 0, removed: 0, failed: 1, skipped: 2 });
    assert.deepEqual(docs().map((d) => d.title).sort(), ["notes", "price"]);
    assert.ok(docs().every((d) => d.collection === rules.BRAIN_COLLECTION && d.status === "INDEXED"));
    const status = await folder.getFolderStatus(workspaceId);
    assert.equal(status.synced, 2);
    assert.equal(status.failed, 1);
    assert.equal(status.skipped, 2);
    assert.deepEqual(
      status.files.filter((f) => f.status !== "SYNCED").map((f) => [f.relPath, f.errorMessage]).sort(),
      [
        ["empty.txt", "The file is empty."],
        ["huge.txt", "Bigger than 25 MB, so it wasn't added."],
        ["photo.png", "NEXUS can't read this type of file."],
      ]
    );
    assert.ok(status.lastSyncAt);
    assert.equal(status.lastError, null);
  });

  await check("a restart adds nothing again, and a file that was only touched isn't re-read as new", async () => {
    const ids = docs().map((d) => d.id).sort();
    assert.deepEqual(await folder.syncFolder(workspaceId), { added: 0, updated: 0, removed: 0, failed: 0, skipped: 0 });
    const notes = path.join(BRAIN, "notes.md");
    const later = new Date(Date.now() + 60000);
    fs.utimesSync(notes, later, later);
    assert.deepEqual(await folder.syncFolder(workspaceId), { added: 0, updated: 0, removed: 0, failed: 0, skipped: 0 });
    assert.deepEqual(docs().map((d) => d.id).sort(), ids);
  });

  await check("NEXUS never changed, moved or deleted any of the user's files (only the test touched one's time)", () => {
    assert.deepEqual(Object.keys(snapshot(BRAIN)).sort(), Object.keys(before).sort());
    for (const [rel, sig] of Object.entries(snapshot(BRAIN))) assert.equal(sig.split(":")[0], before[rel].split(":")[0], rel);
  });

  await check("an unreadable subfolder never purges existing documents, and the next full scan recovers", async () => {
    const original = fsp.readdir;
    const before = docByTitle("price");
    assert.ok(before);
    try {
      fsp.readdir = async (dir, opts) => {
        if (dir === path.join(BRAIN, "sub")) throw Object.assign(new Error("Access denied"), { code: "EACCES" });
        return original(dir, opts);
      };
      assert.equal((await folder.syncFolder(workspaceId)).removed, 0);
      assert.equal(docByTitle("price").id, before.id);
      assert.match((await folder.getFolderStatus(workspaceId)).lastError, /could not be scanned/);
    } finally {
      fsp.readdir = original;
    }
    assert.equal((await folder.syncFolder(workspaceId)).added, 0);
    assert.equal((await folder.getFolderStatus(workspaceId)).lastError, null);
    assert.equal(docByTitle("price").id, before.id);
  });

  await check("a changed file replaces its old version in the Second Brain", async () => {
    const oldId = docByTitle("notes").id;
    put("notes.md", "# Opening hours\nMon to Sat, 9am to 8pm.");
    assert.deepEqual(await folder.syncFolder(workspaceId), { added: 0, updated: 1, removed: 0, failed: 0, skipped: 0 });
    const now = docByTitle("notes");
    assert.notEqual(now.id, oldId);
    assert.equal(secondBrainStore.getDocument(workspaceId, oldId), null, "the old version is gone");
    assert.match(secondBrainStore.getChunks(workspaceId, now.id).map((c) => c.content).join(" "), /Mon to Sat/);
    assert.equal(docs().filter((d) => d.title === "notes").length, 1);
  });

  await check("a deleted file is removed from the Second Brain", async () => {
    fs.rmSync(path.join(BRAIN, "sub", "price.txt"));
    assert.deepEqual(await folder.syncFolder(workspaceId), { added: 0, updated: 0, removed: 1, failed: 0, skipped: 0 });
    assert.equal(docByTitle("price"), undefined);
  });

  await check("a renamed file is removed and added under its new name", async () => {
    fs.renameSync(path.join(BRAIN, "notes.md"), path.join(BRAIN, "Opening hours.md"));
    assert.deepEqual(await folder.syncFolder(workspaceId), { added: 1, updated: 0, removed: 1, failed: 0, skipped: 0 });
    assert.equal(docByTitle("notes"), undefined);
    assert.ok(docByTitle("Opening hours"));
    assert.ok((await rows()).some((r) => r.relPath === "Opening hours.md" && r.ownsDocument));
  });

  await check("a document you uploaded yourself is never deleted because a copy left the folder", async () => {
    const uploaded = await secondBrainStore.ingestDocument({
      workspaceId,
      userId,
      title: "Uploaded menu",
      sourceType: "FILE_UPLOAD",
      fileFormat: "txt",
      buffer: Buffer.from("Menu: kopi, teh, kaya toast"),
    });
    put("menu-copy.txt", "Menu: kopi, teh, kaya toast");
    await folder.syncFolder(workspaceId);
    const row = (await rows()).find((r) => r.relPath === "menu-copy.txt");
    assert.equal(row.documentId, uploaded.id);
    assert.equal(row.ownsDocument, false);
    fs.rmSync(path.join(BRAIN, "menu-copy.txt"));
    await folder.syncFolder(workspaceId);
    assert.ok(secondBrainStore.getDocument(workspaceId, uploaded.id), "your upload stays");
  });

  await check("two identical files share one document until both are gone", async () => {
    put("a/same.md", "Delivery areas: Tampines, Bedok");
    put("b/same.md", "Delivery areas: Tampines, Bedok");
    await folder.syncFolder(workspaceId);
    const shared = (await rows()).filter((r) => r.relPath.endsWith("same.md"));
    assert.equal(shared.length, 2);
    assert.equal(shared[0].documentId, shared[1].documentId);
    const docId = shared[0].documentId;
    fs.rmSync(path.join(BRAIN, "a", "same.md"));
    await folder.syncFolder(workspaceId);
    assert.ok(secondBrainStore.getDocument(workspaceId, docId), "the other copy keeps it");
    fs.rmSync(path.join(BRAIN, "b", "same.md"));
    await folder.syncFolder(workspaceId);
    assert.equal(secondBrainStore.getDocument(workspaceId, docId), null);
  });

  await check("a folder that disappears (an unplugged drive) is reported, not treated as every file deleted", async () => {
    const count = docs().length;
    const away = `${BRAIN}-away`;
    fs.renameSync(BRAIN, away);
    assert.equal(await folder.syncFolder(workspaceId), null);
    assert.equal(docs().length, count);
    assert.match((await folder.getFolderStatus(workspaceId)).lastError, /can't be found/);
    fs.renameSync(away, BRAIN);
    await folder.syncFolder(workspaceId);
    assert.equal((await folder.getFolderStatus(workspaceId)).lastError, null);
  });

  await check("changing the folder refuses OneDrive, and a new folder replaces the old folder's documents", async () => {
    await assert.rejects(
      folder.updateFolderSettings(workspaceId, userId, { folderPath: path.join(HOME, "OneDrive - Acme", "Brain") }),
      (err) => err instanceof folder.BrainFolderError && /inside OneDrive/.test(err.message)
    );
    assert.equal((await folder.getFolderStatus(workspaceId)).folderPath, BRAIN, "nothing changed");
    const fromOld = docs().filter((d) => d.collection === rules.BRAIN_COLLECTION).length;
    assert.ok(fromOld > 0);
    const other = path.join(TMP, "Shop docs");
    fs.mkdirSync(other, { recursive: true });
    fs.writeFileSync(path.join(other, "faq.md"), "Q: Do you deliver? A: Yes, island-wide.");
    const status = await folder.updateFolderSettings(workspaceId, userId, { folderPath: other });
    assert.equal(status.folderPath, other);
    assert.equal(status.isDefault, false);
    assert.ok(fs.existsSync(path.join(other, "README.txt")));
    assert.deepEqual(docs().filter((d) => d.collection === rules.BRAIN_COLLECTION).map((d) => d.title), ["faq"]);
    assert.ok(docs().some((d) => d.title === "Uploaded menu"), "your own uploads are untouched");
    assert.ok(fs.existsSync(path.join(BRAIN, "Opening hours.md")), "the old folder's files are untouched");
  });

  await check("switched off, nothing is synced", async () => {
    await folder.updateFolderSettings(workspaceId, userId, { enabled: false });
    fs.writeFileSync(path.join(TMP, "Shop docs", "later.md"), "added while off");
    assert.equal(await folder.syncFolder(workspaceId), null);
    assert.equal(docByTitle("later"), undefined);
  });
} finally {
  await prisma.$disconnect();
  process.chdir(PROJECT);
  try {
    fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    // Windows can hold a folder for a moment; the temp folder is cleaned up later anyway.
  }
}

console.log(`\n${passed} checks passed`);
