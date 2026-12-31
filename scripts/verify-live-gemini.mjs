// Opt-in, paid network test. Uses the real Gemini service and the production server.
// NEXUS_DEMO_STANDALONE=1 NEXT_PUBLIC_NEXUS_PRODUCT_PROFILE=core node --import tsx scripts/verify-live-gemini.mjs
import assert from "node:assert/strict";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { startDemo } from "./lib/synthetic-demo.mjs";

const base = "/app/w/demo-consultancy";
const api = "/api/workspaces/demo-consultancy";
const providers = api + "/ai/providers";
const additional = process.argv.includes("--additional");
const workforce = process.argv.includes("--workforce");
const calls = [];
const errors = [];
let browser, page, key;
const env = await startDemo({ publicEntry: true, observeGemini(event) {
  calls.push(event);
  console.log("Google HTTPS", event.model, event.status, event.elapsedMs, "ms");
} });
const button = (name, scope = page) => scope.getByRole("button", { name, exact: true });
const write = async (path, data, method = "POST") => {
  const res = await page.request.fetch(env.origin + path, {
    method, data, headers: { origin: env.origin }, timeout: 90000, maxRedirects: 0,
  });
  return { status: res.status(), body: await res.json() };
};
const read = async path => (await write(path, undefined, "GET")).body;
const active = async () => (await read(providers)).connections.find(c => c.providerType === "GEMINI" && c.isDefault);
async function session() {
  const ctx = await browser.newContext({ baseURL: env.origin, serviceWorkers: "block", reducedMotion: "reduce" });
  await ctx.route("**/*", route => new URL(route.request().url()).origin === env.origin ? route.continue() : route.abort());
  const tab = await ctx.newPage();
  tab.setDefaultTimeout(60000);
  tab.on("pageerror", e => errors.push(e.name));
  return tab;
}

async function check(name, task) {
  console.log("Checking", name);
  try {
    await task();
    console.log("PASS", name);
    return true;
  } catch (e) {
    // Playwright errors can include input values or request bodies.
    console.log("FAIL", name, e.name, e.stack?.match(/verify-live-gemini\.mjs:(\d+)/)?.[1] ?? "");
    process.exitCode = 1;
    return false;
  }
}

async function readKey() {
  if (!process.stdin.isTTY) throw Error("Use an interactive terminal");
  const rl = createInterface({ input: process.stdin, terminal: true, output: new Writable({
    write(_data, _encoding, done) { done(); },
  }) });
  try {
    console.log("Ready for Gemini key (hidden input)");
    return (await rl.question("", { signal: AbortSignal.timeout(180000) })).trim();
  } finally { rl.close(); }
}

async function wizard(model) {
  await page.goto(base + "/setup");
  await page.getByRole("button", { name: /Google Gemini/ }).first().click();
  await button("I have my key").click();
  const field = page.getByLabel("Your Google Gemini key");
  assert.equal(await field.getAttribute("type"), "password");
  assert.equal(new URL(page.url()).origin, env.origin);
  await field.fill(key);
  const since = calls.length;
  if (model) {
    await button("Choose a model").click();
    const select = page.getByRole("combobox", { name: /Gemini model/ });
    await select.selectOption(model, { timeout: 18000 });
  }
  const success = page.getByText(/Your AI is connected/).first();
  const failure = page.locator("form [role=alert]").first();
  const list = page.waitForResponse(r => r.url().endsWith(providers + "/models"));
  await button("Test my key").click();
  const { models } = await (await list).json();
  console.log("Listed", models?.length ?? 0, "models");
  await success.or(failure).first().waitFor({ timeout: 96000 });
  if (await failure.isVisible()) console.log("Wizard message", (await failure.innerText()).slice(0, 235));
  assert.ok(await success.isVisible());
  const saved = await active();
  assert.equal(saved.status, "CONNECTED");
  const id = saved.models[0].modelId;
  assert.ok(models.some(m => m.id === id));
  if (model) assert.equal(id, model);
  assert.ok(calls.slice(since).some(c => c.model === id && c.status === 200));
  console.log("Verified default", id);
}
async function rejectInvalid() {
  const before = await active();
  const target = { providerType: "GEMINI", apiKey: key, defaultModel: "gemini-nexus-nonexistent-model-audit" };
  const verification = await write(providers + "/test", target);
  const { result } = verification.body;
  assert.equal(result.success, false);
  assert.equal(result.generationVerified, false);
  assert.equal(result.toolCallingVerified, false);
  assert.equal(result.status, "MISCONFIGURED");
  const rejected = await write(providers, { ...target, id: before.id, name: before.name, isDefault: true, verifyBeforeSave: true });
  assert.equal(rejected.status, 422);
  assert.deepEqual(await active(), before);
}
const successfulCalls = start => calls.slice(start).filter(c => c.model !== "discovery" && c.status === 200).length;

