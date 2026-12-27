// Checks the opt-in anonymous usage steps: nothing is sent before a "yes", the exact
// request body, the id sent is random (not the device id, not a hash of it) and is made
// afresh when consent is switched on again, each step is sent once per id, offline steps
// wait and are retried, and the answer saved by the desktop first-run window is the one
// the app reads.
// Uses a fake server (no network) and its own throwaway database:
//   npm run test:telemetry
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { migrateDatabase } from "./lib/migrate-db.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-telemetry-test-"));
const DB_FILE = path.join(TMP, "test.db");
const DB_URL = `file:${DB_FILE.replace(/\\/g, "/")}`;
migrateDatabase(DB_URL);
process.env.DATABASE_URL = DB_URL;
delete process.env.NEXUS_LICENSE_SERVER;
delete process.env.NEXUS_APP_VERSION;

const events = await import("../lib/nexus/telemetry/events.ts");
const client = await import("../lib/nexus/telemetry/client.ts");
const { prismaTelemetryStore } = await import("../lib/nexus/telemetry/store.ts");
const { prisma } = await import("../lib/prisma.ts");
const desktopDb = createRequire(import.meta.url)("../desktop/lib/db.js");

// A made-up device id, set in the environment exactly as the desktop app does. Neither it nor
// any hash of it may ever appear in anything sent: the license server knows this id.
const DEVICE_ID = "test-device-0f3c9a7e-1b2d-4c5e-8f90-a1b2c3d4e5f6";
process.env.NEXUS_DEVICE_ID = DEVICE_ID;
const DEVICE_HASHES = [
  crypto.createHash("sha256").update(DEVICE_ID).digest("hex"),
  crypto.createHash("sha256").update(`nexus-media:${DEVICE_ID}`).digest("hex"),
  crypto.createHash("sha1").update(DEVICE_ID).digest("hex"),
  crypto.createHash("md5").update(DEVICE_ID).digest("hex"),
];
const HEX64 = /^[0-9a-f]{64}$/;
const NOW = new Date("2026-11-05T09:00:00.000Z");
const DAY = 24 * 3600 * 1000;

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

/** Fails if the device id, or any hash of it, is in the text. */
function assertNoDeviceId(text, what) {
  assert.ok(!text.includes(DEVICE_ID), `${what}: the raw device id must never be sent`);
  for (const h of DEVICE_HASHES) assert.ok(!text.includes(h), `${what}: a hash of the device id must never be sent`);
}

/** In-memory stand-in for the UsageTelemetry row. */
function memoryStore(initial = {}) {
  const state = {
    consent: null,
    consentAt: null,
    telemetryId: null,
    firstStartAt: new Date(NOW.getTime() - DAY),
    sentEvents: [],
    ...initial,
  };
  if (state.consent === true && state.telemetryId === null && !("telemetryId" in initial)) state.telemetryId = events.newTelemetryId();
  return {
    state,
    async read() {
      return { ...state, sentEvents: [...state.sentEvents] };
    },
    async setConsent(consent, at) {
      state.consent = consent;
      state.consentAt = at;
      return this.read();
    },
    async rotateId(telemetryId) {
      state.telemetryId = telemetryId;
      state.sentEvents = [];
      return this.read();
    },
    async markSent(key) {
      if (!state.sentEvents.includes(key)) state.sentEvents.push(key);
    },
  };
}

/** Fake NEXUS server: records every request; respond() decides the answer. */
function fakeServer() {
  const calls = [];
  let respond = () => ({ ok: true, status: 204 });
  const fetch = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    const r = respond();
    if (r instanceof Error) throw r;
    return r;
  };
  return { calls, fetch, set: (fn) => (respond = fn) };
}

function setup({ store = memoryStore(), desktop = true, now = NOW } = {}) {
  if (desktop) process.env.NEXUS_DESKTOP = "1";
  else delete process.env.NEXUS_DESKTOP;
  const server = fakeServer();
  client.setTelemetryTestHooks({ fetch: server.fetch, store, now: () => now, autoFlush: false });
  return { store, server };
}

async function settle() {
  await client.whenTelemetryIdle();
  await client.flushUsage();
}

const sent = (server) => server.calls.map((c) => (c.body.step ? `${c.body.event}:${c.body.step}` : c.body.event));

// ---- the id and the request body ----

