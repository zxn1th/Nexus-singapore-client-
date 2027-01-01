// Uses only a disposable local installation, synthetic fixtures and Chrome.
// Do not print Playwright exceptions: navigation errors can include a private link.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { buffer } from "node:stream/consumers";
import { inflateRawSync } from "node:zlib";
import path from "node:path";
import { chromium } from "playwright";
import { startDemo } from "./lib/synthetic-demo.mjs";

let step = "start disposable demo";
function check(label) {
  step = label;
  console.log("Checking", label);
}

// Inspect the small, known local-header ZIP format emitted by lib/nexus/office/ooxml.
// No files from the downloaded pack are unpacked to the filesystem.
function unpack(bytes) {
  const files = new Map();
  let offset = 0;
  while (bytes.readUInt32LE(offset) === 0x04034b50) {
    assert.equal(bytes.readUInt16LE(offset + 8), 8);
    const length = bytes.readUInt32LE(offset + 18);
    const nameStart = offset + 30;
    const nameEnd = nameStart + bytes.readUInt16LE(offset + 26);
    const path = bytes.toString("utf8", nameStart, nameEnd);
    const start = nameEnd + bytes.readUInt16LE(offset + 28);
    const entry = inflateRawSync(bytes.subarray(start, start + length), {maxOutputLength: 2_000_000});
    files.set(path, entry.toString("utf8"));
    offset = start + length;
  }
  return files;
}

