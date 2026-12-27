// Checks "Chat with NEXUS on Telegram" on the desktop side with a fake NEXUS cloud, a fake Telegram
// and a fake command runner (no network, throwaway database). Run: npm run test:telegram-chat
import assert from "node:assert/strict";
import { migrateDatabase } from "./lib/migrate-db.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-tg-chat-test-"));
const DB_URL = `file:${path.join(TMP, "test.db").replace(/\\/g, "/")}`;
migrateDatabase(DB_URL);
process.env.DATABASE_URL = DB_URL;
process.env.NEXUS_REEL_SCHEDULER = "off";
process.env.NEXUS_BRIEF_SCHEDULER = "off";
process.env.NEXUS_CREDENTIAL_ENCRYPTION_KEY ||= "tg-chat-test-key-0123456789abcdef0123456789";

const { prisma } = await import("../lib/prisma.ts");
const { connectorRegistry } = await import("../lib/nexus/connectors/registry.ts");
const { connectorService } = await import("../lib/nexus/connectors/service.ts");
const chat = await import("../lib/nexus/telegram-chat/chat.ts");
const fmt = await import("../lib/nexus/telegram-chat/format.ts");
const shorten = await import("../lib/nexus/telegram-chat/shorten.ts");

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

// ------------------------------------------------------------------ fakes
const TOKEN = "123456789:AAFakeTokenForTestsOnly_abcdefghijklmnop";
const CHAT = "555000111";
const cloudCalls = [];
let inbox = [];
const tg = [];
const runs = [];
let nextConversation = 1;
let onRun = null;
let runReply = null;
let rewrite = async () => "";
const rewrites = [];
const now = { t: new Date("2026-11-10T02:00:00Z") };

chat.setTelegramChatDepsForTests({
  cloud: async (route, body) => {
    cloudCalls.push({ route, body });
    if (route === "chat") return { ok: true, bot: "nexus_test_bot" };
    if (route === "inbox") {
      const items = inbox;
      inbox = [];
      return { ok: true, items };
    }
    throw new Error("unexpected route " + route);
  },
  telegram: async (token, method, payload) => {
    assert.equal(token, TOKEN);
    tg.push({ method, payload });
    return { message_id: tg.length };
  },
  runCommand: async (p) => {
    runs.push(p);
    if (onRun) await onRun(p);
    return { status: "COMPLETED", content: runReply || `**Answer** for: ${p.command}\n- one\n- two <b>x</b>`, conversationId: p.conversationId || `conv-${nextConversation++}` };
  },
  approve: async ({ id }) => {
    const a = await prisma.pendingAction.update({ where: { id }, data: { status: "EXECUTED" } });
    return { status: "EXECUTED", toolName: a.toolName, errorMessage: null };
  },
  reject: async ({ id }) => {
    const a = await prisma.pendingAction.update({ where: { id }, data: { status: "REJECTED" } });
    return { status: "REJECTED", toolName: a.toolName };
  },
  rewriteShort: async (p) => {
    rewrites.push(p);
    return rewrite(p.text);
  },
  now: () => now.t,
});

// ------------------------------------------------------------------ setup
await connectorRegistry.seedDefinitions();
const user = await prisma.user.create({ data: { firebaseUid: "fb_tg", email: "tg@nexus.test" } });
const ws = await prisma.workspace.create({ data: { name: "Me", slug: "me-tg", type: "PERSONAL", ownerId: user.id } });
const other = await prisma.workspace.create({ data: { name: "Other", slug: "other-tg", type: "PERSONAL", ownerId: user.id } });
const conn = await connectorService.saveConnection({
  workspaceId: ws.id,
  connectorKey: "telegram",
  connectedByUserId: user.id,
  displayName: "Telegram Bot",
  credentials: { apiKey: TOKEN, defaultChatId: CHAT },
});
const msg = (id, text, ageMs = 0, messageId = 100 + id) => ({ id, kind: "message", payload: { text, messageId, date: Math.floor((now.t.getTime() - ageMs) / 1000) } });
const sent = (method) => tg.filter((t) => t.method === method);

