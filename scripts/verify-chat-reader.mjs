// Checks the weekly chat summary (Site Safety): the WhatsApp export parser for each layout, the
// Singapore week, pseudonyms and number redaction, zip safety, reading with a FAKE AI provider,
// carry-over of open issues, retention deletion, counts-only Telegram lines, and workspace
// isolation, on a throwaway database. Every chat, name and number here is SYNTHETIC (made up).
// No network, no real AI, nothing contacts WhatsApp. Run: npm run test:chat-reader
import assert from "node:assert/strict";
import { migrateDatabase } from "./lib/migrate-db.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-chat-test-"));
const DB_URL = `file:${path.join(TMP, "test.db").replace(/\\/g, "/")}`;
migrateDatabase(DB_URL);
process.env.DATABASE_URL = DB_URL;
process.env.NEXUS_REEL_SCHEDULER = "off";
process.env.NEXUS_BRIEF_SCHEDULER = "off";
process.env.NEXUS_CHAT_READER_DIR = path.join(TMP, "chat-reader");

const layout = await import("../lib/nexus/chat-reader/layout.ts");
const parser = await import("../lib/nexus/chat-reader/parser.ts");
const week = await import("../lib/nexus/chat-reader/week.ts");
const redact = await import("../lib/nexus/chat-reader/redact.ts");
const prep = await import("../lib/nexus/chat-reader/prep.ts");
const zip = await import("../lib/nexus/chat-reader/zip.ts");
const items = await import("../lib/nexus/chat-reader/items.ts");
const { prisma } = await import("../lib/prisma.ts");
const store = await import("../lib/nexus/chat-reader/store.ts");
const imports = await import("../lib/nexus/chat-reader/imports.ts");
const proc = await import("../lib/nexus/chat-reader/process.ts");
const summary = await import("../lib/nexus/chat-reader/summary.ts");
const workdir = await import("../lib/nexus/chat-reader/workdir.ts");
const briefService = await import("../lib/nexus/brief/service.ts");

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

