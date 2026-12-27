// Checks the reel auto-import (Owner only): released reel folders in nexus-reels go into the reels
// library by themselves; held, unreleased, multi-video, Shiok Gadgets SG, product-brief and TikTok
// folders never do; series go in episode order; nothing goes in twice (size + SHA-256); over 10 MiB is
// refused; the switch and the Owner check work; the morning brief gets one line; no network is used.
// Throwaway database, temp folders. Videos are SYNTHETIC bytes. Run: npm run test:reel-auto-import
import "./lib/test-db.mjs"; // throwaway database and test-only secrets; must load first
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PROJECT = process.cwd();
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-reel-import-"));
const SRC = path.join(TMP, "nexus-reels");
const REELS_ROOT = path.join(TMP, "NEXUS Reels");
fs.mkdirSync(SRC, { recursive: true });
process.env.NEXUS_REELS_ROOT = REELS_ROOT;
process.env.NEXUS_REELS_SOURCE_DIR = SRC;
process.env.NEXUS_OWNER_IDS = "ri_owner";

let netCalls = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = async () => {
  netCalls += 1;
  throw new Error("network blocked in tests");
};

const { prisma } = await import("../lib/prisma.ts");
const rules = await import("../lib/nexus/reels/auto-import-rules.ts");
const ai = await import("../lib/nexus/reels/auto-import.ts");
const brand = await import("../lib/nexus/reels/brand-routing.ts");
const lib = await import("../lib/nexus/reels/reel-library.ts");
const sections = await import("../lib/nexus/brief/sections.ts");
const cr = await import("../lib/nexus/reels/cleanup-rules.ts");
const cleanup = await import("../lib/nexus/reels/cleanup.ts");

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}
const sha = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

// ---- the synthetic reels folder
// The library checks a real MP4 header (bytes 4 to 8 = "ftyp"); the rest is SYNTHETIC.
const MP4_HEAD = Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
let seq = 0;
function reel(rel, { ok = true, hold = false, tiktok = false, videos = 1, caption = "CAPTION\nHello from {name}.\n\nHASHTAGS\n#nexus", series = null, bytes = null } = {}) {
  const dir = path.join(SRC, rel);
  fs.mkdirSync(dir, { recursive: true });
  if (ok) fs.writeFileSync(path.join(dir, "OK-TO-UPLOAD.txt"), "OK");
  if (hold) fs.writeFileSync(path.join(dir, "ON-HOLD.txt"), "hold");
  if (tiktok) fs.writeFileSync(path.join(dir, "OK-TO-TIKTOK.txt"), "tiktok");
  if (caption !== null) fs.writeFileSync(path.join(dir, "caption.txt"), caption.replace("{name}", path.basename(rel)));
  if (series) fs.writeFileSync(path.join(dir, "series.txt"), series);
  for (let i = 0; i < videos; i += 1) {
    seq += 1;
    fs.writeFileSync(path.join(dir, `reel-${i}.mp4`), bytes ?? Buffer.concat([MP4_HEAD, Buffer.from(`SYNTHETIC VIDEO ${rel} ${seq} ${"x".repeat(200 + seq)}`)]));
  }
  return dir;
}
reel("NEXUS-Standalone/toolbox-talk");
reel("NEXUS-Standalone/held-one", { hold: true });
reel("NEXUS-Standalone/not-released", { ok: false });
reel("NEXUS-Standalone/two-videos", { videos: 2 });
reel("NEXUS-Standalone/no-video", { videos: 0 });
reel("PRODUCT-BRIEFS/neck-fan");
reel("shiok-gadgets/fan-reel");
reel("Shiok Gadgets SG/lamp");
reel("NEXUS-Standalone/tiktok-only", { tiktok: true });
reel("NEXUS-Myth-or-Fact/Ep01", { series: "Myth or Fact\n1" });
reel("NEXUS-Myth-or-Fact/Ep02", { series: "Myth or Fact\n2", hold: true });
reel("NEXUS-Myth-or-Fact/Ep03", { series: "Myth or Fact\n3" });
reel("_kit/template", {});
const bigDir = path.join(SRC, "NEXUS-Standalone", "too-big");
fs.mkdirSync(bigDir, { recursive: true });
fs.writeFileSync(path.join(bigDir, "OK-TO-UPLOAD.txt"), "OK");
{
  const fd = fs.openSync(path.join(bigDir, "big.mp4"), "w");
  fs.ftruncateSync(fd, 10 * 1024 * 1024 + 1);
  fs.closeSync(fd);
}

