// Exercise the packaged Mac demo through its real windows. Always use a disposable profile.
import { _electron as electron } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";

const bundle = path.resolve(
  process.argv[2] ?? "dist/singapore/mac/Nexus Singapore Demo.app",
);
const exe = path.join(bundle, "Contents/MacOS", path.basename(bundle, ".app"));
assert.ok(fs.existsSync(exe), "Build the Mac demo first.");
const profile = fs.mkdtempSync(
  path.join(os.tmpdir(), "nexus-synthetic-shell-"),
);
const exact = (name) => ({ name, exact: true });
const click = (page, name) => page.getByRole("button", exact(name)).click();
const text = (page, name) =>
  page.getByText(name, { exact: true }).first().waitFor();
let phase = "open";
function step(value) {
  phase = value;
  console.log("Checking", value);
}
async function screen(application, pathname) {
  const deadline = Date.now() + 150000;
  while (Date.now() < deadline) {
    for (const page of application.windows()) {
      if (new URL(page.url()).pathname === pathname) {
        page.setDefaultTimeout(60000);
        return page;
      }
    }
    if (application.process().exitCode !== null) break;
    await delay(250);
  }
  throw new Error("Window unavailable");
}
async function snapshot(page, name) {
  const directory = process.env.NEXUS_TEST_SCREENSHOTS;
  if (!directory) return;
  assert.ok(path.isAbsolute(directory));
  assert.equal(new URL(page.url()).hash, "");
  assert.equal(await page.getByRole("dialog").count(), 0);
  await page.screenshot({ path: path.join(directory, name + ".png"), animations: "disabled", fullPage: true });
}

async function kskJourney(application, staff) {
  await staff.getByRole("link", exact("Home")).click();
  await click(staff, "New case");
  const dialog = staff.getByRole("dialog");
  await dialog.getByLabel("Use automated KSK demo workflow").check();
  await dialog.getByLabel("Applicant name").fill("Sam Tan");
  await dialog.getByLabel("Case reference").fill("KSK-NATIVE");
  await dialog.getByLabel("Email address").fill("sam@example.test");
  await click(dialog, "Create case");
  await click(staff, "Open test inbox");
  await text(staff, "Draft");
  assert.equal(await staff.getByText("Delivered to test inbox", { exact: true }).count(), 0);
  await snapshot(staff, "native-initial-draft");
  await click(staff, "Approve for test inbox");
  await text(staff, "Delivered to test inbox");
  await click(staff, "View test inbox upload link");
  const windows = new Set(application.windows());
  await dialog.getByRole("link", exact("Open upload page")).click();
  const deadline = Date.now() + 60_000;
  let applicant;
  while (!applicant && Date.now() < deadline) {
    applicant = application.windows().find(window => !windows.has(window) && new URL(window.url()).pathname === "/intake");
    if (!applicant) await delay(200);
  }
  assert.ok(applicant, "The test inbox link should open a separate applicant window.");
  await applicant.getByLabel("Passport sample").waitFor();
  await click(dialog, "Done");
  for (const [item, file] of [["Passport", "passport.pdf"], ["Employment letter", "profile-letter.pdf"]]) {
    await applicant.getByLabel(item + " sample").selectOption(file);
    await click(applicant, "Upload " + item);
    await applicant.locator("section").filter({ has: applicant.getByRole("heading", exact(item)) })
      .getByText("Received for review.", { exact: true }).waitFor();
  }
  await text(applicant, "Example Studio");
  await snapshot(applicant, "native-cited-prefill");
  const caseId = new URL(staff.url()).pathname.split("/").at(-1);
  const db = new DatabaseSync(path.join(profile, "evaluation", "synthetic.db"));
  try {
    const result = db.prepare("UPDATE CaseWorkflowJob SET dueAt = 0 WHERE caseId = ? AND kind = 'FOLLOWUP_DUE' AND status = 'PENDING'").run(caseId);
    assert.equal(Number(result.changes), 1);
  } finally { db.close(); }
  await staff.bringToFront();
  await staff.getByText(/^Following up on Payslip\./).waitFor();
  assert.equal(await staff.getByText("Delivered to test inbox", { exact: true }).count(), 1);
  await snapshot(staff, "native-follow-up-draft");
  await applicant.bringToFront();
  await applicant.getByLabel("Payslip sample").selectOption("corrected-payslip.pdf");
  await click(applicant, "Upload Payslip");
  await applicant.getByLabel(/Previous name, if any/).fill("None");
  await applicant.getByLabel(/^I confirm that I reviewed/).check();
  await click(applicant, "Confirm questionnaire and declaration");
  await text(applicant, "Answers and declaration received for consultant review.");
  await staff.bringToFront();
  await click(staff, "Refresh workspace");
  await text(staff, "Cancelled");
  await click(staff, "Documents");
  for (const label of ["Passport", "Employment letter", "Payslip"]) await click(staff, "Verify " + label);
  await staff.getByRole("button", exact("Approve review pack")).waitFor();
  assert.equal(await staff.getByRole("link", exact("Download review pack")).count(), 0);
  await snapshot(staff, "native-awaiting-consultant-approval");
  await click(staff, "Approve review pack");
  await staff.getByRole("link", exact("Download review pack")).waitFor();
  await snapshot(staff, "native-approved-pack");
}