async function finance(original) {
  const { deployments } = await read(api + "/workforce");
  const agent = deployments.find(d => d.agentKey === "finance");
  await page.goto(base + "/workforce/catalogue");
  await page.getByRole("searchbox", { name: "Search all agents" }).fill("finance");
  await page.locator('a[href$="deploymentId=' + agent.id + '"]').click();
  await page.waitForURL("**/workforce?deploymentId=" + agent.id);
  await button("Testing").click();
  const prompt = original ? "Calculate 9*8 for our stock check. We have nine sealed cases containing eight units each. Use the calculator tool to confirm the total and reply in a short sentence with the unit count. No other actions."
    : "Stockroom handover. We received 17 cartons of 24 units each. Of these, 13 units are damaged and 146 good units are reserved. Use the calculator tool to compute the remaining available units in one calculation. Return the number and one short shift handover sentence. Do not modify any records.";
  const url = api + "/deployments/" + agent.id;
  const start = calls.length;
  await page.getByLabel("Custom task", { exact: true }).fill(prompt);
  const response = page.waitForResponse(r => r.url().endsWith(url + "/test") && r.request().method() === "POST", { timeout: 180000 });
  await button("Run").click();
  const result = await (await response).json();
  console.log("Finance", result.status, result.content?.slice(0, 350));
  const run = (await read(url + "/runs")).runs[0];
  console.log("Run", run.status, run.model, run.tokenUsage, run.tools.map(t => t.toolKey));
  assert.equal(result.status, "COMPLETED");
  assert.match(result.content, original ? /\b72\b/ : /\b249\b/);
  assert.doesNotMatch(result.content, /discarded|disposed of|destroyed|scrapped|quarantined|shipped|thrown away/i);
  assert.ok(successfulCalls(start) >= 2);
  assert.ok(run.tools.some(t => t.toolKey === "calculator" && t.status === "COMPLETED" && t.agentRunId === run.id));
  assert.ok(run.model?.startsWith("gemini-") && run.tokenUsage > 0);
  await button("Runs").click();
  await page.getByText(run.model + " · " + run.tokenUsage.toLocaleString("en-US") + " tokens").first().waitFor({ timeout: 10000 });
}

const chatBox = () => page.getByRole("textbox", { name: "Message NEXUS" });
async function chat(prompt, fresh = false) {
  await chatBox().waitFor();
  if (fresh) await button("New chat").click();
  const start = calls.length;
  await chatBox().fill(prompt);
  const pending = page.waitForResponse(r => r.url().endsWith("/api/nexus/command") && r.request().method() === "POST", { timeout: 155000 });
  await chatBox().press("Enter");
  const data = await (await pending).json();
  const result = data.result;
  console.log("Chat", result?.status, result?.content?.slice(0, 520));
  if (result?.status === "COMPLETED") {
    assert.ok(successfulCalls(start) > 0);
    const record = await env.withDisposableDb(db => db.agentRun.findFirstOrThrow({
      where: { commandId: data.commandId }, select: { status: true, model: true, tokenUsage: true },
    }));
    console.log("Saved chat run", record);
    assert.ok(record.model?.startsWith("gemini-") && record.tokenUsage > 0);
  }
  await delay(600);
  return result;
}