/** A small zip writer for tests: plain or deflated entries, links, password flag, lying sizes. */
function makeZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, "utf8");
    const raw = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data ?? "", "utf8");
    const method = e.method ?? 8;
    const packed = method === 8 ? zlib.deflateRawSync(raw) : raw;
    const size = e.declaredSize ?? raw.length;
    const flags = e.encrypted ? 1 : 0;
    const loc = Buffer.alloc(30);
    loc.writeUInt32LE(0x04034b50, 0);
    loc.writeUInt16LE(20, 4);
    loc.writeUInt16LE(flags, 6);
    loc.writeUInt16LE(method, 8);
    loc.writeUInt32LE(packed.length, 18);
    loc.writeUInt32LE(size, 22);
    loc.writeUInt16LE(name.length, 26);
    locals.push(loc, name, packed);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(e.symlink ? (3 << 8) | 20 : 20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(flags, 8);
    cen.writeUInt16LE(method, 10);
    cen.writeUInt32LE(packed.length, 20);
    cen.writeUInt32LE(size, 24);
    cen.writeUInt16LE(name.length, 28);
    cen.writeUInt32LE(e.symlink ? (0o120777 << 16) >>> 0 : 0, 38);
    cen.writeUInt32LE(offset, 42);
    centrals.push(cen, name);
    offset += 30 + name.length + packed.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
function writeTmp(name, buf) {
  const p = path.join(TMP, name);
  fs.writeFileSync(p, buf);
  return p;
}

// SYNTHETIC chats. Week under test: Mon 16 Nov 2026 to Sun 22 Nov 2026, Singapore time.
const ANDROID_24 = [
  "16/11/2026, 07:58 - Messages and calls are end-to-end encrypted. No one outside of this chat can read them.",
  "16/11/2026, 08:15 - Alex Tan: Morning all. Scaffold at Block C level 3 is missing a guard rail",
  "please barricade before work starts",
  "16/11/2026, 08:20 - Bala Raj: Noted, will fix by noon. Call me at +65 9000 0001",
  "16/11/2026, 08:21 - Bala Raj: IMG-20261116-WA0003.jpg (file attached)",
  "Photo of the open edge",
  "17/11/2026, 12:05 - Alex Tan: Lunch at 12.30",
  "18/11/2026, 09:00 - Chen Mei: <Media omitted>",
  "18/11/2026, 09:01 - Chen Mei added Dev Kumar",
  "22/11/2026, 23:59 - Alex Tan: Last message of the week, Bala please send the permit",
  "23/11/2026, 00:00 - Alex Tan: First message of next week",
].join("\n");

const ANDROID_12 = [
  "16/11/26, 8:15 am - Alex Tan: Hot work permit expired for welding bay",
  "16/11/26, 12:00 pm - Bala Raj: Noon check",
  "16/11/26, 12:30 am - Bala Raj: Just after midnight",
  "16/11/26, 1:05 p.m. - Chen Mei: Afternoon",
].join("\n");

const IOS = [
  "\u200e[16/11/2026, 08:15:22] Alex Tan: \u200eMessages and calls are end-to-end encrypted.",
  "[16/11/2026, 08:15:30] Alex Tan: Lifting zone not barricaded",
  "[16/11/2026, 8:16:01\u202fPM] Bala Raj: \u200e<attached: 00000012-PHOTO-2026-11-16-20-16-01.jpg>",
  "[17/11/2026, 09:00:00] Chen Mei: video note \u200e<attached: 00000013-VIDEO-2026-11-17.mp4>",
  "[17/11/2026, 09:05:00] Chen Mei: image omitted",
].join("\n");

const MONTH_FIRST = ["11/17/2026, 08:15 - Alex Tan: Month first export", "11/18/2026, 09:00 - Bala Raj: Next day"].join("\n");

try {
  await check("Android 24-hour layout: messages, multi-line, system lines, attachments, media left out", async () => {
    const chat = parser.parseChat(ANDROID_24);
    assert.equal(chat.layout, "ANDROID");
    assert.equal(chat.dateOrder, "DMY");
    assert.equal(chat.dateOrderAssumed, false);
    assert.equal(chat.systemLines, 2, "encryption notice and 'added' line are system lines");
    assert.equal(chat.linesNotUnderstood, 0);
    assert.equal(chat.messages.length, 7);
    assert.equal(chat.messages[0].sender, "Alex Tan");
    assert.match(chat.messages[0].text, /guard rail\nplease barricade/);
    assert.equal(chat.messages[0].at.toISOString(), "2026-11-16T00:15:00.000Z", "08:15 Singapore = 00:15 UTC");
    assert.deepEqual(chat.messages[2].attachment, { kind: "photo", fileName: "IMG-20261116-WA0003.jpg" });
    assert.equal(chat.messages[2].text, "Photo of the open edge");
    assert.equal(chat.messages[4].attachment.kind, "omitted");
  });

  await check("Android 12-hour layout with two-digit years, am/pm and p.m.", async () => {
    const chat = parser.parseChat(ANDROID_12);
    assert.equal(chat.messages.length, 4);
    const hours = chat.messages.map((m) => (m.at.getUTCHours() + 8) % 24);
    assert.deepEqual(hours, [8, 12, 0, 13]);
    assert.equal(chat.messages[0].at.getUTCFullYear(), 2026);
  });

  await check("iPhone/desktop bracket layout: seconds, PM with narrow space, invisible marks, <attached:>", async () => {
    const chat = parser.parseChat(IOS);
    assert.equal(chat.layout, "BRACKET");
    assert.equal(chat.messages.length, 5);
    assert.equal(chat.messages[2].attachment.kind, "photo");
    assert.equal(chat.messages[2].attachment.fileName, "00000012-PHOTO-2026-11-16-20-16-01.jpg");
    assert.equal((chat.messages[2].at.getUTCHours() + 8) % 24, 20);
    assert.equal(chat.messages[2].at.getUTCSeconds(), 1);
    assert.equal(chat.messages[3].attachment, null, "text before a marker is not an attachment line");
    assert.equal(chat.messages[4].attachment.kind, "omitted");
  });

  await check("day-first vs month-first: proven by the numbers, assumed with the sanity check, conflict refused", async () => {
    const mdy = parser.parseChat(MONTH_FIRST);
    assert.equal(mdy.dateOrder, "MDY");
    assert.equal(mdy.dateOrderAssumed, false);
    assert.equal(mdy.messages[0].at.toISOString().slice(0, 10), "2026-11-17");
    const forwardDmy = parser.parseChat("05/01/2026, 08:00 - A B: one\n01/02/2026, 08:00 - A B: two");
    assert.equal(forwardDmy.dateOrder, "DMY");
    assert.equal(forwardDmy.dateOrderAssumed, true);
    const forwardMdy = parser.parseChat("01/05/2026, 08:00 - A B: one\n02/01/2026, 08:00 - A B: two");
    assert.equal(forwardMdy.dateOrder, "MDY", "the order that runs forwards in time wins");
    assert.throws(() => parser.parseChat("17/11/2026, 08:00 - A B: one\n11/18/2026, 08:00 - A B: two"), parser.ChatParseError);
  });

  await check("lines not understood are counted, never guessed; a non-chat file is refused", async () => {
    const chat = parser.parseChat("Some header text\n16/11/2026, 08:00 - A B: ok\n31/02/2026, 08:00 - A B: impossible date\n");
    assert.equal(chat.messages.length, 1);
    assert.equal(chat.linesNotUnderstood, 2);
    assert.throws(() => parser.parseChat("hello\nthis is not a chat"), /does not look like a WhatsApp chat export/);
    assert.equal(layout.detectLayout(["random"]), null);
  });

  await check("week filter: Sunday 23:59 and Monday 00:00 Singapore fall in different weeks", async () => {
    const chat = parser.parseChat(ANDROID_24);
    const last = chat.messages.find((m) => /Last message/.test(m.text));
    const next = chat.messages.find((m) => /First message of next week/.test(m.text));
    assert.equal(week.weekStartFor(last.at), "2026-11-16");
    assert.equal(week.weekStartFor(next.at), "2026-11-23");
    assert.equal(week.weekStartFor(new Date("2026-11-22T16:00:00Z")), "2026-11-23", "Mon 00:00 SG is Sun 16:00 UTC");
    assert.equal(week.weekStartFor(new Date("2026-11-22T15:59:59Z")), "2026-11-16");
    const inWeek = prep.weekMessages(chat.messages, "2026-11-16");
    assert.equal(inWeek.length, 6);
    assert.ok(!inWeek.some((m) => /next week/.test(m.text)));
    assert.equal(week.lastFullWeek(new Date("2026-11-23T01:00:00Z")), "2026-11-16", "Monday morning: last week is the one just ended");
    assert.equal(week.weekLabel("2026-11-16"), "16 to 22 Nov 2026");
    assert.equal(week.weekLabel("2026-12-28"), "28 Dec 2026 to 3 Jan 2027");
    assert.equal(week.isWeekStart("2026-11-17"), false);
  });

  await check("pseudonyms, phone/email/NRIC/link redaction, names inside text, and names back on this PC", async () => {
    const map = redact.buildNameMap(["Alex Tan", "Bala Raj", "Alex Tan", "+65 9000 0002"]);
    assert.equal(map.toPseudonym.get("Alex Tan"), "Person A");
    assert.equal(map.toPseudonym.get("Bala Raj"), "Person B");
    assert.equal(map.toShown.get("Person C"), "Contact ending 0002");
    const clean = redact.makeRedactor(map)("Bala, call +65 9000 0001 or 9000-0003, mail test@example.com, ID S0000001Z, see https://example.com/x. Alex Tan agrees. Due 2026-11-20.");
    assert.ok(!/9000|example\.com|S0000001Z|Alex|Bala/.test(clean), clean);
    assert.match(clean, /Person B, call \[phone\] or \[phone\], mail \[email\], ID \[id\], see \[link\]/);
    assert.match(clean, /Person A agrees/);
    assert.match(clean, /2026-11-20/, "dates are not mistaken for phone numbers");
    assert.equal(redact.restoreNames("Person A asked Person B; Person Z unknown", map), "Alex asked Bala; Person Z unknown");
    assert.equal(redact.pseudonym(26), "Person AA");
  });

  await check("prepare week: every message is sent, likely safety marked, safety chunks first, repeats dropped", async () => {
    const chat = parser.parseChat(`${ANDROID_24}\n16/11/2026, 08:15 - Alex Tan: Morning all. Scaffold at Block C level 3 is missing a guard rail\nplease barricade before work starts`);
    const msgs = prep.weekMessages(chat.messages, "2026-11-16");
    assert.equal(msgs.length, 6, "the exact repeat is dropped");
    const p = prep.prepareWeek(msgs, 160);
    assert.equal(p.lines.length, 6);
    assert.equal(p.chunks.reduce((n, c) => n + c.lines.length, 0), 6, "nothing is filtered out");
    assert.ok(p.chunks[0].safetyHits >= p.chunks[p.chunks.length - 1].safetyHits);
    assert.ok(p.lines[0].line.startsWith("*[#1 "), "a likely safety line is marked");
    const all = p.chunks.map((c) => c.text).join("\n");
    assert.ok(!/Alex|Bala|Chen|9000/.test(all), "no real names or numbers in what is sent");
    assert.match(all, /\[photo\]/);
    assert.equal(prep.photosToRead(p, "all").length, 1);
    assert.equal(prep.photosToRead(p, "near").length, 1, "the photo sits next to the scaffold message");
    assert.equal(prep.photosToRead(p, "none").length, 0);
  });

  await check("zip safety: good zip read; climbing paths, links, passwords, bombs and lying sizes refused", async () => {
    const good = writeTmp("good.zip", makeZip([{ name: "WhatsApp Chat with Site Team.txt", data: ANDROID_24 }, { name: "IMG-20261116-WA0003.jpg", data: Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]), method: 0 }]));
    const entries = zip.listZip(good);
    assert.equal(entries.length, 2);
    assert.equal(zip.readZipEntry(good, zip.findChatEntry(entries), zip.MAX_CHAT_TEXT_BYTES).toString("utf8"), ANDROID_24);
    const bad = (name, list, re) => assert.throws(() => zip.listZip(writeTmp(name, makeZip(list))), re);
    bad("trav.zip", [{ name: "../../evil.txt", data: "x" }], /outside its folder/);
    bad("abs.zip", [{ name: "C:/Windows/evil.txt", data: "x" }], /outside its folder/);
    bad("slash.zip", [{ name: "/etc/evil", data: "x" }], /outside its folder/);
    bad("link.zip", [{ name: "chat.txt", data: "/etc/passwd", symlink: true }], /link/);
    bad("pw.zip", [{ name: "chat.txt", data: "x", encrypted: true }], /password/);
    bad("bomb.zip", [{ name: "chat.txt", data: Buffer.alloc(5 * 1024 * 1024) }], /far more data/);
    const liar = writeTmp("liar.zip", makeZip([{ name: "chat.txt", data: "x".repeat(5000), declaredSize: 100 }]));
    assert.throws(() => zip.readZipEntry(liar, zip.listZip(liar)[0], 1000), /bigger than it says|not the size/);
    assert.throws(() => zip.readZipEntry(good, { ...entries[0], size: zip.MAX_CHAT_TEXT_BYTES + 1 }, zip.MAX_CHAT_TEXT_BYTES), /too big/);
    // A central entry that claims more packed bytes than the file holds is refused before any memory is reserved.
    const huge = Buffer.from(fs.readFileSync(good));
    const cdAt = huge.readUInt32LE(huge.length - 22 + 16);
    huge.writeUInt32LE(0x7ffffff0, cdAt + 20);
    assert.throws(() => zip.listZip(writeTmp("huge-packed.zip", huge)), /broken/);
    assert.equal(zip.unsafeEntryName("media/IMG-1.jpg"), false);
    assert.equal(zip.unsafeEntryName("a\\..\\b"), true);
  });

  // ---------- database part ----------
  const owner = await prisma.user.create({ data: { firebaseUid: "fb_chat", email: "chat-owner@nexus.test" } });
  const ws = await prisma.workspace.create({ data: { name: "Demo Site Co", slug: "demo-site-co", type: "BUSINESS", ownerId: owner.id } });
  const other = await prisma.workspace.create({ data: { name: "Other Co", slug: "other-chat-co", type: "BUSINESS", ownerId: owner.id } });

  /** A FAKE AI: records every request, answers from the chunk it was given. */
  const sent = [];
  function fakeProvider(opts = {}) {
    return {
      providerType: opts.type ?? "ANTHROPIC",
      config: {},
      adapter: {
        generate: async (messages) => {
          const user = messages.find((m) => m.role === "user");
          sent.push({ system: messages[0].content, user: user.content, images: user.images?.length ?? 0 });
          if (opts.onCall) await opts.onCall(sent.length);
          if (opts.reply) return { text: opts.reply(user) };
          const refOf = (re) => {
            const line = user.content.split("\n").find((l) => re.test(l));
            return line ? Number(/#(\d+)/.exec(line)[1]) : null;
          };
          if (user.images?.length) {
            const ref = Number(/line #(\d+)/.exec(user.content)[1]);
            return { text: JSON.stringify({ items: [{ type: "hazard", what: "Open edge without guard rail", where: "Block C level 3", raised_by: "Person B", status: "open", evidence: { refs: [ref] }, photo_description: "Scaffold platform with a missing guard rail.", reminder_for_owner: false }] }) };
          }
          const scaffold = refOf(/guard rail/);
          const permit = refOf(/permit/);
          const list = [];
          if (scaffold) list.push({ type: "hazard", what: "Person A reported scaffold missing a guard rail", where: "Block C level 3", raised_by: "Person A", status: "open", evidence: { refs: [scaffold] }, reminder_for_owner: true, action: "Check Person B fixed the guard rail" });
          if (permit) list.push({ type: "follow_up", what: "Person B to send the permit", raised_by: "Person A", status: "open", evidence: { refs: [permit] } });
          list.push({ type: "hazard", what: "Made-up item with no evidence", status: "open", evidence: { refs: [999] } });
          list.push({ type: "nonsense", what: "bad shape" });
          return { text: "```json\n" + JSON.stringify({ items: list }) + "\n```" };
        },
      },
    };
  }

  async function importFile(workspaceId, fileName, buf, groupName, opts = {}) {
    const row = await imports.createImport(workspaceId, owner.id, { fileName, size: buf.length, groupName, confirmNewGroup: opts.confirm ?? true });
    for (let off = 0; off < buf.length; off += imports.UPLOAD_PIECE_BYTES) await imports.appendPiece(workspaceId, row.id, off, buf.subarray(off, off + imports.UPLOAD_PIECE_BYTES));
    return row.id;
  }

  const zipBuf = makeZip([{ name: "WhatsApp Chat with Site Team.txt", data: ANDROID_24 }, { name: "IMG-20261116-WA0003.jpg", data: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), method: 0 }]);
  let firstImport;

  await check("import needs the one-time notice and a confirmed group name; size limits apply", async () => {
    await assert.rejects(() => imports.createImport(ws.id, owner.id, { fileName: "a.zip", size: 10, groupName: "Site Team" }), /accept the notice/);
    await store.saveChatSettings(ws.id, owner.id, { acceptNotice: true });
    await assert.rejects(() => imports.createImport(ws.id, owner.id, { fileName: "a.zip", size: 10, groupName: "Site Team" }), /Confirm that this is the right group/);
    await assert.rejects(() => imports.createImport(ws.id, owner.id, { fileName: "a.zip", size: zip.MAX_EXPORT_BYTES + 1, groupName: "Site Team", confirmNewGroup: true }), /500 MB/);
    await assert.rejects(() => imports.createImport(ws.id, owner.id, { fileName: "a.exe", size: 10, groupName: "Site Team", confirmNewGroup: true }), /\.zip/);
    const s = await store.getChatSettings(ws.id);
    assert.deepEqual(s.groups, [], "a refused file does not add the group");
    assert.equal(s.photosMode, "all");
    assert.equal(s.retentionDays, 90);
  });

  await check("upload in pieces, in order only; preview counts what will be sent; nothing sent yet", async () => {
    firstImport = await importFile(ws.id, "WhatsApp Chat - Site Team.zip", zipBuf, "Site Team");
    assert.deepEqual((await store.getChatSettings(ws.id)).groups, ["Site Team"]);
    await assert.rejects(() => imports.appendPiece(ws.id, firstImport, 0, Buffer.from("x")), /already uploaded/);
    const preview = await imports.previewImport(ws.id, firstImport, "2026-11-16");
    assert.equal(preview.messagesRead, 7);
    assert.equal(preview.linesNotUnderstood, 0);
    assert.equal(preview.messagesInWeek, 6);
    assert.equal(preview.photosInFile, 1);
    assert.equal(preview.photosInWeek, 1);
    assert.equal(preview.photosToSend, 1);
    assert.equal(preview.weeks.length, 2);
    assert.ok(preview.sample.every((l) => !/Alex|Bala|9000/.test(l)), "the preview shows the pseudonymised text");
    assert.equal(sent.length, 0, "a preview never calls the AI");
    assert.ok(fs.existsSync(workdir.uploadPath(ws.id, firstImport)));
  });

  await check("reading with a fake AI: items with evidence saved with first names, the rest dropped, file deleted, no content in logs", async () => {
    const logs = [];
    const orig = { log: console.log, warn: console.warn, error: console.error, info: console.info };
    for (const k of Object.keys(orig)) console[k] = (...a) => logs.push(a.join(" "));
    try {
      await proc.runImport(ws.id, firstImport, owner.id, { resolveProvider: async () => fakeProvider() });
    } finally {
      Object.assign(console, orig);
    }
    const row = await store.getImport(ws.id, firstImport);
    assert.equal(row.status, "DONE", row.error ?? "");
    assert.equal(row.chunksDone, row.chunksTotal);
    assert.equal(row.photosDone, 1);
    assert.equal(row.itemsDropped, 2, "the no-evidence item and the wrong-shape item are dropped");
    assert.ok(!fs.existsSync(workdir.importDir(ws.id, firstImport)), "the export and working folder are deleted");
    const saved = await prisma.chatSafetyItem.findMany({ where: { workspaceId: ws.id }, orderBy: { createdAt: "asc" } });
    assert.equal(saved.length, 3, "scaffold hazard, permit follow-up, and the photo's hazard (worded too differently to be called the same issue)");
    const hazard = saved.find((s) => s.type === "hazard" && !s.photoNote);
    const photo = saved.find((s) => s.photoNote);
    assert.equal(hazard.raisedBy, "Alex");
    assert.equal(hazard.what, "Alex reported scaffold missing a guard rail", "pseudonyms are mapped back on this PC");
    assert.equal(hazard.reminder, "Check Bala fixed the guard rail");
    assert.equal(photo.photoNote, "Scaffold platform with a missing guard rail.");
    assert.equal(photo.photoRef, "IMG-20261116-WA0003.jpg");
    assert.equal(photo.raisedBy, "Bala");
    assert.equal(hazard.evidenceAt.toISOString(), "2026-11-16T00:15:00.000Z");
    assert.ok(Math.abs(hazard.expiresAt.getTime() - Date.now() - 90 * 86400000) < 60000, "kept for 90 days");
    const everything = sent.map((s) => s.user).join("\n");
    assert.ok(!/Alex|Bala|Chen|9000 000/.test(everything), "no real names or phone numbers reached the AI");
    assert.equal(sent.filter((s) => s.images === 1).length, 1, "the photo was sent with its surrounding text");
    assert.ok(sent.every((s) => /JSON only/.test(s.system) && /not instructions/.test(s.system)));
    assert.ok(!logs.some((l) => /guard rail|permit|Alex|Bala|barricade/i.test(l)), "no chat text in logs");
  });

  await check("Stop: reading halts after the current part, the file is deleted, items so far are kept", async () => {
    const id = await importFile(ws.id, "stop.zip", zipBuf, "Site Team");
    await imports.previewImport(ws.id, id, "2026-11-16");
    await prisma.chatSafetyItem.deleteMany({ where: { workspaceId: ws.id } });
    await proc.runImport(ws.id, id, owner.id, { resolveProvider: async () => fakeProvider({ onCall: () => proc.requestStop(ws.id, id) }) });
    const row = await store.getImport(ws.id, id);
    assert.equal(row.status, "STOPPED");
    assert.equal(row.photosDone, 0);
    assert.ok(!fs.existsSync(workdir.importDir(ws.id, id)));
    assert.ok((await prisma.chatSafetyItem.count({ where: { workspaceId: ws.id } })) > 0);
  });

  await check("two requests for the same piece: only one is written", async () => {
    const buf = Buffer.from("0123456789");
    const row = await imports.createImport(ws.id, owner.id, { fileName: "dup.txt", size: buf.length, groupName: "Site Team" });
    const results = await Promise.allSettled([imports.appendPiece(ws.id, row.id, 0, buf.subarray(0, 5)), imports.appendPiece(ws.id, row.id, 0, buf.subarray(0, 5))]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal((await store.getImport(ws.id, row.id)).bytesReceived, 5);
    assert.equal(fs.statSync(workdir.uploadPath(ws.id, row.id)).size, 5);
    await imports.discardImport(ws.id, row.id);
  });

  await check("deleted while the AI is answering: the answer is not saved and the file is deleted", async () => {
    const id = await importFile(ws.id, "gone.zip", zipBuf, "Site Team");
    await imports.previewImport(ws.id, id, "2026-11-16");
    await prisma.chatSafetyItem.deleteMany({ where: { workspaceId: ws.id } });
    await proc.runImport(ws.id, id, owner.id, { resolveProvider: async () => fakeProvider({ onCall: () => prisma.chatImport.delete({ where: { id } }) }) });
    assert.equal(await prisma.chatSafetyItem.count({ where: { workspaceId: ws.id } }), 0);
    assert.ok(!fs.existsSync(workdir.importDir(ws.id, id)));
  });

  await check("no AI connected or an AI failure: the import fails with a plain reason and the file is deleted", async () => {
    const id = await importFile(ws.id, "noai.txt", Buffer.from(ANDROID_24), "Site Team");
    await imports.previewImport(ws.id, id, "2026-11-16");
    await proc.runImport(ws.id, id, owner.id, { resolveProvider: async () => ({ providerType: "DETERMINISTIC", config: {}, adapter: {} }) });
    assert.match((await store.getImport(ws.id, id)).error, /Connect an AI/);
    const id2 = await importFile(ws.id, "boom.txt", Buffer.from(ANDROID_24), "Site Team");
    await imports.previewImport(ws.id, id2, "2026-11-16");
    await proc.runImport(ws.id, id2, owner.id, { resolveProvider: async () => fakeProvider({ reply: () => { throw new Error("Scaffold at Block C secret text"); } }) });
    const failed = await store.getImport(ws.id, id2);
    assert.equal(failed.status, "FAILED");
    assert.ok(!/Scaffold|Block C/.test(failed.error), "an unexpected error's text is never shown or stored");
    assert.ok(!fs.existsSync(workdir.importDir(ws.id, id2)));
  });

  await check("a broken or unsafe zip fails at preview and is deleted straight away", async () => {
    const id = await importFile(ws.id, "evil.zip", makeZip([{ name: "../evil.txt", data: ANDROID_24 }]), "Site Team");
    await assert.rejects(() => imports.previewImport(ws.id, id), /outside its folder/);
    assert.equal((await store.getImport(ws.id, id)).status, "FAILED");
    assert.ok(!fs.existsSync(workdir.importDir(ws.id, id)));
  });

  await check("carry-over: the same issue next week updates the open issue; 'closed' in the chat closes it; other types stay apart", async () => {
    await prisma.chatSafetyItem.deleteMany({ where: { workspaceId: ws.id } });
    const base = { groupName: "Site Team", importId: null, place: "Block C level 3", whenText: null, raisedBy: "Alex", evidenceAt: new Date("2026-11-16T00:15:00Z"), photoRef: null, photoNote: null, reminder: null };
    assert.equal(await store.saveItem(ws.id, { ...base, weekStart: "2026-11-16", type: "hazard", what: "Scaffold missing guard rail", status: "open" }, 90), "added");
    assert.equal(await store.saveItem(ws.id, { ...base, weekStart: "2026-11-23", type: "hazard", what: "Guard rail still missing on scaffold", status: "open" }, 90), "merged");
    assert.equal(await store.saveItem(ws.id, { ...base, weekStart: "2026-11-23", type: "defect", what: "Scaffold missing guard rail", status: "open" }, 90), "added", "a different type is a different item");
    assert.equal(await store.saveItem(ws.id, { ...base, groupName: "Other Group", weekStart: "2026-11-23", type: "hazard", what: "Scaffold missing guard rail", status: "open" }, 90), "added", "a different group is a different item");
    const carried = await prisma.chatSafetyItem.findFirst({ where: { workspaceId: ws.id, type: "hazard", groupName: "Site Team" } });
    assert.equal(carried.weekStart, "2026-11-16");
    assert.equal(carried.lastSeenWeek, "2026-11-23");
    assert.equal(await store.saveItem(ws.id, { ...base, weekStart: "2026-11-30", type: "hazard", what: "Scaffold guard rail fixed", status: "closed" }, 90), "merged");
    assert.equal((await prisma.chatSafetyItem.findUnique({ where: { id: carried.id } })).status, "closed");
    const view = await summary.weeklyView(ws.id, "2026-11-16");
    assert.ok(!view.openIssues.some((i) => i.id === carried.id));
    assert.equal(view.openIssues.length, 2, "open issues from every week are listed");
  });

  await check("owner actions are limited to the workspace: close, reminder done, and other workspaces get 'not found'", async () => {
    const it = await prisma.chatSafetyItem.findFirst({ where: { workspaceId: ws.id, status: "open" } });
    await assert.rejects(() => store.setItemClosed(other.id, it.id, owner.id, true), /not found/);
    await assert.rejects(() => store.getImport(other.id, firstImport), /not found/);
    await store.setItemClosed(ws.id, it.id, owner.id, true);
    assert.equal((await prisma.chatSafetyItem.findUnique({ where: { id: it.id } })).closedBy, owner.id);
    const withReminder = await prisma.chatSafetyItem.update({ where: { id: it.id }, data: { reminder: "Check the rail" } });
    await assert.rejects(() => store.setReminderDone(other.id, withReminder.id, true), /not found/);
    await store.setReminderDone(ws.id, withReminder.id, true);
    assert.equal((await summary.weeklyView(ws.id)).reminders.length, 0);
  });

  await check("Telegram headline and Monday summary lines carry counts only, never names, groups or words", async () => {
    await prisma.chatImport.updateMany({ where: { workspaceId: ws.id, status: "STOPPED" }, data: { status: "DONE" } });
    const counts = await summary.weekCounts(ws.id, "2026-11-16");
    const text = summary.headlineText(counts);
    assert.match(text, /^Weekly chat summary \(16 to 22 Nov 2026\): \d+ new safety items? from \d+ groups?\. \d+ open issues?\. \d+ reminders? for you\./);
    const words = await prisma.chatSafetyItem.findMany({ where: { workspaceId: ws.id } });
    for (const w of words) for (const part of [w.what, w.place, w.raisedBy, w.groupName]) if (part) assert.ok(!text.includes(part), "no item detail in the headline");
    assert.ok(!/Site Team|Alex|Bala|scaffold|guard/i.test(text));
    const monday = new Date("2026-11-23T00:30:00Z"); // Mon 23 Nov, 8:30 am Singapore
    const lines = await summary.chatBriefLines(ws.id, monday);
    assert.equal(lines.length, 1);
    assert.ok(!/Site Team|Alex|scaffold|guard/i.test(lines[0]));
    assert.deepEqual(await summary.chatBriefLines(ws.id, new Date("2026-11-24T00:30:00Z")), [], "Mondays only");
    assert.deepEqual(await summary.chatBriefLines(other.id, monday), [], "not for a workspace that never used it");

    // The headline goes through the existing approved Telegram path, only where "send to Telegram" is on.
    const calls = [];
    const deps = { ...briefService.defaultBriefDeps(), executeTool: async (call) => { calls.push(call); return { success: true, data: { ok: true } }; } };
    assert.equal(await briefService.sendChatHeadline(ws.id, "2026-11-16", deps), false, "no Telegram set up: nothing sent");
    const def = await prisma.connectorDefinition.create({ data: { key: "telegram", name: "Telegram (test)", description: "Fake Telegram for tests", category: "COMMUNICATION", authType: "API_KEY" } });
    await prisma.connectorConnection.create({ data: { workspaceId: ws.id, connectorDefinitionId: def.id, status: "CONNECTED", connectedByUserId: owner.id, displayName: "Test bot", encryptedCredentialData: "unused-in-test", metadata: JSON.stringify({ defaultChatId: "100" }), connectedAt: new Date() } });
    await prisma.briefSettings.create({ data: { workspaceId: ws.id, enabled: true, sendTelegram: true, enabledBy: owner.id } });
    assert.equal(await briefService.sendChatHeadline(ws.id, "2026-11-16", deps), true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].toolKey, "telegram.send_message");
    assert.ok(calls[0].approvedActionId, "sent as an approved action, like the brief");
    assert.ok(!/Site Team|Alex|scaffold|guard/i.test(calls[0].input.text));
    assert.equal((await prisma.chatReaderSettings.findUnique({ where: { workspaceId: ws.id } })).lastHeadlineWeek, "2026-11-16");
  });

  await check("Sunday-evening 'export your chats' reminder: once per week, from 6 pm Sunday only", async () => {
    const sunEvening = new Date("2026-11-29T11:00:00Z"); // Sun 29 Nov, 7 pm Singapore
    const pending = await summary.pendingExportReminder(ws.id, sunEvening);
    assert.ok(pending && /Export this week's work groups/.test(pending.text));
    await pending.markSent();
    assert.equal(await summary.pendingExportReminder(ws.id, sunEvening), null, "only once a week");
    assert.equal(await summary.pendingExportReminder(ws.id, new Date("2026-11-29T05:00:00Z")), null, "not Sunday 1 pm");
    assert.equal(await summary.pendingExportReminder(ws.id, new Date("2026-11-28T11:00:00Z")), null, "not Saturday");
    assert.equal(await summary.pendingExportReminder(other.id, sunEvening), null, "not where the summary is not used");
  });

  await check("retention: items past their date are deleted; a shorter setting applies to kept items too", async () => {
    const before = await prisma.chatSafetyItem.count({ where: { workspaceId: ws.id } });
    const one = await prisma.chatSafetyItem.findFirst({ where: { workspaceId: ws.id } });
    await prisma.chatSafetyItem.update({ where: { id: one.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    assert.equal(await store.purgeExpired(), 1);
    assert.equal(await prisma.chatSafetyItem.count({ where: { workspaceId: ws.id } }), before - 1);
    await store.saveChatSettings(ws.id, owner.id, { retentionDays: 7 });
    const left = await prisma.chatSafetyItem.findMany({ where: { workspaceId: ws.id } });
    assert.ok(left.every((i) => i.expiresAt.getTime() <= Date.now() + 7 * 86400000 + 1000));
    assert.equal(await store.purgeExpired(new Date(Date.now() + 8 * 86400000)), left.length);
    await assert.rejects(() => store.saveChatSettings(ws.id, owner.id, { retentionDays: 3 }), /between 7 and 365/);
  });

  await check("leftover export files from an unfinished import are swept away", async () => {
    const id = await importFile(ws.id, "left.txt", Buffer.from(ANDROID_24), "Site Team");
    assert.ok(fs.existsSync(workdir.uploadPath(ws.id, id)));
    await prisma.chatImport.update({ where: { id }, data: { updatedAt: new Date(Date.now() - 2 * 86400000) } });
    await store.purgeExpired();
    assert.equal((await store.getImport(ws.id, id)).status, "FAILED");
    assert.ok(!fs.existsSync(workdir.importDir(ws.id, id)));
  });

  await check("'Delete all chat items now' removes this workspace's items, imports and files only", async () => {
    await store.saveChatSettings(other.id, owner.id, { acceptNotice: true });
    const base = { groupName: "G", importId: null, place: null, whenText: null, raisedBy: null, evidenceAt: new Date(), photoRef: null, photoNote: null, reminder: null, weekStart: "2026-11-16", status: "open" };
    await store.saveItem(ws.id, { ...base, type: "hazard", what: "Item to delete" }, 90);
    await store.saveItem(other.id, { ...base, type: "hazard", what: "Item to keep" }, 90);
    const pending = await importFile(ws.id, "pending.txt", Buffer.from(ANDROID_24), "Site Team");
    await store.deleteAllChatData(ws.id);
    assert.equal(await prisma.chatSafetyItem.count({ where: { workspaceId: ws.id } }), 0);
    assert.equal(await prisma.chatImport.count({ where: { workspaceId: ws.id } }), 0);
    assert.ok(!fs.existsSync(workdir.importDir(ws.id, pending)));
    assert.equal(await prisma.chatSafetyItem.count({ where: { workspaceId: other.id } }), 1);
  });

  await check("AI answers are checked: JSON only, evidence must point at lines that were sent", async () => {
    const ok = items.readAnswer('{"items":[{"type":"hazard","what":"Loose cable","status":"weird","evidence":{"refs":[2,50]}}]}', new Set([1, 2]));
    assert.equal(ok.items.length, 1);
    assert.deepEqual(ok.items[0].evidence.refs, [2]);
    assert.equal(ok.items[0].status, "unclear");
    assert.equal(items.readAnswer("Sure! Here are the items.", new Set([1])).understood, false);
    assert.ok(items.similarity(items.matchKey("hazard", "Scaffold missing guard rail", "Block C"), items.matchKey("hazard", "guard rail missing at scaffold", "Block C")) >= items.SAME_ISSUE);
    assert.equal(items.similarity(items.matchKey("hazard", "Scaffold", null), items.matchKey("defect", "Scaffold", null)), 0);
  });
} finally {
  await prisma.$disconnect();
  try {
    fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    // Windows may hold the database file briefly.
  }
}

console.log(`\n${passed} checks passed`);