async function run(first) {
  const app = await electron.launch({
    executablePath: exe,
    args: ["--user-data-dir=" + profile],
    timeout: 120000,
    env: Object.fromEntries(
      Object.entries(process.env).filter(([name]) =>
        ["HOME", "USER", "PATH", "TMPDIR", "SHELL", "LANG"].includes(name),
      ),
    ),
  });
  try {
    assert.equal(
      await app.evaluate(({ app }) => app.getPath("userData")),
      profile,
    );
    const staff = await screen(app, "/app/w/demo-consultancy/immigration");
    await text(staff, "Case overview");
    if (!first) {
      await staff.getByRole("link").filter({ hasText: "DEMO-001" }).click();
      await text(staff, "3/3");
      await staff.getByRole("link", exact("Download review pack")).waitFor();
      await click(staff, "Preview Payslip · v2");
      await staff.locator("dialog pre").filter({ hasText: "6,500" }).waitFor();
      await staff.getByRole("dialog").getByRole("button", exact("Close dialog")).click();
      await staff.getByRole("link", exact("Home")).click();
      await staff.getByRole("link").filter({ hasText: "KSK-NATIVE" }).click();
      await staff.getByRole("link", exact("Download review pack")).waitFor();
      return;
    }
    step("auto-login, new case and checklist");
    await text(staff, "No cases assigned yet");
    await click(staff, "New case");
    await click(staff, "Create case");
    await click(staff, "Confirm checklist");
    await text(staff, "0/3");
    step("separate applicant window");
    await click(staff, "Create upload link");
    const dialog = staff.getByRole("dialog");
    await dialog.getByRole("link", exact("Open upload page")).click();
    const applicant = await screen(app, "/intake");
    await applicant.getByLabel("Passport sample").waitFor();
    assert.equal(new URL(applicant.url()).hash, "");
    assert.equal(
      await app.evaluate(async ({ BrowserWindow }) => {
        const intake = BrowserWindow.getAllWindows().find(
          (win) => new URL(win.webContents.getURL()).pathname === "/intake",
        );
        return (
          await intake.webContents.session.cookies.get({
            name: "nexus_session",
          })
        ).length;
      }),
      0,
    );
    await click(dialog, "Done");
    async function upload(item, name) {
      await applicant.bringToFront();
      await applicant.getByLabel(item + " sample").selectOption(name);
      await click(applicant, "Upload " + item);
      await applicant
        .locator("section")
        .filter({ has: applicant.getByRole("heading", exact(item)) })
        .getByText("Received for review.", { exact: true })
        .waitFor();
    }
    step("upload and detect a mismatched salary");
    await upload("Passport", "passport.pdf");
    await upload("Employment letter", "employment-letter.pdf");
    await upload("Payslip", "payslip.pdf");
    await staff.bringToFront();
    await click(staff, "Refresh workspace");
    await click(staff, "Show discrepancies");
    await staff
      .getByText("Amount: SGD 6,000.00", { exact: true })
      .first()
      .waitFor();
    step("correct a payslip and verify current versions");
    await upload("Payslip", "corrected-payslip.pdf");
    await staff.bringToFront();
    await click(staff, "Refresh workspace");
    await click(staff, "Documents");
    await staff.getByRole("button", exact("Preview Payslip · v2")).waitFor();
    await click(staff, "Show discrepancies");
    await click(staff, "Resolve finding");
    await dialog
      .getByLabel("Resolution reason")
      .fill("Corrected example matches employment letter page two.");
    await click(dialog, "Record resolution");
    await text(staff, "Resolved");
    await click(staff, "Documents");
    let count = 0;
    for (const label of ["Passport", "Employment letter", "Payslip"]) {
      await click(staff, "Verify " + label);
      await text(staff, ++count + "/3");
    }
    step("export and download pack");
    await click(staff, "Prepare review pack draft");
    assert.equal(await staff.getByRole("link", exact("Download review pack")).count(), 0);
    await click(staff, "Approve review pack");
    const zip = path.join(profile, "review.zip");
    await app.evaluate(({ BrowserWindow }, zip) => {
      const staff = BrowserWindow.getAllWindows().find((win) =>
        new URL(win.webContents.getURL()).pathname.startsWith("/app/"),
      );
      staff.webContents.session.once("will-download", (_event, item) =>
        item.setSavePath(zip),
      );
    }, zip);
    await staff.getByRole("link", exact("Download review pack")).click();
    for (let i = 0; i < 120 && !fs.existsSync(zip); i++) await delay(250);
    const bytes = fs.readFileSync(zip);
    assert.equal(bytes.subarray(0, 2).toString(), "PK");
    for (const filename of ["INDEX.txt", "draft.txt", "evidence.json"])
      assert.ok(bytes.includes(filename));
    step("KSK approved initial request, due draft, prefill and final sign-off");
    await kskJourney(app, staff);
  } finally {
    await app.close();
  }
}
try {
  await run(true);
  step("relaunch with saved case, document and pack");
  await run(false);
  console.log("PASS · Packaged native demo, first run and relaunch");
} catch (error) {
  console.error(
    "Failure during",
    phase,
    error.name,
    error.stack?.match(/verify-demo\.mjs:\d+/)?.[0] ?? "",
  );
  process.exitCode = 1;
} finally {
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
}