async function draft() {
  await page.goto(base + "/chat");
  const r = await chat("Draft a brief internal shift handover for the warehouse lead. Order NX-483 has 249 units available, 13 damaged units awaiting inspection, and collection at 4 pm. Include the collection time and a clear next step. Return only the draft in two sentences. Do not send or save anything.", true);
  assert.equal(r.status, "COMPLETED");
  assert.ok(["NX-483","249","13"].every(f => r.content.includes(f)));
  assert.match(r.content, /\b(?:4(:00)?\s*p\.?m|16:00)\b/i);
  assert.doesNotMatch(r.content, /\b(?:3:30|15:30|today|tomorrow|noon)\b/i);
  assert.equal(r.requiresApproval, false);
}
async function restart() {
  await page.goto("about:blank");
  await env.restart();
  await page.goto(base + "/chat");
  await page.getByText(/NX-483/).first().waitFor({ timeout: 16000 });
  assert.equal((await active()).status, "CONNECTED");
  const r = await chat("Revise that same handover. The collection moved to 5:15 pm. Keep the original order ID and both quantities. Remove the extra staging deadline and give just the updated draft. Do not send it.");
  assert.equal(r.status, "COMPLETED");
  assert.ok(["NX-483","249","13"].every(f => r.content.includes(f)));
  assert.match(r.content, /5:15\s*p\.?m|17:15/i);
  assert.doesNotMatch(r.content, /\b(?:3:30|15:30|4(:00)?\s*p\.?m|16:00)\b/i);
}

async function note() {
  await page.goto(base + "/second-brain");
  await button("Add Note").click();
  await page.getByPlaceholder("e.g. Q4 Strategy Guidelines").fill("Cedar stockroom dispatch instructions");
  await page.getByPlaceholder("Write or paste your markdown note...").fill("Cedar stockroom dispatch instructions. Collection for order NX-619 uses loading bay R-27. The sealing label is MANGO-368. Do not use the former bay.");
  await button("Save note").click();
  await button("Save note").waitFor({ state: "hidden" });
  await page.reload();
  await button("Deep Retrieval").click();
  await page.getByLabel("Search document contents").fill("Cedar");
  await button("Search").click();
  await page.getByText(/matching passages? for “Cedar”/).waitFor();
  assert.ok((await page.locator("body").innerText()).includes("MANGO-368"));
  await page.goto(base + "/chat");
  const r = await chat("Look up the saved Second Brain note titled Cedar stockroom dispatch instructions. For order NX-619, what loading bay and sealing label does the note specify? Cite the note. Only use this workspace note, no web search. If you can't retrieve it, please say so and do not guess.", true);
  assert.equal(r.status, "COMPLETED");
  assert.ok(["R-27","MANGO-368",'[Doc: "Cedar stockroom dispatch instructions"'].every(f => r.content.includes(f)));
  await page.reload();
  await page.getByText(/MANGO-368/).first().waitFor({ timeout: 15000 });
}
async function missingNote() {
  await page.goto(base + "/chat");
  const r = await chat("Search Second Brain for ZXQ483YZZ. What loading code is in that file?", true);
  assert.equal(r.status, "NEEDS_INFORMATION");
  assert.doesNotMatch(r.content, /R-27|MANGO-368|NOTION/i);
}

async function homeCommand() {
  await page.goto(base);
  const welcome = page.getByRole("dialog", { name: "Welcome to NEXUS" });
  const input = page.getByRole("textbox", { name: "Your instruction to NEXUS" });
  await input.waitFor();
  if (await welcome.isVisible()) await button("Close", welcome).click();
  const before = calls.length;
  await input.fill("Search my local workspace files using Second Brain search for 'Cedar stockroom dispatch instructions'. What are the loading bay code and sealing label for NX-619? Quote the source. This is saved locally in NEXUS, no external apps or websites. If unavailable, don't guess.");
  await button("Send instruction").click();
  const result = page.locator(".nexus-result-window");
  await result.waitFor({ timeout: 90000 });
  await result.getByText(/MANGO-368/).first().waitFor({ timeout: 15000 });
  assert.ok(successfulCalls(before) > 0);
  const text = await result.innerText();
  console.log("Home result", text.slice(0, 450));
  assert.match(text, /R-27/);
  assert.match(text, /Cedar stockroom dispatch instructions/i);
  await button("Minimize Window", result).press("Enter");
  const restore = button("Restore result window");
  await restore.waitFor();
  await restore.press("Space");
  await result.getByText(/MANGO-368/).first().waitFor();
}