await check("the telemetry id is 64 lowercase hex, random, and not derived from the device id", () => {
  const a = events.newTelemetryId();
  const b = events.newTelemetryId();
  assert.match(a, HEX64);
  assert.match(b, HEX64);
  assert.notEqual(a, b, "two ids are never the same");
  assert.ok(!DEVICE_HASHES.includes(a), "not sha256 (or any hash) of the device id");
  assert.equal(events.isTelemetryId(a), true);
  assert.equal(events.isTelemetryId(DEVICE_ID), false);
  assert.equal(events.isTelemetryId("ABCDEF".repeat(11)), false, "upper case is not accepted");
  assert.equal(events.isTelemetryId(null), false);
});

await check("the body has exactly deviceHash, event, appVersion and at; step only for tour_step", () => {
  const id = events.newTelemetryId();
  const plain = events.buildUsageBody({ telemetryId: id, event: "ai_ready", appVersion: "0.1.4", at: NOW });
  assert.deepEqual(Object.keys(plain).sort(), ["appVersion", "at", "deviceHash", "event"]);
  assert.deepEqual(plain, { deviceHash: id, event: "ai_ready", appVersion: "0.1.4", at: "2026-11-05T09:00:00.000Z" });
  const tour = events.buildUsageBody({ telemetryId: id, event: "tour_step", step: 3, appVersion: "0.1.4", at: NOW });
  assert.deepEqual(Object.keys(tour).sort(), ["appVersion", "at", "deviceHash", "event", "step"]);
  assert.equal(tour.step, 3);
  assert.throws(() => events.buildUsageBody({ telemetryId: id, event: "tour_step", step: 5, appVersion: "1", at: NOW }));
  assert.throws(() => events.buildUsageBody({ telemetryId: id, event: "opened_files", appVersion: "1", at: NOW }));
  assert.throws(() => events.buildUsageBody({ telemetryId: DEVICE_ID, event: "installed", appVersion: "1", at: NOW }), "a device id is refused as the id");
  assert.throws(() => events.buildUsageBody({ telemetryId: null, event: "installed", appVersion: "1", at: NOW }));
});

await check("the app version comes from the desktop app, then its build file, then package.json", () => {
  const dir = fs.mkdtempSync(path.join(TMP, "version-"));
  assert.equal(events.readAppVersion(dir), "dev", "nothing to read means dev");
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ version: "0.1.4" }));
  assert.equal(events.readAppVersion(dir), "0.1.4");
  fs.writeFileSync(path.join(dir, "nexus-desktop-build.json"), JSON.stringify({ appVersion: "0.1.3" }));
  assert.equal(events.readAppVersion(dir), "0.1.3");
  process.env.NEXUS_APP_VERSION = "0.1.5";
  assert.equal(events.readAppVersion(dir), "0.1.5");
  process.env.NEXUS_APP_VERSION = "not a version; <script>";
  assert.equal(events.readAppVersion(dir), "dev", "odd text is never sent as the version");
  delete process.env.NEXUS_APP_VERSION;
});

await check("week two means an app start 7 to 14 days after the first start", () => {
  const first = new Date(NOW.getTime() - 30 * DAY);
  const at = (days) => new Date(first.getTime() + days * DAY);
  assert.equal(events.isSecondWeekReturn(first, at(6.9)), false);
  assert.equal(events.isSecondWeekReturn(first, at(7)), true);
  assert.equal(events.isSecondWeekReturn(first, at(13.9)), true);
  assert.equal(events.isSecondWeekReturn(first, at(14)), false);
});

await check("tour steps are numbered 1-4 in tour order and step 2 is the agent step", () => {
  const before = { steps: { secondBrain: "2026-11-01T00:00:00.000Z" } };
  const after = { steps: { secondBrain: "2026-11-01T00:00:00.000Z", agent: "2026-11-05T00:00:00.000Z", automation: "2026-11-05T00:00:00.000Z" } };
  assert.deepEqual(events.newlyFinishedTourSteps(before, after), [2, 4]);
  assert.equal(events.FIRST_TASK_TOUR_STEP, 2);
});

// ---- consent ----

await check("nothing is sent before the user answers", async () => {
  const { server } = setup();
  client.trackUsage("ai_ready");
  client.trackUsage("first_task");
  client.trackTourProgress({ steps: {} }, { steps: { secondBrain: NOW.toISOString() } });
  await client.recordAppStart();
  await settle();
  assert.equal(server.calls.length, 0);
  assert.deepEqual(client.queuedUsageSteps(), []);
});

await check("nothing is sent after a no", async () => {
  const { server } = setup({ store: memoryStore({ consent: false, consentAt: NOW }) });
  client.trackUsage("ai_ready");
  await settle();
  assert.equal(server.calls.length, 0);
});

await check("nothing is sent outside the desktop app, even with a yes", async () => {
  const { server } = setup({ store: memoryStore({ consent: true, consentAt: NOW }), desktop: false });
  client.trackUsage("ai_ready");
  await settle();
  assert.equal(server.calls.length, 0);
  assert.equal((await client.getUsageConsent()).available, false);
});

