// Checks the daily reel schedule: planning slots from the local queue and the
// Second Brain library, the one-per-day approval, timed publishing, skips,
// failures and missed days.
// Uses a fake Instagram adapter and a temporary reels folder, so nothing is posted.
// Run against a throwaway database:
//   (scripts/lib/test-db.mjs makes and migrates it)
//   npm run test:reels
import "./lib/test-db.mjs"; // throwaway database and test-only secrets; must load first
import assert from "node:assert/strict";
import { mock } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-reels-test-"));
process.env.NEXUS_REELS_ROOT = ROOT;
process.env.NEXUS_REEL_SCHEDULER = "off";
process.env.NEXUS_CREDENTIAL_ENCRYPTION_KEY ||= "reels-test-key-0123456789abcdef0123456789abcd";

const { prisma } = await import("../lib/prisma.ts");
const { encryptSecret } = await import("../lib/ai/crypto.ts");
const { connectorRegistry } = await import("../lib/nexus/connectors/registry.ts");
const scheduler = await import("../lib/nexus/reels/scheduler.ts");
const { isInsideReelsRoot, listQueued } = await import("../lib/nexus/reels/library.ts");
const reelLibrary = await import("../lib/nexus/reels/reel-library.ts");
const importRules = await import("../lib/nexus/reels/import-rules.ts");
const cloud = await import("../lib/nexus/reels/cloud.ts");

const RUN = `reels_${Date.now()}`;
const calls = [];
let failNext = false;

const realInstagram = connectorRegistry.get("instagram");
connectorRegistry.register({
  key: "instagram",
  name: "Instagram (test)",
  category: "MARKETING",
  authType: "API_KEY",
  status: "ACTIVE",
  description: "Fake Instagram for reel schedule tests",
  async testConnection() {
    return { success: true, status: "CONNECTED", latencyMs: 0 };
  },
  listTools() {
    return [
      {
        key: "instagram.publish_post",
        name: "Publish post",
        description: "publish",
        actionClass: "SEND_EXTERNAL",
        riskLevel: "HIGH",
        requiredScopes: [],
        inputSchema: z.object({ account: z.string(), type: z.string(), videoFilePath: z.string(), caption: z.string(), trial: z.boolean() }),
      },
    ];
  },
  async executeTool(toolKey, _context, input) {
    calls.push({ toolKey, input });
    if (failNext) {
      failNext = false;
      return { success: false, status: "FAILED", error: { code: "IG_ERROR", message: "Instagram rejected the video." }, fetchedAt: new Date().toISOString(), isLive: true };
    }
    return { success: true, status: "SUCCESS", data: { permalink: `https://instagram.com/reel/${calls.length}` }, fetchedAt: new Date().toISOString(), isLive: true };
  },
});

const TODAY = "2026-11-03";
const TOMORROW = scheduler.addDays(TODAY, 1);
const at = (time, date = TODAY) => scheduler.runAtFor(date, time);
const EARLY = at("07:00");

// Approval expiry uses the wall clock. Keep it on the same day as the synthetic scheduler.
mock.timers.enable({ apis: ["Date"], now: EARLY.getTime() });
let mtime = Date.UTC(2026, 9, 1) / 1000;
function addVideo(account, name, { trial = false, caption } = {}) {
  const folder = trial ? path.join(ROOT, account, "trial") : path.join(ROOT, account);
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, name);
  fs.writeFileSync(file, Buffer.from("0000ftypisom-test-video"));
  mtime += 60;
  fs.utimesSync(file, mtime, mtime);
  if (caption) fs.writeFileSync(file.replace(/\.[^.]+$/, ".txt"), caption);
  return file;
}

const userId = `usr_${RUN}`;
const workspaceId = `ws_${RUN}`;
await prisma.user.create({ data: { id: userId, firebaseUid: `fb_${RUN}`, email: `${RUN}@nexus.test` } });
await prisma.workspace.create({ data: { id: workspaceId, name: workspaceId, slug: workspaceId, type: "PERSONAL", ownerId: userId } });
const definition = await prisma.connectorDefinition.upsert({
  where: { key: "instagram" },
  update: {},
  create: { key: "instagram", name: "Instagram", description: "test", category: "MARKETING", authType: "API_KEY", status: "ACTIVE" },
});
const connection = await prisma.connectorConnection.create({
  data: {
    workspaceId,
    connectorDefinitionId: definition.id,
    connectedByUserId: userId,
    displayName: "Instagram",
    accountIdentifier: "@acct_a,@acct_b",
    status: "CONNECTED",
    encryptedCredentialData: encryptSecret(JSON.stringify({ apiKey: "test" })),
  },
});

// The first workspace checks captions exactly, so it has no caption line.
await prisma.reelSettings.create({ data: { workspaceId, captionFooter: "" } });
const slot = (account, time, trial = false) => prisma.postingSlot.create({ data: { workspaceId, account, time, trial } });
const postFor = (slotId, date = TODAY) => prisma.scheduledPost.findUnique({ where: { slotId_date: { slotId, date } } });

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