// ---- users and workspaces
const trialEndsAt = new Date(Date.now() + 30 * 864e5);
const mkUser = async (id, username, isAdmin) => {
  await prisma.user.create({ data: { id, firebaseUid: `fb_${id}`, email: `${id}@nexus.test`, isAdmin, accessStatus: "ACTIVE", trialStartedAt: new Date(), trialEndsAt } });
  await prisma.$executeRawUnsafe(`UPDATE "User" SET username = ? WHERE id = ?`, username, id);
};
await mkUser("ri_owner", "KarthikNexusAIOS", true);
await mkUser("ri_customer", "demo_customer", true);
const mkWs = async (id, ownerId) => {
  await prisma.workspace.create({ data: { id, name: id, slug: id, type: "BUSINESS", ownerId } });
  await prisma.workspaceMember.create({ data: { workspaceId: id, userId: ownerId, role: "OWNER", status: "ACTIVE" } });
};
await mkWs("ws_owner_empty", "ri_owner");
await mkWs("ws_owner_reels", "ri_owner");
await mkWs("ws_customer", "ri_customer");
await prisma.postingSlot.create({ data: { workspaceId: "ws_customer", account: "customer.shop", time: "09:00" } });

const items = () => prisma.reelLibraryItem.findMany({ where: { workspaceId: "ws_owner_reels" }, orderBy: { createdAt: "asc" } });