async function session(browser, origin, width) {
  const ctx = await browser.newContext({
    baseURL: origin, viewport: { width, height: 920 }, acceptDownloads: true, serviceWorkers: "block",
  });
  // The first development request compiles signed-in routes on demand.
  ctx.setDefaultTimeout(process.env.NEXUS_DEMO_STANDALONE === "1" ? 90000 : 180000);
  // Next's development socket carries both binary React data used by hydration
  // and text messages that can reload the portal during an upload.
  const devSocketOrigin = origin.replace(/^http/, "ws");
  await ctx.routeWebSocket(() => true, socket => {
    const url = new URL(socket.url());
    if (process.env.NEXUS_DEMO_STANDALONE === "1" ||
        url.origin !== devSocketOrigin || url.pathname !== "/_next/hmr") return;
    socket.connectToServer().onMessage(message => {
      if (typeof message !== "string") socket.send(message);
    });
  });
  // No real provider, font or analytics requests from the demo browser.
  await ctx.route("**/*", route =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const page = await ctx.newPage();
  page.on("response", response => {
    if (response.status() < 400) return;
    const {pathname} = new URL(response.url());
    // Print only route categories. A URL may identify a case or carry a private value.
    const route = pathname.startsWith("/api/intake") ? "intake" :
      pathname.startsWith("/api/workspaces") ? "workspace" :
      pathname.startsWith("/api/") ? "account" : "page";
    console.warn("Browser response", route, response.status());
  });
  return page;
}

const exact = name => ({name, exact: true});
const button = (page, name) => page.getByRole("button", exact(name));
const click = (page, name) => button(page, name).click();
const text = (page, value) => page.getByText(value, {exact:true}).first().waitFor();
const noOverflow = async page => assert.ok(await page.evaluate(() =>
  document.documentElement.scrollWidth <= window.innerWidth + 1));

// Optional layout checks use synthetic cases only, outside the repository.
async function snapshot(page, name) {
  const directory = process.env.NEXUS_TEST_SCREENSHOTS;
  if (!directory) return;
  assert.ok(path.isAbsolute(directory));
  assert.equal(new URL(page.url()).hash, "");
  assert.equal(await page.getByRole("dialog").count(), 0);
  await page.screenshot({path:path.join(directory, name + ".png"), animations:"disabled", fullPage:true});
}

async function downloadBytes(page, name) {
  const [download] = await Promise.all([
    page.waitForEvent("download"), page.getByRole("link", exact(name)).click(),
  ]);
  assert.equal(await download.failure(), null);
  const bytes = await buffer(await download.createReadStream());
  await download.delete();
  return bytes;
}

async function upload(portal, item, sample, duplicate = false) {
  check("upload " + item + (duplicate ? " twice" : ""));
  await portal.getByLabel(item + " sample", {exact:true}).selectOption(sample);
  const [response] = await Promise.all([
    portal.waitForResponse(res => new URL(res.url()).pathname === "/api/intake/upload"),
    click(portal, "Upload " + item),
  ]);
  assert.ok(response.ok(), "Unexpected upload response " + response.status());
  assert.equal((await response.json()).duplicate, duplicate);
  await portal.locator("section").filter({has: portal.getByRole("heading", exact(item))})
    .getByRole("status").filter({hasText: duplicate ? /Already received/ : /Received for review/}).waitFor();
}

async function journey(browser, env) {
  const staff = await session(browser, env.origin, 375);
  const portal = await session(browser, env.origin, 390);
  const home = "/app/w/demo-consultancy/immigration";
  check("clean sign-in and initial empty case list");
  await staff.goto("/demo");
  await noOverflow(staff);
  await click(staff, "Sign in to synthetic demo");
  await staff.waitForURL(env.origin + home);
  await text(staff, "No cases assigned yet");
  await noOverflow(staff);
  await staff.setViewportSize({width:1366, height:920});
  await noOverflow(staff);
  await snapshot(staff,"dashboard");
  check("create individual EP case and confirm requirements");
  await button(staff,"New case").focus();
  await staff.keyboard.press("Enter");
  const dialog = staff.getByRole("dialog");
  await dialog.getByLabel("Applicant name").fill("Sam Tan");
  await dialog.getByLabel("Case reference").fill("DEMO-001");
  await dialog.getByLabel("Include family members").check();
  assert.ok(await button(dialog, "Create case").isDisabled());
  await dialog.getByLabel("Include family members").uncheck();
  await click(dialog, "Create case");
  await staff.waitForURL(url => url.pathname.startsWith(home + "/"));
  await text(staff, "Checklist pending");
  const caseUrl = staff.url();
  assert.ok(caseUrl.startsWith(env.origin + home + "/"));
  assert.equal(await button(staff,"Create upload link").count(), 0);
  await click(staff, "Confirm checklist");
  await text(staff, "0/3");
  assert.equal(await staff.getByText("Missing", {exact:true}).count(), 3);
  await staff.setViewportSize({width: 375, height: 800});
  await noOverflow(staff);
  await snapshot(staff,"mobile-case");
  await staff.setViewportSize({width: 1366, height: 920});

  check("grant exchange and isolated applicant session");
  await click(staff, "Create upload link");
  const link = await dialog.getByLabel("Upload link").inputValue();
  assert.equal(new URL(link).origin, env.origin);
  assert.ok(new URL(link).hash);
  await click(dialog, "Done");
  await portal.goto(link);
  await portal.getByLabel("Passport sample").waitFor();
  assert.equal(new URL(portal.url()).hash, "");
  await portal.reload();
  await portal.getByLabel("Passport sample").waitFor();
  await noOverflow(portal);
  await snapshot(portal,"mobile-upload");
  assert.equal((await portal.request.get("/api/me")).status(), 401);

  await upload(portal, "Automatic matching", "passport.pdf");
  await upload(portal, "Passport", "passport.pdf", true);
  await upload(portal, "Employment letter", "employment-letter.pdf");
  check("inspect two stored originals");
  await staff.bringToFront();
  await click(staff, "Refresh workspace");
  await text(staff, "1 missing");
  await text(staff, "0/3");
  const originals = new Map();
  for (const label of ["Passport","Employment letter"]) {
    await click(staff, "Preview " + label + " · v1");
    await text(dialog, "Page 1 of " + (label === "Passport" ? "1" : "2"));
    const bytes = await downloadBytes(staff,"Download original");
    assert.ok(bytes.subarray(0,4).equals(Buffer.from("%PDF")));
    originals.set(label, createHash("sha256").update(bytes).digest("hex"));
    await click(dialog, "Close dialog");
  }

  check("preview a payslip-only draft and leave it unapproved");
  await click(staff,"Draft reminder");
  await click(dialog, "Done");
  await text(staff, "Draft");
  const preview = await staff.locator("article p").filter({hasText: /payslip/i}).first().innerText();
  assert.ok(preview.includes("{{upload_link}}"));
  assert.ok(!/passport|employment letter/i.test(preview));
  await upload(portal, "Payslip", "payslip.pdf");
  check("cancel stale draft and inspect both source pages");
  await click(staff, "Refresh workspace");
  await text(staff,"Cancelled");
  assert.ok(await button(staff, "Prepare review pack draft").isDisabled());
  await click(staff,"Show discrepancies");
  await snapshot(staff,"findings");
  for (const [label, amount, page] of [["Employment letter","6,500",2], ["Payslip","6,000",1]]) {
    const citation = staff.getByRole("button").filter({hasText: label + " · v1"}).filter({hasText: "Page " + page});
    assert.ok((await citation.innerText()).includes(amount));
    const amountLine = "Amount: SGD " + amount + ".00";
    assert.equal(await citation.getByText(amountLine, {exact:true}).filter({visible:true}).count(), 1);
    await citation.click();
    await dialog.locator("pre").filter({hasText: amount}).waitFor();
    assert.equal(await dialog.getByText(amountLine, {exact:true}).filter({visible:true}).count(), 1);
    await click(dialog,"Close dialog");
  }

  await upload(portal, "Payslip", "corrected-payslip.pdf");
  check("preserve original, resolve discrepancy, verify exact versions");
  await click(staff, "Refresh workspace");
  await click(staff,"Documents");
  await click(staff,"Preview Payslip · v2");
  await dialog.locator("pre").filter({hasText:"6,500"}).waitFor();
  await click(dialog, "Close dialog");
  await staff.getByText("Earlier versions (1)").click();
  await staff.getByRole("button", {name:/^Payslip · v1/}).waitFor();
  await click(staff,"Show discrepancies");
  await click(staff,"Resolve finding");
  await dialog.getByLabel("Resolution reason").fill("Corrected payslip v2 page 1 agrees with the employment letter v1 page 2 for the same month and basis.");
  await click(dialog,"Record resolution");
  await text(staff,"Resolved");
  await click(staff,"Documents");
  let verified = 0;
  for (const label of ["Passport","Employment letter","Payslip"]) {
    await click(staff,"Verify " + label);
    await text(staff, ++verified + "/3");
  }
  await text(staff, "Ready for review");
  await snapshot(staff,"ready");

  check("ready queue contains one case, downloadable pack includes traceable sources");
  await staff.getByRole("link", exact("Home")).click();
  await staff.getByRole("button",{name:/Ready for review\s*1/}).click();
  const row = staff.getByRole("link").filter({hasText:"DEMO-001"});
  await row.first().waitFor();
  assert.equal(await row.count(),1);
  await row.click();
  await click(staff,"Prepare review pack draft");
  assert.equal(await staff.getByRole("link", exact("Download review pack")).count(), 0);
  const current = await staff.request.get(`/api/workspaces/demo-consultancy/immigration?caseId=${new URL(staff.url()).pathname.split("/").at(-1)}`);
  const currentData = await current.json();
  const beforeApproval = await staff.request.get(`/api/workspaces/demo-consultancy/immigration/packs/${currentData.selected.draftPackId}`);
  assert.equal(beforeApproval.status(), 409);
  await click(staff, "Approve review pack");
  const packPath = await staff.getByRole("link", exact("Download review pack")).getAttribute("href");
  const pack = unpack(await downloadBytes(staff, "Download review pack"));
  assert.ok(pack.get("INDEX.txt").includes("DEMO-001"));
  assert.match(pack.get("cover-letter.txt"), /Sam Tan/);
  assert.ok(pack.get("draft.txt").includes("6500.00"));
  assert.ok(![...pack.values()].some(value => value.includes("/intake#")));
  const evidence = JSON.parse(pack.get("evidence.json"));
  assert.equal(evidence.documents.length,3);
  assert.ok(evidence.resolutions.some(entry => entry.reason));
  for (const doc of evidence.documents) {
    if (originals.has(doc.item)) assert.ok(doc.sha256 === originals.get(doc.item));
  }
  const letter = evidence.documents.find(doc => doc.item === "Employment letter");
  const cited = letter.facts.find(f => f.page === 2 && f.field === "amountCents");
  assert.equal(new URL(cited.citation).origin, env.origin);
  const pageResponse = await staff.request.get(cited.citation);
  assert.ok(pageResponse.ok());
  const source = await pageResponse.json();
  assert.ok(source.page === 2 && source.text.includes("6,500"));
  for (const path of [packPath, cited.citation, letter.original]) {
    assert.ok([401,403,404].includes((await portal.request.get(path)).status()));
  }

  check("restart and recover stored case, document, grant, session and review pack");
  await staff.goto("about:blank");
  await portal.goto("about:blank");
  await env.restart();
  await staff.goto(caseUrl);
  await text(staff,"3/3");
  await staff.getByRole("link", exact("Download review pack")).waitFor();
  assert.ok((await staff.request.get(packPath)).ok());
  assert.ok((await staff.request.get(letter.original)).ok());
  await click(staff, "History");
  await text(staff, "Received Payslip v2 for review.");
  await text(staff, "Resolved a finding with a recorded decision.");
  await staff.getByText(/^Approved the review pack for revision \d+\.$/).waitFor();
  await click(staff, "Documents");
  await portal.goto("/intake");
  await upload(portal,"Passport","different-name.pdf");
  check("replacement invalidates verification, queue and pack");
  await click(staff, "Refresh workspace");
  await button(staff,"Preview Passport · v2").waitFor();
  check("historical match requires consent before restoring the earlier payslip");
  await portal.getByLabel("Payslip sample", {exact:true}).selectOption("payslip.pdf");
  await click(portal, "Upload Payslip");
  await portal.getByText(/matches an earlier version/).waitFor();
  await click(portal, "Restore earlier Payslip");
  await portal.getByText("Earlier version restored for review.").waitFor();
  await click(staff, "Refresh workspace");
  await button(staff,"Preview Payslip · v1").waitFor();
  assert.ok(await button(staff,"Prepare review pack draft").isDisabled());
  assert.ok([403,404,409].includes((await staff.request.get(packPath)).status()));
  await staff.getByRole("link", exact("Home")).click();
  await staff.getByRole("button",{name:/Ready for review\s*0/}).click();
  await text(staff,"No matching cases");
  check("approve a separate valid reminder and confirm one local inbox receipt");
  await click(staff, "New case");
  await dialog.getByLabel("Applicant name").fill("Fictional Review");
  await dialog.getByLabel("Case reference").fill("DEMO-002");
  await dialog.getByLabel("Email address").fill("review@example.test");
  await click(dialog, "Create case");
  await staff.waitForURL(url => url.pathname.startsWith(home + "/"));
  await text(staff, "Checklist pending");
  await click(staff, "Confirm checklist");
  await text(staff,"0/3");
  await click(staff, "Draft reminder");
  await click(dialog, "Done");
  await click(staff, "Edit draft");
  const edited = dialog.getByLabel("Message");
  await edited.fill("Thank you. " + await edited.inputValue());
  await click(dialog, "Save draft");
  await dialog.waitFor({state:"hidden"});
  await text(staff, "Cancelled");
  await button(staff,"Approve for test inbox").focus();
  await staff.keyboard.press("Enter");
  await text(staff, "Delivered to test inbox");
  await staff.reload();
  await click(staff, "Reminders");
  await text(staff, "Delivered to test inbox");
  assert.equal(await staff.getByText("Delivered to test inbox", {exact:true}).count(), 1);
  assert.equal(await button(staff,"Approve for test inbox").count(),0);
  const secondId = new URL(staff.url()).pathname.split("/").at(-1);
  const result = await staff.request.get("/api/workspaces/demo-consultancy/immigration", {
    params: {caseId:secondId},
  });
  assert.ok(result.ok());
  const {selected} = await result.json();
  assert.equal(selected.reference,"DEMO-002");
  assert.equal(selected.reminders.filter(entry => entry.status === "CANCELLED").length,1);
  const inbox = selected.reminders.filter(entry => entry.testInbox);
  assert.equal(inbox.length,1);
  assert.equal(inbox[0].status,"DELIVERED");
  assert.ok(inbox[0].text.startsWith("Thank you.") && !inbox[0].text.includes("/intake#"));
  await click(staff, "History");
  const delivery = "Delivered once to local test inbox. No external message sent.";
  await text(staff, delivery);
  assert.equal(await staff.getByText(delivery, {exact:true}).count(), 1);
  check("guided intake, personalized checklist and assigned-case assistant");
  await staff.getByRole("link", exact("Home")).click();
  await click(staff, "New case");
  await dialog.getByLabel("Applicant name").fill("Sam Tan");
  await dialog.getByLabel("Case reference").fill("DEMO-003");
  await dialog.getByLabel("Email address").fill("sam@example.test");
  await click(dialog, "Create case");
  await click(staff, "Create questionnaire link");
  const invite = await dialog.getByLabel("Questionnaire link").inputValue();
  await click(dialog, "Done");
  check("switch from the upload to a questionnaire in the same tab");
  await portal.goto(invite);
  await portal.getByLabel("Current employer").fill("Example Studio");
  assert.equal(new URL(portal.url()).hash, "");
  assert.equal(await portal.getByLabel("Passport sample").count(), 0);
  await portal.getByLabel("Job title").fill("Designer");
  await portal.getByLabel(/previous name/).selectOption("yes");
  await portal.getByLabel(/changed employers/).selectOption("no");
  await portal.getByLabel(/need translation/).selectOption("no");
  await noOverflow(portal);
  await click(portal, "Send answers for review");
  await portal.getByText(/Answers received/).waitFor();
  await click(staff, "Refresh workspace");
  await text(staff, "Designer · Example Studio");
  await text(staff, "Name change record");
  await click(staff, "Confirm checklist");
  await text(staff, "0/4");
  await click(staff, "Schedule draft");
  await click(staff, "Cancel schedule");
  await button(staff, "Schedule draft").waitFor();
  await staff.getByRole("link", exact("Home")).click();
  const assistant = staff.getByRole("region", exact("Case assistant"));
  await click(assistant, "Follow up today");
  await assistant.getByRole("link").filter({hasText:"DEMO-003"}).waitFor();
  await assistant.getByLabel("Ask about cases").fill("Which clients have outstanding documents?");
  await click(assistant, "Ask");
  await assistant.getByText(/Payslip, Name change record/).waitFor();
  await snapshot(staff, "assistant");
  await staff.setViewportSize({width:375, height:800});
  await noOverflow(staff);
  await snapshot(staff, "assistant-mobile");

  check("create an automated KSK case and open its initial test inbox message");
  await click(staff, "New case");
  await dialog.getByLabel("Applicant name").fill("Sam Tan");
  await dialog.getByLabel("Case reference").fill("KSK-BROWSER");
  await dialog.getByLabel("Email address").fill("sam@example.test");
  await dialog.getByLabel("Case owner").selectOption("demo-member");
  await dialog.getByLabel("Use automated KSK demo workflow").check();
  await click(dialog, "Create case");
  await staff.waitForURL(url => url.pathname.startsWith(home + "/"));
  await click(staff, "Open test inbox");
  await text(staff, "Draft");
  assert.equal(await staff.getByText("Delivered to test inbox", {exact:true}).count(), 0);
  await snapshot(staff, "ksk-initial-awaiting-approval");
  await click(staff, "Approve for test inbox");
  await text(staff, "Delivered to test inbox");
  await click(staff, "View test inbox upload link");
  const kskLink = await dialog.getByLabel("Upload link").inputValue();
  await click(dialog, "Done");
  await portal.goto(kskLink);
  await upload(portal, "Passport", "passport.pdf");
  await upload(portal, "Employment letter", "profile-letter.pdf");
  await text(portal, "Example Studio");
  await text(portal, "Designer");
  await snapshot(portal, "ksk-evidence-prefill");

  check("draft one due KSK follow-up for the remaining payslip");
  const kskCaseId = new URL(staff.url()).pathname.split("/").at(-1);
  await env.withDisposableDb(db => db.caseWorkflowJob.updateMany({ where: { caseId: kskCaseId, kind: "FOLLOWUP_DUE", status: "PENDING" }, data: { dueAt: new Date(0) } }));
  const followUp = staff.getByText(/^Following up on Payslip\./);
  await followUp.waitFor();
  assert.equal(await staff.getByText("Delivered to test inbox", {exact:true}).count(), 1);
  await snapshot(staff, "ksk-follow-up-awaiting-approval");

  check("confirm only missing KSK answers and review the automatically prepared pack");
  await upload(portal, "Payslip", "corrected-payslip.pdf");
  await portal.getByLabel(/Previous name, if any/).fill("None");
  await portal.getByLabel(/^I confirm that I reviewed/).check();
  await click(portal, "Confirm questionnaire and declaration");
  await text(portal, "Answers and declaration received for consultant review.");
  await click(staff, "Refresh workspace");
  await click(staff, "Documents");
  let kskVerified = 0;
  for (const label of ["Passport", "Employment letter", "Payslip"]) {
    await click(staff, "Verify " + label);
    await text(staff, ++kskVerified + "/3");
  }
  await button(staff, "Approve review pack").waitFor();
  assert.equal(await staff.getByRole("link", exact("Download review pack")).count(), 0);
  await snapshot(staff, "ksk-review-pack-awaiting-approval");
  await click(staff, "Approve review pack");
  const kskPack = unpack(await downloadBytes(staff, "Download review pack"));
  assert.match(kskPack.get("INDEX.txt"), /SYNTHETIC KSK DEMO/);
  const kskEvidence = JSON.parse(kskPack.get("evidence.json")).ksk;
  assert.equal(kskEvidence.client.answers.previousName, "None");
  assert.match(kskEvidence.fields.find(field => field.key === "employer").sources[0].citation, /\?page=1$/);
  await staff.getByText(/^Priya Lim approved revision /).waitFor();
  await click(staff, "History");
  await staff.getByText(/^Approved the review pack for revision /).waitFor();
  await text(staff, "Stopped KSK reminders because all required documents were received.");

  check("sign out");
  await click(staff,"Sign out");
  await staff.waitForURL(url => url.pathname === "/login");
  assert.equal((await staff.request.get("/api/me")).status(),401);
}

async function run() {
  check("start headless browser");
  const executablePath = process.env.NEXUS_BROWSER_PATH;
  const browser = await chromium.launch({
    ...(executablePath ? {executablePath} : {channel:"chrome"}),
    headless:true,
    timeout:90000,
  });
  try {
    check("start disposable demo");
    const env = await startDemo();
    try { await journey(browser,env); } finally { await env.stop(); }
  } finally {
    await browser.close();
  }
}

try {
  await run();
  console.log("PASS · Synthetic browser workflow, original bytes, review pack, isolation, restart and invalidation");
} catch (error) {
  const location = error.stack?.match(/immigration-browser\.mjs:(\d+):/);
  const failedStatus = error.message?.match(/^Unexpected upload response \d+$/)?.[0];
  console.error("Failed at", step, location ? "line " + location[1] : "", failedStatus || error.name);
  process.exitCode = 1;
}