await check("a yes makes a random id and sends installed first, to /api/telemetry, with the exact body", async () => {
  const { store, server } = setup();
  const view = await client.setUsageConsent(true);
  assert.equal(view.consent, true);
  assert.equal(view.answered, true);
  assert.equal(view.consentAt, NOW.toISOString());
  await settle();
  assert.equal(server.calls.length, 1);
  const [call] = server.calls;
  assert.equal(call.url, "https://nexusaios.space/api/telemetry");
  assert.equal(call.init.method, "POST");
  assert.equal(call.init.headers["Content-Type"], "application/json");
  assert.ok(call.init.signal, "every send has a timeout");
  assert.deepEqual(Object.keys(call.body).sort(), ["appVersion", "at", "deviceHash", "event"]);
  assert.equal(call.body.event, "installed");
  assert.match(call.body.deviceHash, HEX64);
  assert.equal(call.body.deviceHash, store.state.telemetryId, "the id sent is the one in the row");
  assert.equal(call.body.at, NOW.toISOString());
  assert.match(call.body.appVersion, /^[0-9A-Za-z.+-]+$/);
  assertNoDeviceId(call.init.body + call.url, "the request");
  assert.deepEqual(store.state.sentEvents, ["installed"]);
});

await check("switching on again makes a new id and starts the steps afresh; staying on keeps the id", async () => {
  const { store, server } = setup();
  await client.setUsageConsent(true);
  client.trackUsage("ai_ready");
  await settle();
  const first = store.state.telemetryId;
  assert.deepEqual(sent(server), ["installed", "ai_ready"]);
  await client.setUsageConsent(true); // already on: nothing changes
  await settle();
  assert.equal(store.state.telemetryId, first);
  assert.equal(server.calls.length, 2);
  await client.setUsageConsent(false);
  await client.setUsageConsent(true);
  await settle();
  const second = store.state.telemetryId;
  assert.match(second, HEX64);
  assert.notEqual(second, first, "off then on gives a fresh id");
  assert.deepEqual(sent(server), ["installed", "ai_ready", "installed"], "installed is sent again under the new id");
  assert.equal(server.calls[2].body.deviceHash, second);
  assert.deepEqual(store.state.sentEvents, ["installed"], "steps sent under the old id are forgotten");
  client.trackUsage("ai_ready");
  await settle();
  assert.equal(server.calls[3].body.deviceHash, second);
  for (const c of server.calls) assertNoDeviceId(c.init.body, "a request");
});

await check("a yes saved without an id (older first-run window) gets one before anything is sent", async () => {
  const { store, server } = setup({ store: memoryStore({ consent: true, consentAt: NOW, telemetryId: null }) });
  client.trackUsage("ai_ready");
  await settle();
  assert.match(store.state.telemetryId, HEX64);
  assert.ok(server.calls.every((c) => c.body.deviceHash === store.state.telemetryId));
});

await check("the server address follows NEXUS_LICENSE_SERVER", async () => {
  process.env.NEXUS_LICENSE_SERVER = "http://127.0.0.1:9999/";
  const { server } = setup({ store: memoryStore({ consent: true, consentAt: NOW }) });
  client.trackUsage("ai_ready");
  await settle();
  assert.deepEqual(server.calls.map((c) => c.url), ["http://127.0.0.1:9999/api/telemetry", "http://127.0.0.1:9999/api/telemetry"]);
  delete process.env.NEXUS_LICENSE_SERVER;
});

await check("each step is sent once, also after a restart", async () => {
  const store = memoryStore({ consent: true, consentAt: NOW });
  let { server } = setup({ store });
  client.trackUsage("ai_ready");
  client.trackUsage("ai_ready");
  await settle();
  client.trackUsage("ai_ready");
  await settle();
  assert.deepEqual(sent(server), ["installed", "ai_ready"]);
  ({ server } = setup({ store })); // a new app start: the in-memory queue is gone, the row remembers
  client.trackUsage("ai_ready");
  client.trackUsage("installed");
  await settle();
  assert.equal(server.calls.length, 0);
});