try {
  await check("switching on registers the bot with the cloud and says hello", async () => {
    const res = await chat.enableTelegramChat(ws.id, user.id);
    assert.equal(res.bot, "nexus_test_bot");
    const call = cloudCalls.find((c) => c.route === "chat");
    assert.deepEqual(call.body, { enable: true, botToken: TOKEN, chatId: CHAT });
    assert.equal((await chat.telegramChatStatus(ws.id)).enabled, true);
    assert.match(sent("sendMessage")[0].payload.text, /NEXUS is connected/);
  });

  await check("a message runs as a NEXUS command; the reply is Telegram HTML; the conversation carries on", async () => {
    tg.length = 0;
    inbox = [msg(1, "Add eggs to my shopping list")];
    assert.equal(await chat.pollTelegramChats(), 1);
    assert.equal(runs[0].command, "Add eggs to my shopping list");
    assert.equal(runs[0].workspaceId, ws.id);
    assert.equal(runs[0].userId, user.id);
    assert.equal(runs[0].conversationId, undefined);
    const reply = sent("sendMessage")[0].payload;
    assert.equal(reply.chat_id, CHAT);
    assert.equal(reply.parse_mode, "HTML");
    assert.equal(reply.reply_to_message_id, 101);
    assert.match(reply.text, /<b>Answer<\/b> for: Add eggs/);
    assert.match(reply.text, /• two &lt;b&gt;x&lt;\/b&gt;/, "model output is escaped");
    assert.ok(sent("sendChatAction").length === 1, "typing shown");
    inbox = [msg(2, "and milk")];
    await chat.pollTelegramChats();
    assert.equal(runs[1].conversationId, "conv-1", "follow-up keeps the conversation");
    assert.deepEqual(cloudCalls.filter((c) => c.route === "inbox").map((c) => c.body.ack).flat(), [1, 2], "handled items are acknowledged");
  });

  let actionId;
  await check("anything left waiting for approval comes back with Approve and Reject buttons", async () => {
    tg.length = 0;
    onRun = async () => {
      const a = await prisma.pendingAction.create({
        data: {
          workspaceId: ws.id,
          requestedByUserId: user.id,
          connectionId: conn.id,
          connectorKey: "telegram",
          toolKey: "telegram.send_message",
          toolName: "Send Telegram message",
          summary: "Send 'see you at 8' to Mum",
          inputJson: "{}",
          status: "PENDING",
          expiresAt: new Date(now.t.getTime() + 3600e3),
        },
      });
      actionId = a.id;
    };
    inbox = [msg(3, "Tell Mum see you at 8")];
    await chat.pollTelegramChats();
    onRun = null;
    const ask = sent("sendMessage").find((m) => m.payload.reply_markup);
    assert.ok(ask, "approval message sent");
    assert.match(ask.payload.text, /Waiting for your OK:<\/b> Send Telegram message/);
    assert.deepEqual(ask.payload.reply_markup.inline_keyboard[0].map((b) => b.callback_data), [`ap:${actionId}`, `rj:${actionId}`]);
  });

  await check("Approve runs it once like the Approvals page; a second press says it is already decided", async () => {
    tg.length = 0;
    inbox = [{ id: 4, kind: "callback", payload: { data: `ap:${actionId}`, callbackId: "cb1", messageId: 900, date: Math.floor(now.t.getTime() / 1000) } }];
    await chat.pollTelegramChats();
    assert.equal((await prisma.pendingAction.findUnique({ where: { id: actionId } })).status, "EXECUTED");
    assert.equal(sent("answerCallbackQuery")[0].payload.callback_query_id, "cb1");
    assert.deepEqual(sent("editMessageReplyMarkup")[0].payload.reply_markup, { inline_keyboard: [] }, "buttons removed");
    assert.match(sent("sendMessage").at(-1).payload.text, /Done: Send Telegram message/);
    tg.length = 0;
    inbox = [{ id: 5, kind: "callback", payload: { data: `rj:${actionId}`, callbackId: "cb2", messageId: 900 } }];
    await chat.pollTelegramChats();
    assert.match(sent("answerCallbackQuery")[0].payload.text, /already decided/);
    assert.equal((await prisma.pendingAction.findUnique({ where: { id: actionId } })).status, "EXECUTED", "not rejected after running");
  });

  await check("buttons for another workspace's action do nothing; junk button data is refused", async () => {
    const foreign = await prisma.pendingAction.create({
      data: { workspaceId: other.id, requestedByUserId: user.id, connectionId: conn.id, connectorKey: "telegram", toolKey: "telegram.send_message", toolName: "X", summary: "x", inputJson: "{}", status: "PENDING", expiresAt: new Date(now.t.getTime() + 3600e3) },
    });
    tg.length = 0;
    inbox = [
      { id: 6, kind: "callback", payload: { data: `ap:${foreign.id}`, callbackId: "cb3" } },
      { id: 7, kind: "callback", payload: { data: "ap:'; drop table", callbackId: "cb4" } },
    ];
    await chat.pollTelegramChats();
    assert.equal((await prisma.pendingAction.findUnique({ where: { id: foreign.id } })).status, "PENDING");
    assert.match(sent("answerCallbackQuery")[0].payload.text, /can't find/);
    assert.match(sent("answerCallbackQuery")[1].payload.text, /doesn't know that button/);
  });

  await check("a day-old message is skipped with a note; /new starts a fresh conversation; /start explains", async () => {
    tg.length = 0;
    const before = runs.length;
    inbox = [msg(8, "Grab to Tampines", 25 * 3600e3), msg(9, "/new"), msg(10, "/start")];
    await chat.pollTelegramChats();
    assert.equal(runs.length, before, "nothing ran");
    const texts = sent("sendMessage").map((m) => m.payload.text);
    assert.match(texts[0], /more than a day old/);
    assert.match(texts[1], /Fresh start/);
    assert.match(texts[2], /Ask NEXUS anything/);
    assert.equal((await prisma.telegramChatSettings.findUnique({ where: { workspaceId: ws.id } })).conversationId, null);
  });

  await check("a long answer goes to the phone short and simple; links are never lost", async () => {
    const GRAB = "https://grab.onelink.me/2695613898?af_dp=grab%3A%2F%2Fopen%3FscreenType%3DBOOKING";
    runReply = [
      "## Your Grab ride",
      "I can't book Grab for you, but here is a link with everything filled in.",
      `[Open Grab](${GRAB})`,
      ...Array.from({ length: 20 }, (_, i) => `- Extra detail number ${i} that nobody needs on a phone screen.`),
    ].join("\n");
    tg.length = 0;
    rewrite = async () => "Tap the link to book your Grab to Tampines. Set the time to 8am.";
    inbox = [msg(11, "Grab to Tampines from Bukit Panjang at 8am tomorrow")];
    await chat.pollTelegramChats();
    assert.equal(rewrites.length, 1, "the long answer was rewritten");
    assert.equal(rewrites[0].workspaceId, ws.id);
    const reply = sent("sendMessage")[0].payload.text;
    assert.match(reply, /^Tap the link to book your Grab/);
    assert.ok(reply.includes(GRAB), "the Grab link the AI dropped is added back");
    assert.ok(reply.length < 400, `short reply (${reply.length} chars)`);

    tg.length = 0;
    rewrite = async () => {
      throw new Error("AI offline");
    };
    inbox = [msg(12, "Grab again")];
    await chat.pollTelegramChats();
    const fallback = sent("sendMessage")[0].payload.text;
    assert.ok(fallback.includes(GRAB), "rule-based cut keeps the link");
    assert.ok(!/Extra detail number 10/.test(fallback), "rule-based cut drops the long tail");
    assert.ok(fallback.split("\n").length <= 7, "a few lines only");

    tg.length = 0;
    const before = rewrites.length;
    runReply = "Added eggs to your shopping list.";
    inbox = [msg(13, "Add eggs")];
    await chat.pollTelegramChats();
    assert.equal(rewrites.length, before, "short answers are sent as they are");
    assert.equal(sent("sendMessage")[0].payload.text, "Added eggs to your shopping list.");
    runReply = null;
    assert.equal(shorten.shortenByRule("# Title\n|---|---|\n**Bold** line"), "Title\nBold line");
  });

  await check("formatting: headings, links kept visible, long answers split into Telegram-sized parts", async () => {
    assert.equal(fmt.toTelegramHtml("## Route\n[Google Maps](https://maps.google.com/x)"), "<b>Route</b>\nGoogle Maps: https://maps.google.com/x");
    const long = Array.from({ length: 300 }, (_, i) => `Line ${i} with some words to make it longer than usual.`).join("\n");
    const parts = fmt.splitForTelegram(long);
    assert.ok(parts.length > 1 && parts.every((p) => p.length <= fmt.TELEGRAM_MAX));
    assert.equal(fmt.balanceTags("<b>open only"), "open only");
  });

  await check("switching off removes it from the cloud and stops pulling", async () => {
    cloudCalls.length = 0;
    await chat.disableTelegramChat(ws.id);
    assert.deepEqual(cloudCalls[0], { route: "chat", body: { remove: true } });
    assert.equal(await chat.pollTelegramChats(), 0);
    assert.equal(cloudCalls.filter((c) => c.route === "inbox").length, 0);
  });
} finally {
  chat.setTelegramChatDepsForTests(null);
  await prisma.$disconnect();
  try {
    fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    // Windows may hold the database file briefly.
  }
}

console.log(`\n${passed} checks passed`);