try {
  await check("Singapore dates and times", async () => {
    assert.equal(scheduler.localDate(new Date("2026-11-03T15:59:00Z")), "2026-11-03");
    assert.equal(scheduler.localDate(new Date("2026-11-03T16:00:00Z")), "2026-11-04");
    assert.equal(at("08:00").toISOString(), "2026-11-03T00:00:00.000Z");
    assert.equal(scheduler.validTime("20:00"), true);
    assert.equal(scheduler.validTime("24:00"), false);
    assert.equal(scheduler.validTime("8:00"), false);
  });

  const a8 = await slot("acct_a", "08:00");
  const a12 = await slot("acct_a", "12:00");
  const aTrial = await slot("acct_a", "10:00", true);
  const b8 = await slot("acct_b", "08:00");
  const firstA = addVideo("acct_a", "first.mp4", { caption: "My own caption" });
  addVideo("acct_a", "notes.txt");
  const trialVideo = addVideo("acct_a", "trial-one.mov", { trial: true });

  await check("each slot takes the oldest queued video once; empty slots are marked", async () => {
    const created = await scheduler.planDay(workspaceId, TODAY, EARLY);
    assert.equal(created, 4);
    const p8 = await postFor(a8.id);
    assert.equal(p8.status, "PLANNED");
    assert.equal(p8.filePath, firstA);
    assert.equal(p8.caption, "My own caption", "the .txt caption is used");
    assert.equal(p8.runAt.toISOString(), at("08:00").toISOString());
    assert.equal((await postFor(a12.id)).status, "NO_VIDEO", "the same video is never planned twice");
    const pt = await postFor(aTrial.id);
    assert.equal(pt.filePath, trialVideo);
    assert.equal(pt.trial, true);
    assert.equal((await postFor(b8.id)).status, "NO_VIDEO");
  });

  await check("slots whose time has passed are not planned", async () => {
    const past = await slot("acct_b", "06:00");
    await scheduler.planDay(workspaceId, TODAY, EARLY);
    assert.equal(await postFor(past.id), null);
    await prisma.postingSlot.delete({ where: { id: past.id } });
  });

  await check("planning again changes nothing, even when run twice at once", async () => {
    const [x, y] = await Promise.all([scheduler.planDay(workspaceId, TODAY, EARLY), scheduler.planDay(workspaceId, TODAY, EARLY)]);
    assert.equal(x + y, 0);
    assert.equal(await prisma.scheduledPost.count({ where: { workspaceId, date: TODAY } }), 4);
  });

  await check("tomorrow does not reuse a video already planned for today", async () => {
    await Promise.all([scheduler.planDay(workspaceId, TOMORROW, EARLY), scheduler.planDay(workspaceId, TOMORROW, EARLY)]);
    assert.equal(await prisma.scheduledPost.count({ where: { workspaceId, date: TOMORROW } }), 4, "one post per slot, no duplicates");
    assert.equal((await postFor(a8.id, TOMORROW)).status, "NO_VIDEO");
  });

  let bVideo;
  await check("an empty slot is filled once a video arrives", async () => {
    bVideo = addVideo("acct_b", "b-one.mp4");
    assert.equal(await scheduler.planDay(workspaceId, TODAY, EARLY), 1);
    const pb = await postFor(b8.id);
    assert.equal(pb.status, "PLANNED");
    assert.equal(pb.filePath, bVideo);
  });

  await check("captions can be edited before approval", async () => {
    const pb = await postFor(b8.id);
    await scheduler.updatePlannedCaption(workspaceId, pb.id, "Edited caption");
    assert.equal((await postFor(b8.id)).caption, "Edited caption");
    await assert.rejects(scheduler.updatePlannedCaption(`ws_other_${RUN}`, pb.id, "x"), /not posted yet/, "other workspaces cannot edit");
  });

  await check("fillCaptions never throws when no AI provider is set up", async () => {
    const written = await scheduler.fillCaptions(workspaceId, [TODAY]);
    assert.equal(typeof written, "number");
  });

  await check("approving the day queues one approved action per reel with a video", async () => {
    const result = await scheduler.approveDay(workspaceId, TODAY, userId, EARLY);
    assert.equal(result.approved, 3);
    assert.deepEqual(result.problems, [], "empty slots are shown on the page, not reported as problems");
    const p8 = await postFor(a8.id);
    assert.equal(p8.status, "APPROVED");
    const action = await prisma.pendingAction.findUnique({ where: { id: p8.pendingActionId } });
    assert.equal(action.status, "APPROVED");
    assert.equal(action.toolKey, "instagram.publish_post");
    assert.equal(action.connectionId, connection.id);
    assert.deepEqual(JSON.parse(action.inputJson), { account: "acct_a", type: "REEL", videoFilePath: firstA, caption: "My own caption", trial: false });
    const trialAction = await prisma.pendingAction.findUnique({ where: { id: (await postFor(aTrial.id)).pendingActionId } });
    assert.equal(JSON.parse(trialAction.inputJson).trial, true);
    await assert.rejects(scheduler.updatePlannedCaption(`ws_other_${RUN}`, p8.id, "late edit"), /not posted yet/, "other workspaces cannot edit");
    assert.equal((await scheduler.approveDay(workspaceId, TODAY, userId, EARLY)).approved, 0, "approving again adds nothing");
  });

  await check("nothing is posted before its time", async () => {
    assert.equal(await scheduler.publishDue(new Date(at("08:00").getTime() - 60000)), 0);
    assert.equal(calls.length, 0);
  });

  await check("at its time a reel is posted once and its video moves to posted/", async () => {
    assert.equal(await scheduler.publishDue(at("08:01")), 2, "both 08:00 reels");
    assert.equal(calls.length, 2);
    const call = calls.find((c) => c.input.account === "acct_a");
    assert.equal(call.input.__nexus_approved, true);
    const p8 = await postFor(a8.id);
    assert.equal(p8.status, "PUBLISHED");
    assert.match(p8.permalink, /^https:\/\/instagram\.com\/reel\//);
    assert.equal((await prisma.pendingAction.findUnique({ where: { id: p8.pendingActionId } })).status, "EXECUTED");
    assert.equal(fs.existsSync(firstA), false);
    assert.equal(fs.existsSync(path.join(ROOT, "acct_a", "posted", "first.mp4")), true);
    assert.equal(fs.existsSync(path.join(ROOT, "acct_a", "posted", "first.txt")), true, "caption file moves too");
    assert.equal(await scheduler.publishDue(at("08:05")), 0, "never posted twice");
    assert.equal(calls.length, 2);
  });

  await check("a failed post is marked failed with Instagram's message", async () => {
    failNext = true;
    assert.equal(await scheduler.publishDue(at("10:00")), 0);
    const pt = await postFor(aTrial.id);
    assert.equal(pt.status, "FAILED");
    assert.equal(pt.errorMessage, "Instagram rejected the video.");
    assert.equal(fs.existsSync(trialVideo), true, "the video stays in the queue");
  });

  await check("a skipped approved reel is never posted", async () => {
    const extra = addVideo("acct_a", "second.mp4");
    const late = await slot("acct_a", "20:00");
    await scheduler.planDay(workspaceId, TODAY, at("12:30"));
    assert.equal((await postFor(a12.id)).status, "NO_VIDEO", "a slot whose time has passed is not filled");
    assert.equal((await postFor(late.id)).filePath, extra, "the video goes to the next slot");
    await scheduler.approveDay(workspaceId, TODAY, userId, at("12:30"));
    const p20 = await postFor(late.id);
    await scheduler.skipPost(workspaceId, p20.id);
    assert.equal((await postFor(late.id)).status, "SKIPPED");
    assert.equal((await prisma.pendingAction.findUnique({ where: { id: p20.pendingActionId } })).status, "REJECTED");
    const before = calls.length;
    await scheduler.publishDue(at("20:01"));
    assert.equal(calls.length, before);
    await assert.rejects(scheduler.skipPost(workspaceId, p20.id), /can no longer be skipped/);
  });

  await check("only videos inside the reels folder can be approved or posted", async () => {
    assert.equal(isInsideReelsRoot(path.join(ROOT, "acct_a", "x.mp4")), true);
    assert.equal(isInsideReelsRoot(path.join(ROOT, "..", "elsewhere.mp4")), false);
    assert.equal(isInsideReelsRoot(ROOT), false);
    const outside = await slot("acct_b", "21:00");
    const post = await prisma.scheduledPost.create({
      data: { workspaceId, slotId: outside.id, account: "acct_b", date: TODAY, time: "21:00", runAt: at("21:00"), filePath: path.join(os.tmpdir(), "outside.mp4"), status: "PLANNED" },
    });
    const result = await scheduler.approveDay(workspaceId, TODAY, userId, EARLY);
    assert.ok(result.problems.includes("21:00 @acct_b: no video"));
    assert.equal((await prisma.scheduledPost.findUnique({ where: { id: post.id } })).status, "PLANNED");
  });

  await check("approving more than 30 minutes after a reel's time does not post it late", async () => {
    const overdue = await slot("acct_b", "13:00");
    addVideo("acct_b", "b-two.mp4");
    await scheduler.planDay(workspaceId, TODAY, at("12:30"));
    assert.equal((await postFor(overdue.id)).status, "PLANNED");
    const result = await scheduler.approveDay(workspaceId, TODAY, userId, at("13:31"));
    assert.ok(result.problems.some((p) => p.startsWith("13:00 @acct_b: time has passed")));
    assert.equal((await postFor(overdue.id)).status, "PLANNED");
    await scheduler.skipPost(workspaceId, (await postFor(overdue.id)).id);
  });

  await check("accounts that are not connected are reported, not approved", async () => {
    const other = await slot("acct_c", "22:00");
    addVideo("acct_c", "c-one.mp4");
    await scheduler.planDay(workspaceId, TODAY, at("12:30"));
    const result = await scheduler.approveDay(workspaceId, TODAY, userId, at("12:30"));
    assert.ok(result.problems.includes("22:00 @acct_c: Instagram account not connected"));
    assert.equal((await postFor(other.id)).status, "PLANNED");
  });

  await check("reels left from an earlier day are marked missed, not posted late", async () => {
    await scheduler.approveDay(workspaceId, TOMORROW, userId, EARLY);
    const before = calls.length;
    await scheduler.publishDue(at("09:00", scheduler.addDays(TODAY, 2)));
    assert.equal(calls.length, before);
    assert.equal((await postFor(a12.id)).status, "MISSED");
    assert.equal((await postFor(b8.id, TOMORROW)).status, "MISSED");
  });

  await check("the queue lists videos oldest first and skips posted ones", async () => {
    const queued = await listQueued("acct_a", false);
    assert.deepEqual(queued.map((r) => r.fileName), ["second.mp4"]);
  });

  // ---------------------------------------------------------------------------
  // Second Brain reels library
  // ---------------------------------------------------------------------------

  await check("import: vertical videos only, captions and holds from the day folder", async () => {
    const files = [
      { path: "Series/Day01/NEXUS-Day01-9x16.mp4", size: 10 },
      { path: "Series/Day01/nexus-day01.mp4", size: 9 },
      { path: "Series/Day01/caption.txt", size: 1 },
      { path: "Series/Day02/NEXUS-Day02-16x9.mp4", size: 8 },
      { path: "Series/Day02/NEXUS-Day02-9x16.mp4", size: 7 },
      { path: "Series/Day10/NEXUS-Day10-9x16.mp4", size: 6 },
      { path: "Series/Day22/NEXUS-Day22-Approval-9x16.mp4", size: 5 },
      { path: "Series/Day22/ON-HOLD.txt", size: 1 },
      { path: "Series/reel-01-not-another-chatbot.mp4", size: 4 },
      { path: "Series/INSTAGRAM.md", size: 1 },
    ];
    const plan = importRules.planImport(files);
    assert.deepEqual(
      plan.map((p) => [p.title, p.episode, p.series, p.videoPath.split("/").pop()]),
      [
        ["Day 1", 1, "Series", "NEXUS-Day01-9x16.mp4"],
        ["Day 2", 2, "Series", "NEXUS-Day02-9x16.mp4"],
        ["Day 10", 10, "Series", "NEXUS-Day10-9x16.mp4"],
        ["Day 22", 22, "Series", "NEXUS-Day22-Approval-9x16.mp4"],
        ["not another chatbot", null, null, "reel-01-not-another-chatbot.mp4"],
      ]
    );
    assert.equal(plan[0].captionPath, "Series/Day01/caption.txt");
    assert.equal(plan[3].holdMarkerPath, "Series/Day22/ON-HOLD.txt");
    assert.equal(plan[4].captionPath, null);
  });

  await check("import: only the Instagram caption block is used", async () => {
    const text = [
      "ON HOLD - DO NOT POST (see ON-HOLD.txt)",
      "",
      "CAPTION (Instagram / TikTok / YouTube description / LinkedIn)",
      "",
      "Every campaign starts with one sentence.",
      "",
      "Day 1/30 · NEXUS series",
      "#NEXUS30 #AIWorkflow",
      "",
      "YOUTUBE SHORTS TITLE",
      "One idea | NEXUS Day 1",
      "",
      "ALT TEXT",
      "On white, one idea card.",
    ].join("\r\n");
    assert.deepEqual(importRules.parseCaptionFile(text), {
      caption: "Every campaign starts with one sentence.\n\nDay 1/30 · NEXUS series\n#NEXUS30 #AIWorkflow",
      onHold: true,
    });
    assert.deepEqual(importRules.parseCaptionFile("Just a caption\n#tag"), { caption: "Just a caption\n#tag", onHold: false });
    assert.deepEqual(importRules.parseCaptionFile("  "), { caption: null, onHold: false });
  });

  const libUser = `usr_lib_${RUN}`;
  const libWs = `ws_lib_${RUN}`;
  await prisma.user.create({ data: { id: libUser, firebaseUid: `fb_lib_${RUN}`, email: `lib_${RUN}@nexus.test` } });
  await prisma.workspace.create({ data: { id: libWs, name: libWs, slug: libWs, type: "PERSONAL", ownerId: libUser } });
  await prisma.connectorConnection.create({
    data: {
      workspaceId: libWs,
      connectorDefinitionId: definition.id,
      connectedByUserId: libUser,
      displayName: "Instagram",
      accountIdentifier: "@main,@second",
      status: "CONNECTED",
      encryptedCredentialData: encryptSecret(JSON.stringify({ apiKey: "test" })),
    },
  });
  let videoFill = 1;
  const video = (size = 64) => {
    const bytes = Buffer.alloc(size, videoFill++ % 250); // each test video has its own content
    bytes.write("ftypisom", 4, "latin1");
    return bytes;
  };
  const streamOf = (buf) => new ReadableStream({ start(c) { c.enqueue(new Uint8Array(buf)); c.close(); } });
  const addItem = (name, extra = {}) =>
    reelLibrary.addLibraryItem({ workspaceId: libWs, originalName: name, expectedSize: 64, title: name, body: streamOf(video()), ...extra });
  const items = {};

  await check("library upload: saved under the library folder, re-uploads are skipped, broken files refused", async () => {
    for (let day = 1; day <= 8; day++) {
      const r = await addItem(`S/Day0${day}/v-9x16.mp4`, { title: `Day ${day}`, series: "S", episode: day, caption: `Day ${day} caption`, onHold: day === 5 });
      items[`d${day}`] = r.id;
    }
    for (const n of [1, 2, 3, 4]) items[`s${n}`] = (await addItem(`S/reel-0${n}.mp4`)).id;
    const again = await addItem("S/Day01/v-9x16.mp4", { title: "Day 1", series: "S", episode: 1 });
    assert.deepEqual(again, { id: items.d1, duplicate: true });
    const row = await prisma.reelLibraryItem.findUnique({ where: { id: items.d1 } });
    assert.equal(reelLibrary.isLibraryFile(row.filePath), true);
    assert.equal(fs.statSync(row.filePath).size, 64);
    await assert.rejects(
      reelLibrary.addLibraryItem({ workspaceId: libWs, originalName: "x.mp4", expectedSize: 999, title: "x", body: streamOf(video()) }),
      /did not arrive complete/
    );
    await assert.rejects(
      reelLibrary.addLibraryItem({ workspaceId: libWs, originalName: "y.mp4", expectedSize: 5, title: "y", body: streamOf(Buffer.from("hello")) }),
      /not an MP4 or MOV/
    );
    assert.equal(await prisma.reelLibraryItem.count({ where: { workspaceId: libWs } }), 12);
  });

  await check("library upload: a video over 10 MB arrives whole through the Next.js proxy body copy", async () => {
    // Next.js copies each request body through proxy.ts and cuts it at experimental.proxyClientMaxBodySize
    // (default 10 MB). This runs a real HTTP upload through that same Next.js code with our config.
    const { default: nextConfig } = await import("../next.config.ts");
    const { INSTAGRAM_REEL_MAX_BYTES } = await import("../lib/nexus/media/temp-upload.ts");
    const { getCloneableBody } = await import("next/dist/server/body-streams.js");
    const limit = nextConfig.experimental?.proxyClientMaxBodySize;
    assert.ok(typeof limit === "number" && limit >= INSTAGRAM_REEL_MAX_BYTES, "proxy body limit must cover 300 MB reels");

    const size = 12 * 1024 * 1024 + 4321; // just over the old 10 MB cut
    const big = video(size);
    const upload = async (bodyLimit, name) => {
      const http = await import("node:http");
      const { Readable } = await import("node:stream");
      const server = http.createServer(async (req, res) => {
        try {
          const cloneable = getCloneableBody(req, bodyLimit);
          cloneable.cloneBodyStream(); // what Next.js hands to proxy.ts
          await cloneable.finalize(); // what the route then reads
          const result = await reelLibrary.addLibraryItem({
            workspaceId: libWs, originalName: name, expectedSize: size, title: name, body: Readable.toWeb(req),
          });
          res.writeHead(200).end(JSON.stringify(result));
        } catch (err) {
          res.writeHead(400).end(JSON.stringify({ error: err.message }));
        }
      });
      await new Promise((r) => server.listen(0, "127.0.0.1", r));
      try {
        const res = await fetch(`http://127.0.0.1:${server.address().port}/`, { method: "POST", body: big, headers: { "content-type": "application/octet-stream" } });
        return { status: res.status, body: await res.json() };
      } finally {
        await new Promise((r) => server.close(r));
      }
    };

    const warn = console.warn;
    console.warn = () => undefined; // Next.js warns when it cuts the body
    let cut;
    try {
      cut = await upload(undefined, "Big/cut-at-default.mp4");
    } finally {
      console.warn = warn;
    }
    assert.equal(cut.status, 400, "the default 10 MB limit must still reproduce the cut");
    assert.match(cut.body.error, /did not arrive complete/);

    const ok = await upload(limit, "Big/over-10mb.mp4");
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.duplicate, false);
    const row = await prisma.reelLibraryItem.findUnique({ where: { id: ok.body.id } });
    assert.equal(row.sizeBytes, size);
    assert.equal(fs.statSync(row.filePath).size, size);
    fs.rmSync(row.filePath, { force: true });
    await prisma.reelLibraryItem.delete({ where: { id: row.id } }); // keep the library as the later checks expect
  });

  const lib = async (id) => (await prisma.reelLibraryItem.findUnique({ where: { id } })).filePath;
  const libSlot = (account, time, trial = false) => prisma.postingSlot.create({ data: { workspaceId: libWs, account, time, trial } });
  // The recommended plan: the main account posts 3 new videos, the second reuses them (2 trial, 1 normal).
  const libSlots = {
    main8: await libSlot("main", "08:00"),
    second10t: await libSlot("second", "10:00", true),
    main1230: await libSlot("main", "12:30"),
    second15t: await libSlot("second", "15:00", true),
    main1930: await libSlot("main", "19:30"),
    second21: await libSlot("second", "21:00"),
  };
  const planned = async (date) => {
    const out = {};
    for (const [key, s] of Object.entries(libSlots)) {
      const post = await postFor(s.id, date);
      const item = post?.filePath ? await prisma.reelLibraryItem.findFirst({ where: { filePath: post.filePath } }) : null;
      out[key] = item ? item.title.replace(/^S\/|\.mp4$/g, "").replace(/^reel-0/, "s") : post?.status ?? null;
    }
    return out;
  };

  await check("the lead account is the one with the most normal slots, even with fewer slots in total", async () => {
    assert.equal(scheduler.leadAccount(Object.values(libSlots)), "main");
    assert.equal(scheduler.leadAccount([{ account: "b", trial: false }, { account: "a", trial: false }]), "a", "ties go by name");
  });

  await check("NEXUS chooses: 3 new series videos on the main account, reused the same day by the second (2 trial, 1 normal)", async () => {
    await scheduler.planDay(libWs, TODAY, EARLY);
    assert.deepEqual(await planned(TODAY), {
      main8: "Day 1", second10t: "Day 1", main1230: "Day 2", second15t: "Day 2", main1930: "Day 3", second21: "Day 3",
    });
    assert.equal((await postFor(libSlots.second10t.id)).trial, true);
    assert.equal((await postFor(libSlots.second21.id)).trial, false);
    assert.equal((await postFor(libSlots.main8.id)).caption, "Day 1 caption", "the library caption is used");
  });

  await check("next day continues the series; held episodes are passed over", async () => {
    await scheduler.planDay(libWs, TOMORROW, EARLY);
    assert.deepEqual(await planned(TOMORROW), {
      main8: "Day 4", second10t: "Day 4", main1230: "Day 6", second15t: "Day 6", main1930: "Day 7", second21: "Day 7",
    });
  });

  await check("holding a planned video takes it out on both accounts; releasing an episode fills the gap", async () => {
    await reelLibrary.setHold(libWs, items.d6, true);
    assert.equal((await postFor(libSlots.main1230.id, TOMORROW)).status, "NO_VIDEO");
    assert.equal((await postFor(libSlots.second15t.id, TOMORROW)).status, "NO_VIDEO");
    await reelLibrary.setHold(libWs, items.d5, false);
    await scheduler.planDay(libWs, TOMORROW, EARLY);
    const p = await planned(TOMORROW);
    assert.equal(p.main1230, "Day 5", "the released episode comes next");
    assert.equal(p.second15t, "Day 5");
  });

  await check("a library caption change reaches reels not approved yet", async () => {
    await reelLibrary.updateLibraryCaption(libWs, items.d1, "New caption\n#NEXUS30 #AI");
    assert.equal((await postFor(libSlots.main8.id)).caption, "New caption\n#NEXUS30 #AI");
  });

  await check("caption line: added above the closing hashtags, once", async () => {
    const line = "Try NEXUS free for 3 days: link in bio (nexusaios.space)";
    assert.equal(scheduler.withFooter("Hook.\n\nDay 1/30\n#NEXUS30 #AI", line), `Hook.\n\nDay 1/30\n\n${line}\n#NEXUS30 #AI`);
    assert.equal(scheduler.withFooter("Just text", line), `Just text\n\n${line}`);
    assert.equal(scheduler.withFooter("", line), line);
    assert.equal(scheduler.withFooter(`Text\n\n${line}`, line), `Text\n\n${line}`, "never added twice");
    assert.equal(scheduler.withFooter("Text", "  "), "Text", "an empty line adds nothing");
    assert.equal(scheduler.withFooter("#a #b", line), `#a #b\n\n${line}`);
  });

  await check("approving posts the caption with the workspace's caption line (default when not set)", async () => {
    await scheduler.approveDay(libWs, TODAY, libUser, EARLY);
    const p = await postFor(libSlots.main8.id);
    const action = await prisma.pendingAction.findUnique({ where: { id: p.pendingActionId } });
    assert.equal(scheduler.DEFAULT_CAPTION_FOOTER, "", "no promo line is added for other NEXUS users by default");
    assert.equal(JSON.parse(action.inputJson).caption, "New caption\n#NEXUS30 #AI");
    assert.equal(p.caption, JSON.parse(action.inputJson).caption, "the plan shows what will be posted");
  });

  await check("posting a library video keeps the file for the second account", async () => {
    await scheduler.publishDue(at("08:01"));
    assert.equal((await postFor(libSlots.main8.id)).status, "PUBLISHED");
    assert.equal(fs.existsSync(await lib(items.d1)), true, "library video was not moved");
    const views = await reelLibrary.listLibrary(libWs);
    const day1 = views.find((v) => v.id === items.d1);
    assert.deepEqual(day1.uses.map((u) => [u.account, u.time, u.trial, u.status]), [["main", "08:00", false, "PUBLISHED"], ["second", "10:00", true, "APPROVED"]]);
    assert.equal(views[0].title, "Day 1", "library lists the series in order");
  });

  await check("a video approved to post cannot be removed; an unused one can", async () => {
    await assert.rejects(reelLibrary.removeLibraryItem(libWs, items.d2), /approved to post/);
    const s4Path = await lib(items.s4);
    await reelLibrary.removeLibraryItem(libWs, items.s4);
    assert.equal(fs.existsSync(s4Path), false);
    assert.equal(await prisma.reelLibraryItem.count({ where: { id: items.s4 } }), 0);
    await assert.rejects(reelLibrary.setHold(`ws_other_${RUN}`, items.d1, true), /not in the library/);
  });

  await check("NEXUS asleep for more than 2 hours: the reel is missed, not posted late, and its episode comes back", async () => {
    const before = calls.length;
    await scheduler.publishDue(at("14:31"));
    assert.equal(calls.length, before, "nothing posted late");
    const p1230 = await postFor(libSlots.main1230.id);
    assert.equal(p1230.status, "MISSED");
    assert.equal((await prisma.pendingAction.findUnique({ where: { id: p1230.pendingActionId } })).status, "EXPIRED");
    assert.equal((await postFor(libSlots.second10t.id)).status, "MISSED");
    const later = scheduler.addDays(TODAY, 2);
    await scheduler.planDay(libWs, later, at("07:00", later));
    assert.equal((await planned(later)).main8, "Day 2", "the missed episode is posted next, keeping the order");
  });

  await check("automatic posting approves each reel an hour before its time, as the user who switched it on", async () => {
    await prisma.reelSettings.create({ data: { workspaceId: libWs, autoApprove: true, autoApproveBy: libUser, captionFooter: "Free trial: link in bio" } });
    const approved = await scheduler.autoApproveDue(at("07:30", TOMORROW));
    assert.equal(approved, 1, "only the 08:00 reel is within the hour");
    const p8 = await postFor(libSlots.main8.id, TOMORROW);
    assert.equal(p8.status, "APPROVED");
    const action = await prisma.pendingAction.findUnique({ where: { id: p8.pendingActionId } });
    assert.equal(action.decidedByUserId, libUser);
    assert.equal(JSON.parse(action.inputJson).caption, "Day 4 caption\n\nFree trial: link in bio");
    assert.equal((await postFor(libSlots.second10t.id, TOMORROW)).status, "PLANNED", "10:00 is still editable");
    await prisma.reelSettings.update({ where: { workspaceId: libWs }, data: { autoApprove: false } });
    assert.equal(await scheduler.autoApproveDue(at("09:30", TOMORROW)), 0, "switched off: nothing is approved");
  });


  // ---------------------------------------------------------------------------
  // Cloud posting (fake NEXUS cloud; nothing leaves this machine)
  // ---------------------------------------------------------------------------
  const cloudCalls = [];
  const cloudPosts = new Map();
  const cloudMedia = new Map();
  process.env.NEXUS_DEVICE_ID = "test-device-0123456789abcdef";
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  cloud.setCloudFetchForTests(async (url, init = {}) => {
    if (url.startsWith("https://fake-upload/")) {
      cloudCalls.push({ route: "PUT", url });
      return new Response("", { status: 200 });
    }
    const route = url.split("/api/cloud/")[1];
    const body = JSON.parse(init.body || "{}");
    cloudCalls.push({ route, body });
    if (route === "token") {
      if (body.remove) return reply({ ok: true });
      return reply({ ok: true, accounts: [{ id: "111111", username: "main" }, { id: "222222", username: "second" }] });
    }
    if (route === "upload-url") {
      if (cloudMedia.has(body.sha256)) return reply({ ok: true, path: cloudMedia.get(body.sha256), exists: true });
      const p = `dev/${cloudMedia.size + 1}.mp4`;
      cloudMedia.set(body.sha256, p);
      return reply({ ok: true, path: p, uploadUrl: `https://fake-upload/${p}` });
    }
    if (route === "posts") {
      for (const u of body.upsert || []) if (!cloudPosts.has(u.localId)) cloudPosts.set(u.localId, { ...u, status: "QUEUED" });
      for (const id of body.cancel || []) if (cloudPosts.has(id)) cloudPosts.get(id).status = "CANCELLED";
      return reply({
        ok: true,
        posts: [...cloudPosts.values()].map((p) => ({ localId: p.localId, status: p.status, permalink: p.permalink || null, error: p.error || null, publishedAt: p.publishedAt || null })),
      });
    }
    return reply({ ok: false, error: "unknown" }, 404);
  });

  await check("cloud posting needs the Meta business token and hands it over once", async () => {
    await assert.rejects(cloud.enableCloudPosting(libWs, libUser), /token the cloud can use/);
    await prisma.connectorConnection.updateMany({
      where: { workspaceId: libWs },
      data: { encryptedCredentialData: encryptSecret(JSON.stringify({ apiKey: "EAAtesttoken|111111|222222" })) },
    });
    const res = await cloud.enableCloudPosting(libWs, libUser);
    assert.deepEqual(res.accounts, ["main", "second"]);
    const tokenCall = cloudCalls.find((c) => c.route === "token");
    assert.equal(tokenCall.body.credential, "EAAtesttoken|111111|222222");
    assert.deepEqual(tokenCall.body.credentials, ["EAAtesttoken|111111|222222"], "every connected account token is handed over");
    assert.equal(tokenCall.body.deviceId, "test-device-0123456789abcdef");
    const s = await prisma.reelSettings.findUnique({ where: { workspaceId: libWs } });
    assert.equal(s.cloudPosting, true);
    assert.equal(s.autoApprove, true, "cloud posting approves automatically");
  });

  await check("with cloud posting, reels are approved up to 7 days ahead", async () => {
    assert.equal(cloud.CLOUD_HORIZON_DAYS, 7, "a week ahead, inside the cloud's 8-day limit");
    const planned = await prisma.scheduledPost.count({ where: { workspaceId: libWs, status: "PLANNED" } });
    const approved = await scheduler.autoApproveDue(at("07:00", TOMORROW));
    assert.equal(approved, planned, "every planned reel in the next 7 days, not just the next hour");
    assert.equal((await postFor(libSlots.second21.id, TOMORROW)).status, "APPROVED");
  });

  await check("sync hands approved reels to the cloud, uploading each video once", async () => {
    const toSend = await prisma.scheduledPost.findMany({
      where: { workspaceId: libWs, status: "APPROVED", runAt: { gt: at("07:00", TOMORROW) }, filePath: { not: null } },
    });
    const res = await cloud.syncToCloud(libWs, at("07:00", TOMORROW));
    assert.equal(res.handedOver, toSend.length);
    assert.deepEqual(res.problems, []);
    const puts = cloudCalls.filter((c) => c.route === "PUT").length;
    assert.equal(puts, new Set(toSend.map((p) => p.filePath)).size, "one upload per video although both accounts post it");
    assert.ok(puts < toSend.length);
    const sent = [...cloudPosts.values()];
    const trial = sent.find((p) => p.localId === libSlots.second10t && false) || sent.find((p) => p.account === "second" && p.trial);
    assert.ok(trial, "trial reels are sent as trials");
    const main8 = await postFor(libSlots.main8.id, TOMORROW);
    assert.ok(main8.cloudSyncedAt);
    assert.equal(cloudPosts.get(main8.id).caption, "Day 4 caption\n\nFree trial: link in bio", "the approved caption with its line");
    assert.equal(cloudPosts.get(main8.id).runAt, at("08:00", TOMORROW).toISOString());
  });

  await check("reels in the cloud are never posted by the PC", async () => {
    const before = calls.length;
    await scheduler.publishDue(at("08:05", TOMORROW));
    assert.equal(calls.length, before);
    assert.equal((await postFor(libSlots.main8.id, TOMORROW)).status, "APPROVED");
    await scheduler.publishDue(at("11:00", TOMORROW));
    assert.equal((await postFor(libSlots.main8.id, TOMORROW)).status, "APPROVED", "the cloud, not the PC, decides it was missed");
  });

  await check("what the cloud posted is copied back", async () => {
    const main8 = await postFor(libSlots.main8.id, TOMORROW);
    Object.assign(cloudPosts.get(main8.id), { status: "PUBLISHED", permalink: "https://instagram.com/reel/cloud1", publishedAt: at("08:00", TOMORROW).toISOString() });
    const second10 = await postFor(libSlots.second10t.id, TOMORROW);
    Object.assign(cloudPosts.get(second10.id), { status: "FAILED", error: "Instagram rejected the video." });
    await cloud.syncToCloud(libWs, at("12:00", TOMORROW));
    const p = await postFor(libSlots.main8.id, TOMORROW);
    assert.equal(p.status, "PUBLISHED");
    assert.equal(p.permalink, "https://instagram.com/reel/cloud1");
    assert.equal((await prisma.pendingAction.findUnique({ where: { id: p.pendingActionId } })).status, "EXECUTED");
    const f = await postFor(libSlots.second10t.id, TOMORROW);
    assert.equal(f.status, "FAILED");
    assert.equal(f.errorMessage, "Instagram rejected the video.");
  });

  await check("skipping a reel in the cloud cancels it there", async () => {
    const p = await postFor(libSlots.second21.id, TOMORROW);
    await scheduler.skipPost(libWs, p.id);
    await cloud.syncToCloud(libWs, at("12:01", TOMORROW));
    assert.equal(cloudPosts.get(p.id).status, "CANCELLED");
    assert.equal((await postFor(libSlots.second21.id, TOMORROW)).cloudSyncedAt, null);
  });

  await check("editing an approved reel's caption sends the new caption again", async () => {
    const p = await postFor(libSlots.main1930.id, TOMORROW);
    await scheduler.updatePlannedCaption(libWs, p.id, "Fresh words");
    const edited = await postFor(libSlots.main1930.id, TOMORROW);
    assert.equal(edited.cloudSyncedAt, null);
    assert.equal(edited.caption, "Fresh words\n\nFree trial: link in bio");
    const action = await prisma.pendingAction.findUnique({ where: { id: p.pendingActionId } });
    assert.equal(JSON.parse(action.inputJson).caption, "Fresh words\n\nFree trial: link in bio");
  });

  await check("a video over 50 MB stays with the PC and says why", async () => {
    const big = path.join(ROOT, "library", libWs, "big-video.mp4");
    fs.writeFileSync(big, "");
    fs.truncateSync(big, 51 * 1024 * 1024);
    const bigSlot = await libSlot("main", "23:00");
    const post = await prisma.scheduledPost.create({
      data: { workspaceId: libWs, slotId: bigSlot.id, account: "main", date: TOMORROW, time: "23:00", runAt: at("23:00", TOMORROW), filePath: big, status: "APPROVED" },
    });
    const res = await cloud.syncToCloud(libWs, at("12:02", TOMORROW));
    assert.equal(res.problems.length, 1);
    assert.match(res.problems[0], /Over 50 MB/);
    const after = await prisma.scheduledPost.findUnique({ where: { id: post.id } });
    assert.equal(after.cloudSyncedAt, null, "left for the PC to post");
    assert.match(after.errorMessage, /Not in the cloud: Over 50 MB/);
  });

  await check("switching cloud posting off deletes the token there and the PC posts again", async () => {
    await cloud.disableCloudPosting(libWs);
    assert.equal(cloudCalls.at(-1).route, "token");
    assert.equal(cloudCalls.at(-1).body.remove, true);
    assert.equal((await prisma.reelSettings.findUnique({ where: { workspaceId: libWs } })).cloudPosting, false);
    assert.equal(await prisma.scheduledPost.count({ where: { workspaceId: libWs, status: "APPROVED", cloudSyncedAt: { not: null } } }), 0);
    cloud.setCloudFetchForTests(null);
  });

  await prisma.scheduledPost.deleteMany({ where: { workspaceId: libWs } });
  await prisma.postingSlot.deleteMany({ where: { workspaceId: libWs } });
  await prisma.reelLibraryItem.deleteMany({ where: { workspaceId: libWs } });
  await prisma.reelSettings.deleteMany({ where: { workspaceId: libWs } });
  await prisma.cloudMedia.deleteMany({});
} finally {
  if (realInstagram) connectorRegistry.register(realInstagram);
  await prisma.scheduledPost.deleteMany({ where: { workspaceId: { in: [workspaceId, `ws_lib_${RUN}`] } } });
  await prisma.postingSlot.deleteMany({ where: { workspaceId: { in: [workspaceId, `ws_lib_${RUN}`] } } });
  await prisma.reelLibraryItem.deleteMany({ where: { workspaceId: `ws_lib_${RUN}` } });
  await prisma.reelSettings.deleteMany({ where: { workspaceId: { in: [workspaceId, `ws_lib_${RUN}`] } } });
  await prisma.pendingAction.deleteMany({ where: { workspaceId: { in: [workspaceId, `ws_lib_${RUN}`] } } });
  await prisma.toolExecution.deleteMany({ where: { workspaceId: { in: [workspaceId, `ws_lib_${RUN}`] } } });
  await prisma.connectorConnection.deleteMany({ where: { workspaceId: { in: [workspaceId, `ws_lib_${RUN}`] } } });
  await prisma.workspace.deleteMany({ where: { id: { in: [workspaceId, `ws_lib_${RUN}`] } } });
  await prisma.user.deleteMany({ where: { id: `usr_lib_${RUN}` } });
  await prisma.user.deleteMany({ where: { id: userId } });
  mock.timers.reset();
  await prisma.$disconnect();
  fs.rmSync(ROOT, { recursive: true, force: true });
}

console.log(`\n${passed} checks passed`);