async function emptyTeamAsMember() {
  const member = await session();
  try {
    const [name, value] = (await env.login("member")).split("=");
    await member.context().addCookies([{ url: env.origin, name, value }]);
    const count = () => env.withDisposableDb(db => db.agentDeployment.count({ where: { workspaceId: "demo-consultancy" } }));
    assert.equal(await count(), 0);
    const start = calls.length;
    const response = await member.request.post(env.origin + "/api/nexus/command", {
      data: { workspaceId: "demo-consultancy", contextType: "WORKSPACE", message: "Prepare a packing checklist." },
      headers: { origin: env.origin },
    });
    const data = await response.json();
    console.log("Member first command", response.status(), data.status, data.result?.status);
    assert.equal(data.status, "FAILED");
    assert.match(data.result.content, /No suitable active agent/);
    assert.equal(await count(), 0);
    assert.equal(calls.length, start);
    const record = await env.withDisposableDb(db => db.nexusCommand.findUniqueOrThrow({ where: { id: data.commandId } }));
    assert.equal(record.status, "FAILED");
    assert.equal(record.completedAt, null);
  } finally { await member.context().close(); }
}

async function ordinaryChat() {
  await page.goto(base + "/chat");
  const reply = await chat("Turn these packing instructions into a concise checklist for a warehouse worker. Put carton PK-904 on rack B7, check the blue seal, then record the serial number. Only write the checklist here. Take no external action.", true);
  assert.equal(reply.status, "COMPLETED");
  assert.match(reply.content, /PK-904/i);
  assert.match(reply.content, /B7/i);
  assert.match(reply.content, /blue seal/i);
  assert.match(reply.content, /serial number/i);
  assert.equal(reply.requiresApproval, false);
  assert.equal(await env.withDisposableDb(db => db.pendingAction.count()), 0);
}

async function boardroom() {
  const decision = "Should our dispatch desk try a second label check for one week?";
  await page.goto(base + "/boardroom");
  await button("New decision").click();
  await page.getByLabel("What decision do you need to make?").fill(decision);
  await button("Next").click();
  await page.getByLabel("Option A", { exact: true }).fill("Try a second label check for seven days");
  await page.getByLabel("Option B", { exact: true }).fill("Keep the current single check");
  const facts = {
    numbers: "100 parcels a week, 5 wrong labels last week, 2 staff",
    deadline: "Choose before the next shift",
    worstLoss: "Up to 30 minutes extra work a day, no new spending",
    success: "At most one wrong label in 100 parcels with no missed pickups",
    unknowns: "How many minutes the second check takes",
  };
  for (const [id, value] of Object.entries(facts)) await page.locator("#fact-" + id).fill(value);
  await button("Next").click();
  await page.getByRole("radio", { name: /Quick council/ }).check();
  const since = calls.length;
  const response = page.waitForResponse(r => r.url().endsWith(api + "/boardroom") && r.request().method() === "POST", { timeout: 310000 });
  await button("Start the council").click();
  const result = await response;
  const { session } = await result.json();
  console.log("Boardroom", result.status(), session?.status, session?.aiCalls, session?.errorMessage, session?.verdict?.recommendation, session?.verdict?.test);
  assert.equal(session?.status, "DONE");
  assert.ok(successfulCalls(since) >= 2);
  assert.equal(calls.length - since, session.aiCalls);
  assert.equal(session.decision, decision);
  assert.ok(session.verdict.recommendation && session.verdict.test.action && session.verdict.test.metric);
  await page.getByRole("heading", { name: "Verdict" }).waitFor();
  await page.reload();
  await page.getByRole("button", { name: /Should our dispatch desk/ }).click();
  await page.getByRole("heading", { name: "Your 7-day test" }).waitFor();
  const report = await page.getByRole("region", { name: "Boardroom session" }).innerText();
  assert.ok(report.includes(session.verdict.test.action));
  assert.ok(report.includes(session.verdict.test.metric));
}

