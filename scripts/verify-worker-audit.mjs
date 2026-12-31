import { invoice as checkInvoice, memberChecks as checkMember } from "./lib/worker-billing.mjs";
// NEXUS_DEMO_STANDALONE=1 node --import tsx scripts/verify-worker-audit.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { startDemo } from "./lib/synthetic-demo.mjs";
import { verifySpecialist } from "./lib/specialist-workflow.mjs";

process.env.NEXUS_DEMO_STANDALONE = "1";
const env = await startDemo({ publicEntry: true, syntheticGemini: true });
const base = "/app/w/demo-consultancy";
const api = "/api/workspaces/demo-consultancy";
let browser;
const errors = [];
const button = (page, name) => page.getByRole("button", { name, exact: true });
async function session(options = {}) {
  const context = await browser.newContext({ baseURL: env.origin, serviceWorkers: "block", reducedMotion: "reduce", ...options });
  await context.route("**/*", route => new URL(route.request().url()).origin === env.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  page.on("pageerror", e => errors.push(e.message.slice(0, 120)));
  return page;
}
async function json(page, path) {
  const response = await page.request.get(api + path, { headers: { origin: env.origin } });
  assert.ok(response.ok(), path + " HTTP " + response.status());
  return response.json();
}
async function entry() {
  for (const delayed of [false, true]) {
    const page = await session({ javaScriptEnabled: delayed });
    const submissions = [];
    page.on("request", req => {
      if (req.isNavigationRequest() && /[?&](email|password|confirm)=/.test(req.url())) submissions.push(req.method());
    });
    for (const route of ["/login", "/signup", "/forgot-password?oobCode=synthetic"]) {
      const gate = Promise.withResolvers();
      if (delayed) await page.route("**/_next/static/**/*.js*", async r => { await gate.promise; await r.continue(); });
      try {
        await page.goto(route, { waitUntil: "commit" });
        const form = page.locator("form").first();
        await form.waitFor();
        assert.equal(await form.getAttribute("method"), "post");
        const submit = form.locator('button[type="submit"]');
        assert.ok(await submit.isDisabled());
        for (const input of await form.locator("input").all()) {
          await input.fill((await input.getAttribute("name")) === "email" ? "worker@example.test" : "SyntheticTest42!");
        }
        await form.locator('input[name="password"]').press("Enter");
        assert.equal(submissions.length, 0);
        assert.equal(new URL(page.url()).pathname, route.split("?")[0]);
        gate.resolve();
        if (delayed) await form.locator('button[type="submit"]:enabled').waitFor();
      } finally {
        gate.resolve();
        if (delayed) await page.unroute("**/_next/static/**/*.js*");
      }
    }
    await page.context().close();
    console.log("PASS Account forms with JavaScript " + (delayed ? "delayed" : "disabled"));
  }
}
async function chatChecks(page) {
  await page.goto(base + "/chat");
  const input = page.getByRole("textbox", { name: "Message NEXUS" });
  const start = Promise.withResolvers();
  const fail = Promise.withResolvers();
  const calls = [];
  const file = { name: "stock.txt", content: "Nine cases of eight" };
  const fixture = { status: "COMPLETED", content: "No approval is required.\n\n~~~txt\nsample\n~~~".replaceAll("~~~", String.fromCharCode(96).repeat(3)), requiresApproval: false, artifacts: [file, { name: "outside", url: "https://example.test/private" }] };
  await page.route("**/api/nexus/command", async route => {
    calls.push(route.request().postDataJSON().message);
    if (calls.length === 1) {
      start.resolve();
      await fail.promise;
      return route.fulfill({ status: 503, json: { error: "Test failure" } });
    }
    const result = calls.length === 2 ? fixture : calls.length === 3
      ? { content: "Check the draft", requiresApproval: true }
      : { content: "Opening Today", navigationRoute: base + "/today", status: "COMPLETED" };
    return route.fulfill({ json: { conversationId: "synthetic", result } });
  });
  await page.route("**/api/nexus/conversations/synthetic", route => route.fulfill({ json: { conversation: { id: "synthetic",
    messages: [{ id: "restored", role: "NEXUS", content: "Reopened reply", structuredData: JSON.stringify({ ...fixture, navigationRoute: base + "/today" }) }] } } }));
  await page.getByText(/enabled workspace memory, and data from files and connected tools/).waitFor();
  await input.fill("入力中");
  await input.dispatchEvent("keydown", { key: "Enter", isComposing: true, bubbles: true });
  await delay(150);
  assert.equal(calls.length, 0);
  await input.fill("First message");
  await input.press("Enter");
  await Promise.race([start.promise, delay(10000, undefined, { ref: false }).then(() => { throw Error("No command request received"); })]);
  await input.fill("Keep this new draft");
  fail.resolve();
  await button(page, "Retry failed message").click();
  await button(page, "Download stock.txt").waitFor();
  assert.equal(await input.inputValue(), "Keep this new draft");
  assert.deepEqual(calls, ["First message", "First message"]);
  assert.equal(await page.getByText("Download outside").count(), 0);
  assert.equal(await page.getByText("Review in Approvals").count(), 0);
  const downloaded = page.waitForEvent("download");
  await button(page, "Download stock.txt").click();
  const download = await downloaded;
  assert.equal(download.suggestedFilename(), file.name);
  const { text } = await import("node:stream/consumers");
  assert.equal(await text(await download.createReadStream()), file.content);
  const saved = page.waitForResponse(res => res.url().endsWith("/execution-lab/files"));
  await button(page, "Save to Files").click();
  assert.equal((await saved).status(), 501);
  await page.getByText(/Couldn’t save/).waitFor();
  assert.equal(await button(page, "Saved").count(), 0);
  const files = "**/execution-lab/files";
  await page.route(files, route => route.fulfill({ status: 200, json: {} }), { times: 1 });
  await button(page, "Save to Files").click();
  await page.getByText(/file write was not confirmed/).waitFor();
  assert.equal(await button(page, "Saved").count(), 0);
  await page.route(files, route => route.fulfill({ status: 200, json: { success: true } }), { times: 1 });
  await button(page, "Save to Files").click();
  await button(page, "Saved").waitFor();
  assert.equal(await page.getByText(/Couldn’t save/).count(), 0);
  await input.press("Enter");
  await page.getByText("Review in Approvals").waitFor();
  await button(page, "New chat").click();
  assert.equal(await page.getByText("Review in Approvals").count(), 0);
  await input.fill("Open Today");
  await input.press("Enter");
  await page.waitForURL("**/today");
  await page.goto(base + "/chat");
  await page.getByText("Reopened reply").waitFor();
  await button(page, "Download stock.txt").waitFor();
  assert.ok(await page.locator('a[href="' + base + '/today"]').count());
  assert.equal(await page.getByText("Review in Approvals").count(), 0);
  await page.unroute("**/api/nexus/command");
  console.log("PASS Chat privacy notice, drafts, retry, IME, approval, navigation, reopened artifacts, real 501 and synthetic file receipts");
}

async function shopping(page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + "/shopping");
  await page.getByLabel("Item to buy").fill("Stock labels");
  await page.getByLabel("Item to buy").press("Enter");
  await button(page, "Tick off Stock labels").click();
  await button(page, "Put Stock labels back on the list").waitFor();
  await page.reload();
  await button(page, "Put Stock labels back on the list").waitFor();
  await button(page, "Remove Stock labels").click();
  await button(page, "Remove Stock labels").waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 1280, height: 880 });
  await page.goto(base + "/second-brain");
  await button(page, "Add Note").click();
  await page.getByPlaceholder("e.g. Q4 Strategy Guidelines").fill("Inventory round");
  await page.getByPlaceholder("Write or paste your markdown note...").fill("Counted nine cases of eight.");
  const saved = page.waitForResponse(res => res.url().endsWith("/second-brain") && res.request().method() === "POST");
  await button(page, "Save note").click();
  assert.ok((await saved).ok(), "Note saved");
  await button(page, "Save note").waitFor({ state: "hidden" });
  await page.reload();
  await page.getByText(/Inventory round/).first().waitFor();
  await button(page, "View passages").first().click();
  await page.getByText(/Counted nine cases of eight/).first().waitFor();
  console.log("PASS Shopping on a 390 px phone and reopening a saved note");
}