try {
  await check("folder rules: ready, held, not released, no video, two videos, and never (product briefs, shiok-gadgets, Shiok brand, OK-TO-TIKTOK)", () => {
    const st = (rel, names) => rules.folderState(path.join(SRC, rel), names).state;
    assert.equal(st("a/b", ["ok-to-upload.txt", "x.mp4"]), "READY");
    assert.equal(st("a/b", ["ok-to-upload.txt", "on-hold.txt", "x.mp4"]), "HELD");
    assert.equal(st("a/b", ["x.mp4"]), "NOT_RELEASED");
    assert.equal(st("a/b", ["ok-to-upload.txt"]), "NO_VIDEO");
    assert.equal(st("a/b", ["ok-to-upload.txt", "x.mp4", "y.mp4"]), "MANY_VIDEOS");
    assert.equal(st("PRODUCT-BRIEFS/fan", ["ok-to-upload.txt", "x.mp4"]), "NEVER");
    assert.equal(st("x/shiok-gadgets/fan", ["ok-to-upload.txt", "x.mp4"]), "NEVER");
    assert.equal(st("Shiok Gadgets SG/fan", ["ok-to-upload.txt", "x.mp4"]), "NEVER");
    assert.equal(st("a/b", ["ok-to-upload.txt", "ok-to-tiktok.txt", "x.mp4"]), "NEVER");
    assert.equal(st("a/b", ["ok-to-upload.txt", "shiok-neck-fan-9x16.mp4"]), "NEVER", "Shiok in the video's own name");
  });

  await check("caption = caption.txt without its first line (CAPTION), stopping at the next section; series.txt read; bad series = standalone", () => {
    assert.deepEqual(rules.captionFrom("CAPTION\nLine one.\n\nLine two.\n\nHASHTAGS\n#x"), { caption: "Line one.\n\nLine two.", onHold: false });
    assert.equal(rules.captionFrom(null).caption, null);
    assert.deepEqual(rules.parseSeries("Myth or Fact\n4\n"), { series: "Myth or Fact", episode: 4 });
    assert.deepEqual(rules.parseSeries("Myth or Fact\nEp 2"), { series: "Myth or Fact", episode: 2 });
    assert.equal(rules.parseSeries("Only a name"), null);
    assert.equal(rules.parseSeries("Name\nzero"), null);
    assert.equal(rules.MAX_IMPORT_BYTES, 10 * 1024 * 1024);
  });

  await check("only the NEXUS Owner's reels workspace is used: none while it has no reels or slots; a customer admin never", async () => {
    assert.equal(await ai.ownerReelsWorkspace(), null, "no reels workspace yet");
    const r = await ai.runAutoImport();
    assert.equal(r.ran, false);
    await prisma.postingSlot.create({ data: { workspaceId: "ws_owner_reels", account: "nexus.demo", time: "20:00" } });
    assert.deepEqual(await ai.ownerReelsWorkspace(), { workspaceId: "ws_owner_reels", ownerUserId: "ri_owner" });
  });

  await check("first scan: imports the released standalone reel and series episodes 1 and 3; held episode 2 is skipped and never holds up 3; too-big logged", async () => {
    const before = sha(path.join(SRC, "NEXUS-Standalone/toolbox-talk/reel-0.mp4"));
    const r = await ai.runAutoImport({ now: new Date("2026-12-02T01:00:00Z") });
    assert.equal(r.ran, true);
    if (r.failed) console.log("FAILED:", JSON.stringify(await prisma.reelAutoImport.findMany({ where: { status: "FAILED" }, select: { title: true, reason: true } })));
    assert.deepEqual(r.imported.sort(), ["Ep01", "Ep03", "toolbox-talk"]);
    assert.equal(r.tooLarge, 1);
    if (r.failed) console.log("FAILED:", JSON.stringify(await prisma.reelAutoImport.findMany({ where: { status: "FAILED" }, select: { title: true, reason: true } })));
    assert.equal(r.failed, 0);
    const rows = await items();
    assert.equal(rows.length, 3);
    const talk = rows.find((i) => i.title === "toolbox-talk");
    assert.equal(talk.caption, "Hello from toolbox-talk.", "first line CAPTION and the hashtag section left out");
    assert.equal(talk.series, null);
    assert.equal(talk.brand, "NEXUS");
    assert.equal(talk.originalName, "NEXUS-Standalone/toolbox-talk/reel-0.mp4");
    assert.ok(lib.isLibraryFile(talk.filePath), "NEXUS keeps its own copy in the library folder");
    assert.equal(sha(talk.filePath), before);
    assert.equal(sha(path.join(SRC, "NEXUS-Standalone/toolbox-talk/reel-0.mp4")), before, "the original is not changed");
    const ep1 = rows.find((i) => i.title === "Ep01");
    assert.deepEqual([ep1.series, ep1.episode], ["Myth or Fact", 1]);
    for (const i of rows) assert.ok(brand.mayPost(brand.resolveBrand(i.brand, `${i.originalName}/${i.filePath}`), "instagram"));
    const titles = rows.map((i) => i.title);
    for (const never of ["held-one", "not-released", "two-videos", "no-video", "neck-fan", "fan-reel", "lamp", "tiktok-only", "Ep02", "too-big", "template"]) {
      assert.ok(!titles.includes(never), `${never} not imported`);
    }
    const big = await prisma.reelAutoImport.findFirst({ where: { title: "too-big" } });
    assert.equal(big.status, "TOO_LARGE");
  });

  await check("nothing goes in twice: a second scan adds nothing, and a copy of the same video in another folder is a duplicate", async () => {
    const r = await ai.runAutoImport();
    assert.deepEqual([r.imported.length, r.tooLarge], [0, 0], "already looked at");
    const copyDir = path.join(SRC, "NEXUS-Standalone", "toolbox-talk-copy");
    fs.mkdirSync(copyDir);
    fs.writeFileSync(path.join(copyDir, "OK-TO-UPLOAD.txt"), "OK");
    fs.copyFileSync(path.join(SRC, "NEXUS-Standalone/toolbox-talk/reel-0.mp4"), path.join(copyDir, "same-video.mp4"));
    const r2 = await ai.runAutoImport();
    assert.equal(r2.imported.length, 0);
    assert.equal(r2.duplicates, 1);
    assert.equal((await items()).length, 3);
  });

  await check("a reel Ravi already uploaded through Chrome (same bytes, different name) is not added again", async () => {
    const dir = reel("NEXUS-Standalone/uploaded-by-hand");
    const file = path.join(dir, "reel-0.mp4");
    const bytes = fs.readFileSync(file);
    const libDir = path.join(REELS_ROOT, "library", "ws_owner_reels");
    fs.mkdirSync(libDir, { recursive: true });
    const handCopy = path.join(libDir, "uploaded-by-hand.mp4");
    fs.writeFileSync(handCopy, bytes);
    await prisma.reelLibraryItem.create({ data: { workspaceId: "ws_owner_reels", filePath: handCopy, originalName: "Chrome/uploaded-by-hand.mp4", sizeBytes: bytes.length, title: "Uploaded by hand" } });
    const r = await ai.runAutoImport();
    assert.equal(r.imported.length, 0);
    assert.equal(r.duplicates, 1);
  });

  await check("series: releasing held episode 2 brings it in; the series then has 1, 2 and 3", async () => {
    fs.rmSync(path.join(SRC, "NEXUS-Myth-or-Fact/Ep02/ON-HOLD.txt"));
    const r = await ai.runAutoImport();
    assert.deepEqual(r.imported, ["Ep02"]);
    const eps = (await items()).filter((i) => i.series === "Myth or Fact");
    assert.deepEqual(eps.map((i) => i.episode).sort(), [1, 2, 3]);
  });

  await check("a caption file that says hold is respected", async () => {
    reel("NEXUS-Standalone/caption-hold", { caption: "ON HOLD: wait for Durga\nCAPTION\nHi." });
    const r = await ai.runAutoImport();
    assert.ok(!r.imported.includes("caption-hold"));
  });

  await check("the switch: off stops it; on again works; the customer's workspace is never touched", async () => {
    await prisma.reelAutoImportSettings.update({ where: { workspaceId: "ws_owner_reels" }, data: { enabled: false } });
    reel("NEXUS-Standalone/after-switch-off");
    assert.equal((await ai.runAutoImport()).ran, false);
    await prisma.reelAutoImportSettings.update({ where: { workspaceId: "ws_owner_reels" }, data: { enabled: true } });
    assert.deepEqual((await ai.runAutoImport()).imported, ["after-switch-off"]);
    assert.equal(await prisma.reelLibraryItem.count({ where: { workspaceId: "ws_customer" } }), 0);
    assert.equal(await prisma.reelAutoImport.count({ where: { NOT: { workspaceId: "ws_owner_reels" } } }), 0);
  });

  await check("the morning brief (also sent to Telegram) gets one line in the reels part", async () => {
    const line = await ai.autoImportBriefLine("ws_owner_reels");
    assert.match(line, /^\d+ new reels added to the library automatically: .+\.( \d+ not added \(too big or could not be read\)\.)?$/);
    const sec = await sections.postsSection({ workspaceId: "ws_owner_reels", userId: "ri_owner", date: "2026-12-02", since: new Date(0), now: new Date(), deps: { executeTool: async () => ({}), listDocuments: () => [] } });
    assert.ok(sec.items.some((i) => /added to the library automatically/.test(i)));
    assert.equal(await ai.autoImportBriefLine("ws_customer"), null);
    assert.equal(rules.briefLine([], 0), null);
  });

  await check("rule 1: ON-HOLD and unreleased episodes never hold up others; a released episode that cannot go in (no video, two videos, too big) does", () => {
    const ep = (n, state, done = false) => ({ folder: `s/e${n}`, state, series: { series: "S", episode: n }, done });
    const order = (list) => rules.importOrder(list).map((c) => c.folder);
    assert.deepEqual(order([ep(1, "HELD"), ep(2, "READY")]), ["s/e2"], "held episode 1 skipped");
    assert.deepEqual(order([ep(1, "NOT_RELEASED"), ep(2, "READY")]), ["s/e2"]);
    assert.deepEqual(order([ep(1, "NO_VIDEO"), ep(2, "READY")]), [], "released episode 1 not in the library: wait");
    assert.deepEqual(order([ep(1, "MANY_VIDEOS"), ep(2, "READY")]), []);
    assert.deepEqual(order([ep(1, "TOO_LARGE"), ep(2, "READY")]), []);
    assert.deepEqual(order([ep(1, "NO_VIDEO", true), ep(2, "READY")]), ["s/e2"], "already in the library: no wait");
    assert.deepEqual(order([ep(3, "READY"), ep(1, "READY"), ep(2, "HELD")]), ["s/e1", "s/e3"], "in episode order");
  });

  await check("rule 3: series names match without case (ordering and the library check)", () => {
    assert.equal(rules.seriesKey("Last price ah?"), rules.seriesKey("  LAST   PRICE AH? "));
    const mixed = [
      { folder: "x/e2", state: "READY", series: { series: "last PRICE ah?", episode: 2 }, done: false },
      { folder: "x/e1", state: "NO_VIDEO", series: { series: "LAST PRICE AH?", episode: 1 }, done: false },
    ];
    assert.deepEqual(rules.importOrder(mixed), [], "one series: episode 2 waits for released episode 1");
  });

  await check("rule 2: an item already in the library is never changed (LPA Ep01: on hold, planned 6 Dec 08:00); its new episode joins the same series", async () => {
    const libDir0 = path.join(REELS_ROOT, "library", "ws_owner_reels");
    fs.mkdirSync(libDir0, { recursive: true });
    const ep1File = path.join(libDir0, "nexus-lpa-ep01-9x16.mp4");
    fs.writeFileSync(ep1File, Buffer.concat([MP4_HEAD, Buffer.from("LPA EP01 AS UPLOADED")]));
    const ep1 = await prisma.reelLibraryItem.create({
      data: { workspaceId: "ws_owner_reels", filePath: ep1File, originalName: "NEXUS-Last-Price-Ah/Ep01/nexus-lpa-ep01-9x16.mp4", sizeBytes: fs.statSync(ep1File).size, title: "LPA Ep01", caption: "Owner's own caption", series: "Last price ah?", episode: 1, onHold: true },
    });
    const slot = await prisma.postingSlot.create({ data: { workspaceId: "ws_owner_reels", account: "nexus.demo", time: "08:00" } });
    const plan = await prisma.scheduledPost.create({ data: { workspaceId: "ws_owner_reels", slotId: slot.id, account: "nexus.demo", date: "2026-12-06", time: "08:00", runAt: new Date("2026-12-06T00:00:00Z"), filePath: ep1File, caption: "Owner's own caption", status: "PLANNED" } });
    const snap = async () => ({ item: await prisma.reelLibraryItem.findUnique({ where: { id: ep1.id } }), plan: await prisma.scheduledPost.findUnique({ where: { id: plan.id } }) });
    const before = await snap();
    // Ep01's folder: held, with its series in capitals. Ep02: released, different case.
    reel("NEXUS-Last-Price-Ah/Ep01-used-car-dealer", { series: "LAST PRICE AH?\n1", hold: true });
    reel("NEXUS-Last-Price-Ah/Ep02-can-give-discount", { series: "last price ah?\n2" });
    let r = await ai.runAutoImport();
    assert.deepEqual(r.imported, ["Ep02-can-give-discount"], "Ep02 goes in; held Ep01 never blocks it");
    const ep2 = await prisma.reelLibraryItem.findFirst({ where: { title: "Ep02-can-give-discount" } });
    assert.deepEqual([ep2.series, ep2.episode], ["Last price ah?", 2], "the library's own spelling: one series, not two");
    assert.deepEqual(await snap(), before, "Ep01 and its 6 Dec 08:00 plan unchanged");
    // Ep01's folder released later with a new render (different bytes): still never touched or added twice.
    fs.rmSync(path.join(SRC, "NEXUS-Last-Price-Ah/Ep01-used-car-dealer/ON-HOLD.txt"));
    r = await ai.runAutoImport();
    assert.equal(r.imported.length, 0);
    assert.equal(await prisma.reelLibraryItem.count({ where: { series: "Last price ah?", episode: 1 } }), 1, "no second Ep01");
    assert.deepEqual(await snap(), before, "still unchanged: hold, series, caption and plan");
    const src = fs.readFileSync(path.join(PROJECT, "lib/nexus/reels/auto-import.ts"), "utf8");
    assert.ok(!/reelLibraryItem\.(update|upsert|delete)/.test(src), "the importer has no code that changes a library item");
  });

  await check("posted and cleaned folders (POSTED-CLEANED.txt) and folders with no video are never imported; a cleaned episode does not block the next", async () => {
    assert.equal(rules.folderState(path.join(SRC, "a"), ["posted-cleaned.txt", "caption.txt", "reel-slug.txt"]).state, "CLEANED");
    assert.equal(rules.folderState(path.join(SRC, "a"), ["posted-cleaned.txt", "ok-to-upload.txt", "x.mp4"]).state, "CLEANED", "even if a video came back");
    assert.equal(rules.folderState(path.join(SRC, "a"), ["ok-to-upload.txt", "reel-slug.txt", "caption.txt"]).state, "NO_VIDEO");
    const cleanedDir = reel("NEXUS-Standalone/already-posted", { videos: 0 });
    fs.writeFileSync(path.join(cleanedDir, "POSTED-CLEANED.txt"), "cleaned");
    fs.writeFileSync(path.join(cleanedDir, "REEL-SLUG.txt"), "already-posted");
    fs.rmSync(path.join(cleanedDir, "OK-TO-UPLOAD.txt"));
    const order = rules.importOrder([
      { folder: "s/e1", state: "CLEANED", series: { series: "S", episode: 1 }, done: false },
      { folder: "s/e2", state: "READY", series: { series: "S", episode: 2 }, done: false },
    ]);
    assert.deepEqual(order.map((o) => o.folder), ["s/e2"]);
    const r = await ai.runAutoImport();
    assert.ok(!r.imported.includes("already-posted"));
  });

  await check("clean-up rules: posted at least once, nothing planned/approved/posting, last post 10+ days ago (Singapore date); due once a day from 3am", () => {
    const today = "2026-12-03";
    assert.equal(cr.qualifies([{ status: "PUBLISHED", date: "2026-11-23" }], today).ok, true, "exactly 10 days");
    assert.equal(cr.qualifies([{ status: "PUBLISHED", date: "2026-11-24" }], today).ok, false, "9 days");
    assert.equal(cr.qualifies([{ status: "PUBLISHED", date: "2026-11-01" }, { status: "PUBLISHED", date: "2026-11-30" }], today).ok, false, "the LATEST post counts");
    assert.equal(cr.qualifies([{ status: "PUBLISHED", date: "2026-11-01" }, { status: "PLANNED", date: "2026-12-05" }], today).ok, false, "still planned");
    assert.equal(cr.qualifies([{ status: "PUBLISHED", date: "2026-11-01" }, { status: "APPROVED", date: "2026-12-04" }], today).ok, false);
    assert.equal(cr.qualifies([{ status: "SKIPPED", date: "2026-11-01" }], today).ok, false, "never posted");
    assert.equal(cr.qualifies([], today).ok, false);
    const at = (iso) => new Date(iso);
    assert.equal(cr.cleanupDue({ cleanupEnabled: false, lastCleanupOn: null }, at("2026-12-02T20:00:00Z")), false, "off");
    assert.equal(cr.cleanupDue({ cleanupEnabled: true, lastCleanupOn: null }, at("2026-12-02T18:30:00Z")), false, "2:30am SG");
    assert.equal(cr.cleanupDue({ cleanupEnabled: true, lastCleanupOn: null }, at("2026-12-02T19:05:00Z")), true, "3:05am SG");
    assert.equal(cr.cleanupDue({ cleanupEnabled: true, lastCleanupOn: "2026-12-03" }, at("2026-12-02T23:00:00Z")), false, "once a day");
    assert.deepEqual(cr.parseScriptTotals("...\nFreed: 0.25 GB. C: free now: 40.1 GB"), { freedBytes: Math.round(0.25 * 1024 ** 3), freeGb: 40.1 });
    assert.equal(cr.cleanupBriefLine({ cleaned: 2, bytesFreed: 1.5 * 1024 ** 3, freeGb: 41.2, failed: 0 }), "Reels cleaned: 2, 1.50 GB freed, C: free now 41.2 GB.");
    assert.equal(cr.cleanupBriefLine({ cleaned: 0, bytesFreed: 0, freeGb: 40, failed: 0 }), null);
  });

  // Library videos for the clean-up (in NEXUS's own library folder), with their posting history.
  const libDir = path.join(REELS_ROOT, "library", "ws_owner_reels");
  const libVideo = async (name, posts, { inLibrary = true, released = "same", releasedDir = null } = {}) => {
    const file = inLibrary ? path.join(libDir, name) : path.join(TMP, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.concat([MP4_HEAD, Buffer.from(`SYNTHETIC ${name}`)]));
    const item = await prisma.reelLibraryItem.create({ data: { workspaceId: "ws_owner_reels", filePath: file, originalName: `NEXUS-Standalone/${name.replace(/\.mp4$/, "")}/${name}`, sizeBytes: fs.statSync(file).size, title: name } });
    let i = 0;
    for (const [status, date] of posts) {
      i += 1;
      const slot = await prisma.postingSlot.create({ data: { workspaceId: "ws_owner_reels", account: "nexus.demo", time: `0${i}:00`.slice(-5) } });
      await prisma.scheduledPost.create({ data: { workspaceId: "ws_owner_reels", slotId: slot.id, account: "nexus.demo", date, time: slot.time, runAt: new Date(`${date}T0${i}:00:00+08:00`), filePath: file, status } });
    }
    // The released copy in nexus-reels (the script finds the reel by this name).
    // It is the same video NEXUS posted (same bytes), unless the check says otherwise.
    const rel = releasedDir ?? path.join(SRC, "NEXUS-Standalone", `released-${name.replace(/\.mp4$/, "")}`);
    fs.mkdirSync(rel, { recursive: true });
    if (released === "same") fs.copyFileSync(file, path.join(rel, name));
    else fs.writeFileSync(path.join(rel, name), released);
    return item;
  };
  const old = await libVideo("posted-old.mp4", [["PUBLISHED", "2026-11-20"], ["PUBLISHED", "2026-11-22"]]);
  const recent = await libVideo("posted-recent.mp4", [["PUBLISHED", "2026-11-30"]]);
  const stillPlanned = await libVideo("posted-but-planned.mp4", [["PUBLISHED", "2026-11-01"], ["PLANNED", "2026-12-06"]]);
  const dupName = await libVideo("same-name.mp4", [["PUBLISHED", "2026-11-01"]]);
  fs.mkdirSync(path.join(SRC, "NEXUS-Standalone", "another-folder"), { recursive: true });
  fs.writeFileSync(path.join(SRC, "NEXUS-Standalone", "another-folder", "same-name.mp4"), "different reel, same file name");
  const willFail = await libVideo("script-fails.mp4", [["PUBLISHED", "2026-11-01"]]);
  // Security review guards: the script deletes every non-text file under the released copy's folder.
  const otherVideo = await libVideo("pub-other-video.mp4", [["PUBLISHED", "2026-11-01"]]);
  fs.writeFileSync(path.join(SRC, "NEXUS-Standalone", "released-pub-other-video", "unposted-v2.mp4"), "an unposted render in the same folder");
  const wrongBytes = await libVideo("pub-wrong-bytes.mp4", [["PUBLISHED", "2026-11-01"]], { released: "a different reel that happens to share the name" });
  const atRoot = await libVideo("pub-at-root.mp4", [["PUBLISHED", "2026-11-01"]], { releasedDir: SRC });
  const nested = await libVideo("pub-nested.mp4", [["PUBLISHED", "2026-11-01"]], { releasedDir: path.join(SRC, "NEXUS-Series-X") });
  fs.mkdirSync(path.join(SRC, "NEXUS-Series-X", "Ep02"), { recursive: true });
  fs.writeFileSync(path.join(SRC, "NEXUS-Series-X", "Ep02", "OK-TO-UPLOAD.txt"), "OK");
  const guarded = [otherVideo, wrongBytes, atRoot, nested];
  const CLEAN_NOW = new Date("2026-12-02T20:00:00Z"); // 4am Singapore, 3 Dec

  await check("clean-up is OFF by default; while off nothing runs and nothing is deleted", async () => {
    const calls = [];
    const r = await cleanup.runCleanupIfDue({ deps: { runScript: async (a) => (calls.push(a), { code: 0, stdout: "" }), freeGb: async () => 40, now: CLEAN_NOW } });
    assert.equal(r.ran, false);
    assert.equal(calls.length, 0);
    assert.ok(fs.existsSync(old.filePath));
  });

  await check("clean-up: script FIRST, then the library item and NEXUS's copy; recent, still-planned, same-name and failed ones are kept; render temp once; Instagram untouched", async () => {
    await prisma.reelAutoImportSettings.update({ where: { workspaceId: "ws_owner_reels" }, data: { cleanupEnabled: true } });
    process.env.NEXUS_REEL_CLEANUP_SCRIPT = path.join(TMP, "reel-cleanup.ps1");
    fs.writeFileSync(process.env.NEXUS_REEL_CLEANUP_SCRIPT, "# test stand-in; never run in this check");
    const calls = [];
    const pendingBefore = await prisma.pendingAction.count();
    const publishedBefore = await prisma.scheduledPost.count({ where: { status: "PUBLISHED" } });
    const deps = {
      now: CLEAN_NOW,
      freeGb: async () => 40.0,
      // The reviewed script's hash (the pin itself is checked against the real file further down).
      scriptSha256: async () => cr.CLEANUP_SCRIPT_SHA256,
      runScript: async (args) => {
        const name = args[1];
        // The library item must still be there when the script runs (script first).
        if (args[0] === "-Video") calls.push({ args, itemThere: (await prisma.reelLibraryItem.count({ where: { title: name } })) === 1 });
        else calls.push({ args });
        if (name === "script-fails.mp4") return { code: 1, stdout: "Refusing: something went wrong" };
        return { code: 0, stdout: `Reel: ${name}\nFreed: 0.01 GB. C: free now: 40.0 GB` };
      },
    };
    const r = await cleanup.runCleanupIfDue({ deps });
    assert.equal(r.ran, true);
    assert.deepEqual(r.cleaned, ["posted-old.mp4"]);
    assert.equal(r.failed, 1);
    assert.equal(r.skipped, 5, "same-name, another video in the folder, different bytes, reels-folder root, another released reel inside");
    const videoCalls = calls.filter((c) => c.args[0] === "-Video");
    assert.deepEqual(videoCalls.map((c) => c.args), [["-Video", "posted-old.mp4", "-PostedOn", "2026-11-22", "-Apply"], ["-Video", "script-fails.mp4", "-PostedOn", "2026-11-01", "-Apply"]], "latest post date passed; nothing else");
    assert.ok(videoCalls.every((c) => c.itemThere), "the script ran before NEXUS removed anything");
    assert.deepEqual(calls.at(-1).args, ["-RenderTemp", "-Apply"]);
    assert.equal(await prisma.reelLibraryItem.count({ where: { id: old.id } }), 0, "removed after the script");
    assert.equal(fs.existsSync(old.filePath), false, "NEXUS's own copy deleted");
    for (const kept of [recent, stillPlanned, dupName, willFail, ...guarded]) {
      assert.equal(await prisma.reelLibraryItem.count({ where: { id: kept.id } }), 1, kept.title);
      assert.ok(fs.existsSync(kept.filePath), kept.title);
    }
    assert.equal(await prisma.pendingAction.count(), pendingBefore, "no Instagram action of any kind");
    assert.equal(await prisma.scheduledPost.count({ where: { status: "PUBLISHED" } }), publishedBefore, "posting history kept");
    const logs = await prisma.reelCleanup.findMany({ orderBy: { createdAt: "asc" } });
    assert.deepEqual(
      logs.map((l) => [l.videoName, l.status]).sort(),
      [["posted-old.mp4", "CLEANED"], ["same-name.mp4", "SKIPPED"], ["script-fails.mp4", "FAILED"], ["render-temp", "CLEANED"], ...guarded.map((g) => [g.title, "SKIPPED"])].sort()
    );
    assert.ok(fs.existsSync(path.join(SRC, "NEXUS-Standalone", "released-pub-other-video", "unposted-v2.mp4")), "the unposted render is untouched");
    assert.equal(await cleanup.runCleanupIfDue({ deps }).then((x) => x.ran), false, "once a day");
    const refused = logs.find((l) => l.videoName === "script-fails.mp4");
    assert.match(refused.output, /exit code 1\); NEXUS's copy kept/, "a refusal (exit code 1) is FAILED for that reel and keeps NEXUS's copy");
  });

  await check("the morning brief gets one clean-up line: reels cleaned, GB freed, C: free space after", async () => {
    const line = await cleanup.cleanupBriefLineFor("ws_owner_reels", new Date(Date.now() + 60_000));
    assert.match(line, /^Reels cleaned: 1, \d+\.\d\d GB freed, C: free now 40\.0 GB\. 1 could not be cleaned\.$/);
    const sec = await sections.postsSection({ workspaceId: "ws_owner_reels", userId: "ri_owner", date: "2026-12-03", since: new Date(0), now: new Date(), deps: { executeTool: async () => ({}), listDocuments: () => [] } });
    assert.ok(sec.items.some((i) => /^Reels cleaned: 1/.test(i)));
  });

  await check("hash pin: a changed script is never run; the run is logged FAILED ('cleanup script changed') and everything is kept", async () => {
    const calls = [];
    const itemsBefore = await prisma.reelLibraryItem.count();
    const r = await cleanup.runCleanupIfDue({
      deps: {
        now: new Date("2026-12-04T20:00:00Z"), // 4am Singapore, 5 Dec
        freeGb: async () => 40,
        scriptSha256: async () => "0".repeat(64),
        runScript: async (a) => (calls.push(a), { code: 0, stdout: "" }),
      },
    });
    assert.equal(r.ran, false);
    assert.equal(r.reason, "cleanup script changed");
    assert.equal(calls.length, 0, "the script never ran");
    assert.equal(await prisma.reelLibraryItem.count(), itemsBefore, "nothing removed");
    const row = await prisma.reelCleanup.findFirst({ where: { videoName: "reel-cleanup.ps1" }, orderBy: { createdAt: "desc" } });
    assert.equal(row.status, "FAILED");
    assert.match(row.output, /^cleanup script changed: SHA-256 is 0{64}/);
    const s = await prisma.reelAutoImportSettings.findUnique({ where: { workspaceId: "ws_owner_reels" } });
    assert.match(s.lastCleanupSummary, /cleanup script changed/);
    assert.equal(cr.scriptHashMatches(cr.CLEANUP_SCRIPT_SHA256.toUpperCase()), true, "case does not matter");
    assert.equal(cr.scriptHashMatches(null), false, "an unreadable script never matches");
  });

  await check("hash pin: if the script changes part-way through a run, the run stops there and nothing more is run or deleted", async () => {
    const calls = [];
    let reads = 0;
    const itemsBefore = await prisma.reelLibraryItem.count();
    const r = await cleanup.runCleanupIfDue({
      deps: {
        now: new Date("2026-12-05T20:00:00Z"), // 4am Singapore, 6 Dec
        freeGb: async () => 40,
        // Right at the start: the reviewed script. From the first per-reel check on: changed.
        scriptSha256: async () => (++reads === 1 ? cr.CLEANUP_SCRIPT_SHA256 : "f".repeat(64)),
        runScript: async (a) => (calls.push(a), { code: 0, stdout: "Freed: 0.01 GB. C: free now: 40.0 GB" }),
      },
    });
    assert.equal(calls.length, 0, "no reel and no render-temp run");
    assert.ok(r.failed >= 1);
    assert.equal(await prisma.reelLibraryItem.count(), itemsBefore);
    const row = await prisma.reelCleanup.findFirst({ where: { videoName: "reel-cleanup.ps1" }, orderBy: { createdAt: "desc" } });
    assert.match(row.output, /^cleanup script changed: SHA-256 is f{64}/);
  });

  await check("hash pin matches the reviewed reel-cleanup.ps1 on this PC (and the default reader uses the fixed script path)", async () => {
    const real = cleanup.cleanupScript();
    if (!fs.existsSync(real)) {
      console.log("   (the real script is not on this PC: skipped)");
      return;
    }
    const actual = crypto.createHash("sha256").update(fs.readFileSync(real)).digest("hex");
    assert.equal(actual, cr.CLEANUP_SCRIPT_SHA256, "the script on this PC is the reviewed one");
  });

  await check("the real reel-cleanup.ps1 can be called from NEXUS and its totals read (a LIST-only run without -Apply; nothing is deleted)", async () => {
    delete process.env.NEXUS_REEL_CLEANUP_SCRIPT;
    const real = cleanup.cleanupScript();
    if (process.platform !== "win32" || !fs.existsSync(real)) {
      console.log("   (the real script is not on this PC: skipped)");
      return;
    }
    const res = await cleanup.defaultCleanupDeps().runScript(["-Video", "nexus-test-not-a-real-reel-xyz.mp4", "-PostedOn", "2026-11-01"]);
    assert.equal(res.code, 0, res.stdout);
    assert.match(res.stdout, /NOT FOUND in nexus-reels/);
    const t = cr.parseScriptTotals(res.stdout);
    assert.equal(t.freedBytes, 0);
    assert.ok(t.freeGb > 0, "C: free space read");
  });

  await check("wiring: starts with NEXUS (once soon after start, then every 10 minutes), can be switched off by setting, API is Owner only", () => {
    const inst = fs.readFileSync(path.join(PROJECT, "instrumentation.ts"), "utf8");
    assert.match(inst, /startReelAutoImport\(\)/);
    const src = fs.readFileSync(path.join(PROJECT, "lib/nexus/reels/auto-import.ts"), "utf8");
    assert.match(src, /NEXUS_REEL_AUTO_IMPORT === "off"/);
    assert.match(src, /setInterval\(tick, SCAN_EVERY_MS\)/);
    assert.equal(rules.SCAN_EVERY_MS, 10 * 60 * 1000);
    assert.ok(!/fetch\(|https?:\/\//.test(src), "the importer has no network calls");
    const route = fs.readFileSync(path.join(PROJECT, "app/api/workspaces/[workspaceId]/reels/auto-import/route.ts"), "utf8");
    assert.match(route, /if \(!isNexusOwner\(user, ownerIdsFrom\(process\.env\.NEXUS_OWNER_IDS\)\)\) throw new AuthFailure\(404/);
  });

  assert.equal(netCalls, 0, "no network was used");
  console.log(`\n${passed} checks passed.`);
} finally {
  globalThis.fetch = realFetch;
  await prisma.$disconnect();
  fs.rmSync(TMP, { recursive: true, force: true });
}