async function inspectRuns() {
  const records = await env.withDisposableDb(async db => ({
    runs: await db.agentRun.findMany({ select: { model: true, tokenUsage: true, status: true }, orderBy: { createdAt: "asc" } }),
    tools: await db.toolExecution.groupBy({ by: ["toolKey","status"], _count: { _all: true } }),
    pending: await db.pendingAction.count(),
  }));
  console.log("Audit", JSON.stringify(records));
  assert.ok(records.runs.filter(r => r.status === "COMPLETED").length >= 6);
  assert.ok(records.runs.some(r => r.status === "NEEDS_INFORMATION"));
  assert.ok(records.runs.every(r => r.status !== "COMPLETED" || (r.model && r.tokenUsage > 0)));
  assert.ok(records.tools.some(t => t.toolKey === "second_brain.search" && t.status === "COMPLETED" && t._count._all >= 3));
  assert.equal(records.pending, 0);
}

try {
  const { invoice, memberChecks } = await import("./lib/worker-billing.mjs");
  browser = await chromium.launch({ channel: "chrome", timeout: 140000, args: ["--disable-gpu", "--disable-webgl"] });
  page = await session();
  await page.goto("/login?next=" + encodeURIComponent(base + "/setup"));
  await env.signInThroughForm(page, "consultant");
  await page.waitForURL("**/setup");
  assert.equal((await read(providers)).connections.length, 0);
  console.log("PASS Login with no preconfigured provider");
  key = await readKey();
  if (!/^(?:AQ\.|AIza)[A-Za-z0-9_-]{22,100}$/.test(key)) throw Error("Expected Gemini key");
  const explicit = process.argv.find(arg => arg.startsWith("--model="))?.slice(8);
  const initial = await check(explicit ? "guided model choice" : "guided automatic setup", () => wizard(explicit));
  if (!initial && !calls.some(c => [401,403,429].includes(c.status))) {
    await check("guided manual recovery", () => wizard("gemini-3.1-flash-lite"));
  }
  if (workforce && await active()) {
    key = "";
    const { walkWorkforce } = await import("./lib/live-workforce.mjs");
    await walkWorkforce({ base, api, page, read, button, calls, env });
  } else if (await active()) {
    await check("member cannot initialize an empty team", emptyTeamAsMember);
    await check("ordinary Chat checklist", ordinaryChat);
    await check("Boardroom decision and saved seven-day plan", boardroom);
  }
  if (!await active()) {
    console.log("BLOCKED no working model. No substitute responses.");
    process.exitCode = 1;
  } else if (!additional && !workforce) {
    await check("invalid model and unchanged default", rejectInvalid);
    await check("stockroom and Runs", () => finance(false));
    await check("Chat handover", draft);
    await check("restart and revision", restart);
    await check("Second Brain and cited Chat answer", note);
    await check("home command and keyboard restore", homeCommand);
    await check("missing evidence", missingNote);
    const current = (await active())?.models?.[0].modelId;
    const next = current === "gemini-3.1-flash-lite" ? "gemini-3.5-flash-lite" : "gemini-3.1-flash-lite";
    await check("guided explicit model " + next, () => wizard(next));
    await check("nine cases of eight", () => finance(true));
    await check("worker history and tool records", inspectRuns);
  }
  key = "";
  if (!additional && !workforce) {
    await check("member permissions", () => memberChecks({ base, env, session }));
    await check("invoice and QR persistence", () => invoice(page, {
      base, button: (tab, name) => button(name, tab), json: (_tab, path) => read(api + path),
    }));
  }
  console.log("Browser errors", errors.length, "Google responses", calls.length);
  console.log("Response counts", Object.fromEntries([...new Set(calls.map(c => c.status))].map(status => [status, calls.filter(c => c.status === status).length])));
  assert.equal(errors.length, 0);
} finally {
  key = "";
  try {
    if (page) {
      for (const conn of (await read(providers)).connections) {
        if (conn.providerType === "GEMINI") await write(providers + "/" + conn.id, undefined, "DELETE");
      }
      const count = await env.withDisposableDb(db => db.lLMProviderConnection.count());
      console.log("Saved provider rows after cleanup", count);
      assert.equal(count, 0);
    }
  } finally {
    await browser?.close().catch(() => {});
    await env.stop();
    console.log("Removed disposable server and workspace");
  }
}