await check("tour progress sends each new step with its number, and step 2 also sends first_task", async () => {
  const { server } = setup({ store: memoryStore({ consent: true, consentAt: NOW, sentEvents: ["installed"] }) });
  const t = NOW.toISOString();
  client.trackTourProgress({ steps: {} }, { steps: { secondBrain: t, agent: t } });
  client.trackTourProgress({ steps: { secondBrain: t, agent: t } }, { steps: { secondBrain: t, agent: t } });
  client.trackUsage("first_task"); // an agent run finishing as well
  await settle();
  assert.deepEqual(sent(server), ["tour_step:1", "tour_step:2", "first_task"]);
  for (const c of server.calls) {
    if (c.body.event === "tour_step") assert.ok(Number.isInteger(c.body.step));
    else assert.equal("step" in c.body, false, "step only travels with tour_step");
  }
});

await check("an unknown event or a bad step is ignored and never throws", async () => {
  const { server } = setup({ store: memoryStore({ consent: true, consentAt: NOW, sentEvents: ["installed"] }) });
  assert.doesNotThrow(() => {
    client.trackUsage("workspace_name");
    client.trackUsage("tour_step");
    client.trackUsage("tour_step", 0);
    client.trackUsage("tour_step", 5);
    client.trackUsage("ai_ready", 2);
  });
  await settle();
  assert.equal(server.calls.length, 0);
});

await check("offline: steps wait in memory and go out on the next try, in order", async () => {
  const { store, server } = setup({ store: memoryStore({ consent: true, consentAt: NOW }) });
  server.set(() => new Error("getaddrinfo ENOTFOUND nexusaios.space"));
  client.trackUsage("ai_ready");
  await settle();
  assert.equal(server.calls.length, 1, "stops at the first failure");
  assert.deepEqual(client.queuedUsageSteps(), ["installed", "ai_ready"]);
  assert.deepEqual(store.state.sentEvents, []);
  server.set(() => ({ ok: false, status: 503 }));
  await client.flushUsage();
  assert.deepEqual(client.queuedUsageSteps(), ["installed", "ai_ready"], "a busy server is retried too");
  server.set(() => ({ ok: true, status: 204 }));
  await client.flushUsage();
  assert.deepEqual(client.queuedUsageSteps(), []);
  assert.deepEqual(store.state.sentEvents, ["installed", "ai_ready"]);
  assert.deepEqual(sent(server).slice(-2), ["installed", "ai_ready"]);
});

await check("a step the server refuses (400) is dropped, not retried, not marked sent", async () => {
  const { store, server } = setup({ store: memoryStore({ consent: true, consentAt: NOW, sentEvents: ["installed"] }) });
  server.set(() => ({ ok: false, status: 400 }));
  client.trackUsage("ai_ready");
  await settle();
  assert.deepEqual(client.queuedUsageSteps(), []);
  assert.deepEqual(store.state.sentEvents, ["installed"]);
  client.trackUsage("ai_ready");
  await settle();
  assert.equal(server.calls.length, 1, "not queued again in the same session");
});

await check("switching off drops what is still waiting and sends nothing more", async () => {
  const { store, server } = setup({ store: memoryStore({ consent: true, consentAt: NOW }) });
  server.set(() => new Error("offline"));
  client.trackUsage("ai_ready");
  await settle();
  assert.equal(client.queuedUsageSteps().length, 2);
  await client.setUsageConsent(false);
  server.set(() => ({ ok: true, status: 204 }));
  await client.flushUsage();
  client.trackUsage("first_task");
  await settle();
  assert.equal(server.calls.length, 1, "only the failed attempt from before");
  assert.deepEqual(client.queuedUsageSteps(), []);
  assert.equal(store.state.consent, false);
});

await check("a consent change between queueing and sending is respected", async () => {
  const { store, server } = setup({ store: memoryStore({ consent: true, consentAt: NOW }) });
  client.trackUsage("ai_ready");
  await client.whenTelemetryIdle();
  store.state.consent = false; // e.g. changed from another window
  await client.flushUsage();
  assert.equal(server.calls.length, 0);
});

await check("an app start 7-14 days after the first start sends returned_week2, once", async () => {
  for (const [days, expected] of [
    [3, []],
    [8, ["installed", "returned_week2"]],
    [15, []],
  ]) {
    const store = memoryStore({ consent: true, consentAt: NOW, firstStartAt: new Date(NOW.getTime() - days * DAY), sentEvents: expected.length ? [] : ["installed"] });
    const { server } = setup({ store });
    await client.recordAppStart();
    await client.recordAppStart();
    await settle();
    assert.deepEqual(sent(server), expected, `${days} days after the first start`);
  }
});

await check("with the timer on, a step is sent by itself shortly after it happens", async () => {
  process.env.NEXUS_DESKTOP = "1";
  const server = fakeServer();
  client.setTelemetryTestHooks({ fetch: server.fetch, store: memoryStore({ consent: true, consentAt: NOW, sentEvents: ["installed"] }), now: () => NOW });
  client.trackUsage("ai_ready");
  await client.whenTelemetryIdle();
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(sent(server), ["ai_ready"]);
});