async function wizard(page) {
  // Mock this context's clipboard only. Never touch the system clipboard.
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", {
    value: { readText: async () => "AQ.fixture" + "X".repeat(43) },
  }));
  await page.goto(base + "/setup");
  await page.getByRole("button", { name: /Google Gemini/ }).first().click();
  await button(page, "I have my key").click();
  const field = page.getByLabel("Your Google Gemini key");
  await field.fill("");
  await field.pressSequentially("AQ.fixturereject" + "Y".repeat(37));
  await field.press("Tab");
  assert.ok(await button(page, "Show password").evaluate(el => el === document.activeElement));
  await page.keyboard.press("Space");
  assert.equal(await field.getAttribute("type"), "text");
  const submit = async () => {
    const res = page.waitForResponse(r => r.url().endsWith("/ai/providers") && r.request().method() === "POST");
    await button(page, "Test my key").click();
    return (await res).status();
  };
  assert.ok((await submit()) >= 400);
  assert.equal((await json(page, "/ai/providers")).connections.length, 0);
  await button(page, "Paste my key").click();
  assert.equal(await submit(), 200);
  await page.getByText(/Your AI is connected/).first().waitFor();
  const connections = (await json(page, "/ai/providers")).connections;
  assert.equal(connections.length, 1);
  assert.ok(connections[0].isDefault && connections[0].status === "CONNECTED");
  await page.goto(base + "/setup");
  await page.getByRole("button", { name: /Google Gemini/ }).first().click();
  await button(page, "I have my key").click();
  await field.fill("AQ.fixturereject" + "Y".repeat(37));
  assert.ok((await submit()) >= 400);
  assert.deepEqual((await json(page, "/ai/providers")).connections, connections);
  console.log("PASS Setup typing, keyboard reveal, selected model failure, paste, saved default and rejected reconnect with synthetic Gemini");
}