// ---- the real database row and the desktop first-run window ----

await check("the database row starts unanswered, with no id, dated from the oldest account", async () => {
  const raw = desktopDb.openDb(DB_FILE);
  desktopDb.ensureLocalAuthSchema(raw, { info() {}, warn() {} });
  desktopDb.createLocalAdmin(raw, { username: "telemetry_owner", password: "correct horse battery" });
  raw.close();
  const owner = await prisma.user.findFirst({ where: { username: "telemetry_owner" }, select: { createdAt: true } });
  const state = await prismaTelemetryStore.read();
  assert.equal(state.consent, null);
  assert.equal(state.consentAt, null);
  assert.equal(state.telemetryId, null);
  assert.deepEqual(state.sentEvents, []);
  assert.equal(state.firstStartAt.getTime(), owner.createdAt.getTime());
});

await check("the desktop first-run answer is what the app reads: a yes gets a random id, a no clears it", async () => {
  const raw = desktopDb.openDb(DB_FILE);
  desktopDb.saveUsageConsent(raw, true);
  let state = await prismaTelemetryStore.read();
  assert.equal(state.consent, true);
  assert.ok(state.consentAt instanceof Date && !Number.isNaN(state.consentAt.getTime()));
  assert.match(state.telemetryId, HEX64);
  assert.ok(!DEVICE_HASHES.includes(state.telemetryId), "the first-run id is not a hash of the device id");
  const first = state.telemetryId;
  desktopDb.saveUsageConsent(raw, false);
  state = await prismaTelemetryStore.read();
  assert.equal(state.consent, false);
  assert.equal(state.telemetryId, null);
  desktopDb.saveUsageConsent(raw, true);
  raw.close();
  state = await prismaTelemetryStore.read();
  assert.notEqual(state.telemetryId, first, "a second yes gets a fresh id");
});

await check("the desktop first-run save fails loudly when the table is missing, not silently", () => {
  const otherDb = path.join(TMP, "no-table.db");
  const raw = desktopDb.openDb(otherDb);
  assert.throws(() => desktopDb.saveUsageConsent(raw, true), /UsageTelemetry/);
  raw.close();
});

await check("the first-run answer also works before the app created the row", async () => {
  await prisma.usageTelemetry.deleteMany({});
  const raw = desktopDb.openDb(DB_FILE);
  desktopDb.saveUsageConsent(raw, true);
  raw.close();
  const state = await prismaTelemetryStore.read();
  assert.equal(state.consent, true);
  assert.match(state.telemetryId, HEX64);
  assert.deepEqual(state.sentEvents, []);
});

await check("the database remembers sent steps, forgets them when the id changes, and keeps the Settings answer", async () => {
  await prismaTelemetryStore.markSent("installed");
  await prismaTelemetryStore.markSent("tour_step:2");
  await prismaTelemetryStore.markSent("installed");
  let state = await prismaTelemetryStore.read();
  assert.deepEqual(state.sentEvents, ["installed", "tour_step:2"]);
  const fresh = events.newTelemetryId();
  state = await prismaTelemetryStore.rotateId(fresh);
  assert.equal(state.telemetryId, fresh);
  assert.deepEqual(state.sentEvents, []);
  state = await prismaTelemetryStore.setConsent(false, NOW);
  assert.equal(state.consent, false);
  assert.equal(state.consentAt.toISOString(), NOW.toISOString());
  assert.equal(await prisma.usageTelemetry.count(), 1, "one row per installation");
});

await check("end to end on the database: a yes in Settings sends installed once, under the row's id", async () => {
  process.env.NEXUS_DESKTOP = "1";
  await prisma.usageTelemetry.deleteMany({});
  const server = fakeServer();
  client.setTelemetryTestHooks({ fetch: server.fetch, now: () => NOW, autoFlush: false });
  const before = await client.getUsageConsent();
  assert.deepEqual(before, { available: true, answered: false, consent: false, consentAt: null });
  await client.setUsageConsent(true);
  await settle();
  await client.getUsageConsent();
  await settle();
  assert.deepEqual(sent(server), ["installed"]);
  const row = await prismaTelemetryStore.read();
  assert.equal(server.calls[0].body.deviceHash, row.telemetryId);
  assertNoDeviceId(server.calls[0].init.body, "the request");
  assert.deepEqual(row.sentEvents, ["installed"]);
});

client.setTelemetryTestHooks(null);
await prisma.$disconnect();
fs.rmSync(TMP, { recursive: true, force: true });
console.log(`\n${passed} telemetry checks passed.`);