async function runs(page) {
  const { deployments } = await json(page, "/workforce");
  const finance = deployments.find(d => d.agentKey === "finance");
  assert.ok(finance);
  await page.goto(base + "/workforce/catalogue");
  await page.getByRole("searchbox", { name: "Search all agents" }).fill("finance");
  await page.locator('a[href$="deploymentId=' + finance.id + '"]').click();
  await page.waitForURL("**/workforce?deploymentId=" + finance.id);
  assert.equal(await page.getByLabel("Choose an agent").inputValue(), finance.id);
  const task = page.getByLabel("Custom task", { exact: true });
  await task.fill("x".repeat(2005));
  assert.equal((await task.inputValue()).length, 2000);
  assert.equal(await page.locator("#task-remaining").innerText(), "0 characters remaining");
  await button(page, "Workflows").click();
  const workflow = page.locator("#workflow-prompt");
  assert.equal(await workflow.getAttribute("maxlength"), "2000");
  await workflow.fill("new");
  assert.equal(await page.locator("#workflow-remaining").innerText(), "1997 characters remaining");
  await button(page, "Testing").click();
  console.log("PASS Catalogue deployment targeting and both task limits");
  const endpoint = "/deployments/" + finance.id;
  const run = async prompt => {
    await task.fill(prompt);
    const received = page.waitForResponse(res => res.url().endsWith(endpoint + "/test"));
    await button(page, "Run").click();
    const response = await received;
    assert.equal(response.status(), 200);
    return response.json();
  };
  const reply = await run("Calculate 9*8 for our stock check");
  assert.equal(reply.status, "COMPLETED", reply.summary);
  assert.match(reply.content, /72 units/);
  const history = async () => (await json(page, endpoint + "/runs")).runs;
  const completed = (await history())[0];
  assert.equal(completed.status, "COMPLETED");
  assert.ok(completed.tools.some(tool => tool.toolKey === "calculator" && tool.status === "COMPLETED" && tool.agentRunId === completed.id));
  for (const status of ["NEEDS_INFORMATION", "REQUIRES_CONNECTOR", "PREPARED_ACTION", "CAPABILITY_MISMATCH"]) {
    const result = await run("status fixture " + status);
    assert.equal(result.status, status);
    assert.equal(result.success, false);
    assert.equal((await history())[0].status, status);
  }
  console.log("PASS Real calculator, signed model continuation and tool ID in Runs, plus four incomplete task states");
  await page.goto(base);
  const welcome = page.getByRole("dialog", { name: "Welcome to NEXUS" });
  await page.getByRole("textbox", { name: "Your instruction to NEXUS" }).waitFor();
  if (await welcome.isVisible()) await button(welcome, "Close").click();
  await page.getByRole("textbox", { name: "Your instruction to NEXUS" }).fill("Finance stock total WAIT_FOR_STOP");
  await button(page, "Send instruction").click();
  const waitRun = async status => {
    for (let i = 0; i < 50; ++i) {
      const latest = (await history())[0];
      if (latest?.status === status && latest.input.includes("WAIT_FOR_STOP")) return latest;
      await delay(200);
    }
    const latest = (await history())[0];
    throw Error("Expected " + status + " but latest run is " + latest.status + " for " + latest.input);
  };
  const active = await waitRun("RUNNING");
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: /Stop Execution|Stop \/ Cancel Execution|^Cancel$/i }).filter({ visible: true }).first().click({timeout: 10000});
  assert.equal((await waitRun("CANCELLED")).id, active.id);
  console.log("PASS Cancel button stopped the slow in-process model call and persisted CANCELLED");
}
async function invoice(page) { await checkInvoice(page, { base, button, json }); }
async function review(page) {
  const stale = await env.withDisposableDb(db => db.pendingAction.create({ data: {
    workspaceId: "demo-consultancy", requestedByUserId: "demo-consultant",
    decidedByUserId: "demo-consultant", decidedAt: new Date(Date.now() - 11 * 60000),
    connectionId: "fixture", connectorKey: "fixture", toolKey: "fixture.check",
    toolName: "Warehouse transfer", summary: "Check the local transfer receipt",
    inputJson: "{}", status: "EXECUTING", expiresAt: new Date(Date.now() + 60000),
  } }));
  await page.goto(base + "/approvals");
  await page.getByRole("heading", { name: /Check with provider.*Warehouse transfer/ }).waitFor();
  const decided = page.waitForResponse(res => res.url().endsWith("/approvals/" + stale.id));
  await button(page, "Confirm completed").click();
  assert.equal((await (await decided).json()).action.status, "EXECUTED");
  await page.reload();
  await page.getByText("Check the local transfer receipt").first().waitFor();
  assert.equal(await button(page, "Confirm completed").count(), 0);
  console.log("PASS Interrupted approval recovered through owner review with no live connector");
}
async function customerWork(page) {
  const { deployments } = await json(page, "/workforce");
  assert.ok(deployments.some(d => d.agentKey === "general" || d.agentKey === "customer_reply_helper"));
  await page.setViewportSize({ width: 1280, height: 880 });
  await page.goto(base + "/customers");
  await page.getByRole("heading", { name: "Customer work", exact: true }).waitFor();
  const capture = async (name) => {
    if (process.env.NEXUS_TEST_SCREENSHOTS)
      await page.screenshot({ path: path.join(process.env.NEXUS_TEST_SCREENSHOTS, name + ".png"), animations: "disabled" });
  };
  const task = page.getByLabel("Worker task");
  assert.equal(await task.locator("option").count(), 20);
  const create = async (key, notes) => {
    await task.selectOption(key);
    await page.getByLabel("Customer or project").fill("Synthetic buyer");
    await page.getByLabel(/Email or \+phone/).fill("buyer@example.test");
    await page.getByLabel("Notes or transcript").fill(notes);
    await button(page, "Add task").click();
    const card = page.locator("article").filter({ hasText: notes });
    await card.waitFor();
    return card;
  };
  const cash = await create("cash", "Check the next quarter");
  await cash.getByLabel("Opening cash (SGD)").fill("130");
  await cash.getByLabel("Weekly costs (SGD)").fill("10");
  await button(cash, "Calculate 13 weeks").click();
  await cash.getByText(/13-week scenario in SGD/).waitFor();
  await capture("customer-forecast");
  await cash.getByText("Change due date or record a decision").click();
  await cash.getByLabel("Decision or outcome").fill("Review the budget on Tuesday");
  await button(cash, "Save decision and close").click();
  await cash.waitFor({ state: "detached" });
  await page.reload();
  await button(page, "Decisions").click();
  await page.getByText("Review the budget on Tuesday").waitFor();
  await page.getByLabel("Search work").fill("budget");
  await button(page, "Find").click();
  await page.getByRole("button", { name: "Decisions · 1" }).waitFor();
  await button(page, "Open").click();
  const reply = await create("followup", "Check the agreed next step");
  const preparing = page.waitForResponse(r => r.url().endsWith("/customer-work") && r.request().method() === "POST");
  await button(reply, "Prepare draft").click();
  const prepared = await preparing;
  if (!prepared.ok()) throw Error("Draft preparation failed " + prepared.status() + " " + (await prepared.text()).slice(0, 160));
  await reply.getByLabel("Review draft").waitFor();
  assert.match(await reply.getByLabel("Review draft").inputValue(), /Tuesday/);
  await capture("customer-work");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await reply.getByLabel("Review draft").waitFor();
  await reply.scrollIntoViewIfNeeded();
  await capture("customer-phone");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
  await page.setViewportSize({ width: 1280, height: 880 });
  await page.goto(base + "/today");
  await page.getByRole("link", { name: /task needs attention/ }).click();
  await reply.getByLabel("Review draft").waitFor();
  console.log("PASS Assignment, forecast, close, search, same-customer memory, AI draft, phone reload and Today link");
}
async function memberChecks() { await checkMember({ base, env, session }); }
async function specialist(page) {
  await verifySpecialist({ page, env, base, api });
}
try {
  browser = await chromium.launch({ ...(process.env.NEXUS_BROWSER_PATH ? { executablePath: process.env.NEXUS_BROWSER_PATH } : { channel: "chrome" }), args: ["--disable-gpu", "--disable-webgl"] });
  const only = process.argv.slice(2);
  const check = async (fn, page) => {
    if (only.length && !only.includes(fn.name)) return;
    console.log("Checking", fn.name);
    try { await fn(page); }
    catch (error) {
      console.error("FAILED", fn.name, error.message.slice(0, 600), error.stack.split("\n").filter(s => s.includes(".mjs:")).at(0));
      process.exitCode = 1;
    }
  };
  await check(entry);
  const page = await session();
  await page.goto("/login?next=" + encodeURIComponent(base + "/shopping"));
  await env.withDisposableDb(async db => {
    await db.$executeRawUnsafe("CREATE TRIGGER stop_workspace BEFORE INSERT ON Workspace WHEN NEW.type = 'PERSONAL' BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END");
    try {
      const res = await env.signInThroughForm(page, "consultant", true);
      assert.equal(res.status(), 503);
      assert.equal(await res.headerValue("set-cookie"), null);
      console.log("PASS Failed workspace initialization returns HTTP 503 without a session");
    } finally {
      await db.$executeRawUnsafe("DROP TRIGGER stop_workspace");
    }
  });
  await env.signInThroughForm(page, "consultant");
  await page.waitForURL("**/shopping");
  console.log("PASS Signed in through the worker login form");
  await check(shopping, page);
  await check(chatChecks, page);
  await check(wizard, page);
  await check(runs, page);
  await check(customerWork, page);
  if (only.includes("specialist")) await check(specialist, page);
  await check(memberChecks);
  await check(invoice, page);
  await check(review, page);
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await env.stop();
}
