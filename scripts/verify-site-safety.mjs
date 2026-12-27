// Checks the Site Safety pack: risk scores, MOM reporting guidance, the five registers, reminders,
// Word/Excel exports and the assistant tools, on a throwaway database (no network).
// All names and records here are SYNTHETIC test data. Run: npm run test:site-safety
import assert from "node:assert/strict";
import { migrateDatabase } from "./lib/migrate-db.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { inflateRawSync } from "node:zlib";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-safety-test-"));
const DB_URL = `file:${path.join(TMP, "test.db").replace(/\\/g, "/")}`;
migrateDatabase(DB_URL);
process.env.DATABASE_URL = DB_URL;
process.env.NEXUS_REEL_SCHEDULER = "off";
process.env.NEXUS_BRIEF_SCHEDULER = "off";

const { prisma } = await import("../lib/prisma.ts");
const rules = await import("../lib/nexus/safety/rules.ts");
const reg = await import("../lib/nexus/safety/registers.ts");
const reminders = await import("../lib/nexus/safety/reminders.ts");
const exp = await import("../lib/nexus/safety/export.ts");
const { SiteSafetyConnector } = await import("../lib/nexus/connectors/adapters/safety/site-safety.connector.ts");
const { filterConnectorToolKeysForRole } = await import("../lib/nexus/connectors/agent-tool-access.ts");
const { connectorRegistry } = await import("../lib/nexus/connectors/registry.ts");
const { collectSections } = await import("../lib/nexus/brief/sections.ts");

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

/** Reads the files inside a zip (docx / xlsx) into { path: text }. */
function unzip(buf) {
  const files = {};
  let at = 0;
  while (buf.readUInt32LE(at) === 0x04034b50) {
    const method = buf.readUInt16LE(at + 8);
    const size = buf.readUInt32LE(at + 18);
    const nameLen = buf.readUInt16LE(at + 26);
    const extraLen = buf.readUInt16LE(at + 28);
    const name = buf.toString("utf8", at + 30, at + 30 + nameLen);
    const start = at + 30 + nameLen + extraLen;
    const data = buf.subarray(start, start + size);
    files[name] = (method === 8 ? inflateRawSync(data) : data).toString("utf8");
    at = start + size;
  }
  return files;
}

const user = await prisma.user.create({ data: { firebaseUid: "fb_safety", email: "safety@nexus.test" } });
const ws = await prisma.workspace.create({ data: { name: "Demo Builder", slug: "demo-builder", type: "BUSINESS", ownerId: user.id } });
const other = await prisma.workspace.create({ data: { name: "Other Co", slug: "other-co", type: "BUSINESS", ownerId: user.id } });
const empty = await prisma.workspace.create({ data: { name: "No Pack", slug: "no-pack", type: "PERSONAL", ownerId: user.id } });
const NOW = new Date("2026-11-10T02:00:00Z"); // 10 Nov 2026, 10:00 Singapore

const RA_INPUT = {
  activity: "Erecting scaffold at Block A & B",
  location: "Level 3",
  assessedOn: "2026-11-10",
  rows: [
    { step: "Carry tubes", hazard: "Manual handling", harm: "Back strain", controls: "Two-man lift", severity: 2, likelihood: 3, moreControls: "Use trolley", residualSeverity: 2, residualLikelihood: 1 },
    { step: "Work on platform", hazard: "Fall from height", harm: "Serious injury", controls: "Guard rails", severity: 5, likelihood: 3, moreControls: "Harness and anchor", residualSeverity: 5, residualLikelihood: 1 },
  ],
};

try {
  await check("risk score = severity x likelihood; levels Low 1-3, Medium 4-12, High 15-25", async () => {
    assert.equal(rules.riskScore(5, 3), 15);
    assert.deepEqual([1, 3, 4, 12, 15, 25].map((s) => rules.riskBand(s).band), ["LOW", "LOW", "MEDIUM", "MEDIUM", "HIGH", "HIGH"]);
    assert.equal(rules.SEVERITY_LEVELS.length, 5);
    assert.equal(rules.LIKELIHOOD_LEVELS.length, 5);
    for (const s of Object.values(rules.SOURCES)) assert.match(s.url, /^https:\/\/(www\.mom\.gov\.sg|www\.tal\.sg|go\.gov\.sg)\//, `official source only: ${s.url}`);
  });

  await check("MOM reporting guidance: death, injury with MC, injury not known yet, no MC, near miss, disease", async () => {
    const base = { occurredAt: "2026-11-09T14:30", location: "Level 2", what: "Test", persons: [], reported: false, reportRef: "", immediateActions: "", witnesses: "" };
    const death = rules.incidentGuidance({ ...base, type: "DEATH" });
    assert.equal(death.reportable, "YES");
    assert.equal(death.reportBy, "2026-11-19", "10 days from the accident");
    assert.equal(death.notifyFirst, true);
    const mc = rules.incidentGuidance({ ...base, type: "INJURY", mcDays: 1 });
    assert.equal(mc.reportable, "YES", "any MC is reportable");
    assert.equal(mc.reportBy, "2026-11-19");
    assert.equal(rules.incidentGuidance({ ...base, type: "INJURY", lightDutyDays: 2 }).reportable, "YES", "light duty is reportable");
    assert.equal(rules.incidentGuidance({ ...base, type: "INJURY" }).reportable, "CHECK", "unknown leave means check");
    const none = rules.incidentGuidance({ ...base, type: "INJURY", mcDays: 0, lightDutyDays: 0, hospitalised24h: false });
    assert.equal(none.reportable, "NO");
    assert.equal(none.reportBy, null);
    assert.equal(rules.incidentGuidance({ ...base, type: "NEAR_MISS" }).reportable, "NO");
    assert.equal(rules.incidentGuidance({ ...base, type: "DANGEROUS_OCCURRENCE" }).reportable, "CHECK", "the official list decides");
    assert.equal(rules.incidentGuidance({ ...base, type: "OCCUPATIONAL_DISEASE" }).reportBy, null, "no date until the diagnosis date is known");
    assert.equal(rules.incidentGuidance({ ...base, type: "OCCUPATIONAL_DISEASE", diagnosedOn: "2026-11-01" }).reportBy, "2026-11-11");
    for (const g of [death, mc]) assert.ok(g.lines.some((l) => /file the report yourself/i.test(l)), "says the user files it");
  });

  let ra, permit, cert, incident, talk;
  await check("registers save each kind, fill the review date, and switch the pack on with the first record", async () => {
    assert.equal((await reg.getSafetySettings(ws.id)).enabled, false);
    ra = await reg.createSafetyRecord(ws.id, user.id, "RA", RA_INPUT);
    assert.equal(ra.status, "DRAFT");
    assert.equal(ra.data.reviewOn, "2029-11-09", "3 years after the assessment");
    assert.equal((await reg.getSafetySettings(ws.id)).enabled, true);
    talk = await reg.createSafetyRecord(ws.id, user.id, "TALK", { date: "2026-11-10", topic: "Working at height", points: ["Hook on always", "Check your harness"], attendees: ["Worker A", "Worker B"] });
    permit = await reg.createSafetyRecord(ws.id, user.id, "PERMIT", { type: "HOT_WORK", location: "Basement 1", description: "Welding brackets", validFrom: "2026-11-10T09:00", validTo: "2026-11-10T17:00" });
    assert.equal(permit.title, "Hot work: Basement 1");
    incident = await reg.createSafetyRecord(ws.id, user.id, "INCIDENT", { type: "INJURY", occurredAt: "2026-11-09T14:30", location: "Level 2", what: "Worker cut his hand on a rebar end.", mcDays: 2 });
    assert.equal(new Date(incident.dueAt).toISOString(), "2026-11-19T15:59:00.000Z", "report by the end of 19 Nov, Singapore time");
    cert = await reg.createSafetyRecord(ws.id, user.id, "CERT", { subject: "EQUIPMENT", name: "Mobile crane MC-01", item: "Mobile crane or piling machine", expiresOn: "2026-12-05" });
    assert.equal((await reg.listSafetyRecords(ws.id)).length, 5);
    assert.equal((await reg.listSafetyRecords(ws.id, "PERMIT")).length, 1);
  });

  await check("bad input is refused with a plain message", async () => {
    await assert.rejects(() => reg.createSafetyRecord(ws.id, user.id, "PERMIT", { type: "HOT_WORK", location: "X", description: "Y", validFrom: "2026-11-10T17:00", validTo: "2026-11-10T09:00" }), /must end after it starts/);
    await assert.rejects(() => reg.createSafetyRecord(ws.id, user.id, "RA", { ...RA_INPUT, rows: [{ ...RA_INPUT.rows[0], severity: 6 }] }), reg.SafetyInputError);
    await assert.rejects(() => reg.createSafetyRecord(ws.id, user.id, "CERT", { subject: "WORKER", name: "Worker A", item: "CSOC", expiresOn: "next year" }), /date like/);
    await assert.rejects(() => reg.createSafetyRecord(ws.id, user.id, "CERT", { subject: "WORKER", name: "Worker A", item: "CSOC", expiresOn: "2026-02-30" }), /does not exist/);
    await assert.rejects(() => reg.createSafetyRecord(ws.id, user.id, "PERMIT", { type: "HOT_WORK", location: "X", description: "Y", validFrom: "2026-11-10T09:00", validTo: "2026-11-10T25:99" }), /does not exist/);
  });

  await check("a blank medical leave box means not known (never zero), and clearing a field really clears it", async () => {
    const draft = await reg.createSafetyRecord(empty.id, user.id, "INCIDENT", { type: "INJURY", occurredAt: "2026-11-09T10:00", location: "Site", what: "Twisted ankle", mcDays: "", lightDutyDays: null });
    assert.equal(draft.data.mcDays, undefined);
    assert.equal(reg.withFlag(draft, NOW).guidance.reportable, "CHECK");
    const withMc = await reg.updateSafetyRecord(empty.id, draft.id, { mcDays: 5 });
    assert.equal(reg.withFlag(withMc, NOW).guidance.reportable, "YES");
    const cleared = await reg.updateSafetyRecord(empty.id, draft.id, { mcDays: null });
    assert.equal(cleared.data.mcDays, undefined, "null clears the old value");
    assert.equal(reg.withFlag(cleared, NOW).guidance.reportable, "CHECK");
    const raDraft = await reg.createSafetyRecord(empty.id, user.id, "RA", RA_INPUT);
    const movedRa = await reg.updateSafetyRecord(empty.id, raDraft.id, { assessedOn: "2026-12-01" });
    assert.equal(movedRa.data.reviewOn, "2029-11-30", "the review date NEXUS filled in follows the new assessment date");
    await prisma.safetyRecord.deleteMany({ where: { workspaceId: empty.id } });
    await prisma.safetyPackSettings.deleteMany({ where: { workspaceId: empty.id } });
  });

  await check("records stay inside their workspace", async () => {
    assert.equal(await reg.getSafetyRecord(other.id, ra.id), null);
    await assert.rejects(() => reg.updateSafetyRecord(other.id, permit.id, { closed: true }), /can't find/);
    assert.equal(await reg.deleteSafetyRecord(other.id, cert.id), false);
    assert.equal((await reg.listSafetyRecords(other.id)).length, 0);
  });

  await check("what needs attention: permit ending today, certificate within 30 days, MOM report due", async () => {
    const summary = await reg.safetySummary(ws.id, NOW);
    assert.equal(summary.counts.RA, 1);
    const texts = Object.fromEntries(summary.attention.map((a) => [a.kind, a.text]));
    assert.match(texts.PERMIT, /Valid until 10 Nov 2026, 5:00 pm/);
    assert.match(texts.CERT, /Expires 5 Dec 2026 \(26 days\)/);
    assert.match(texts.INCIDENT, /Report to MOM by 19 Nov 2026/);
    assert.equal(texts.RA, undefined, "a fresh risk assessment needs nothing");
    const late = await reg.safetySummary(ws.id, new Date("2026-11-11T02:00:00Z"));
    assert.equal(late.attention[0].level, "overdue", "overdue items come first");
    assert.match(late.attention.find((a) => a.kind === "PERMIT").text, /Expired/);
    const lines = await reg.safetyBriefLines(ws.id, NOW);
    assert.ok(lines.some((l) => l.startsWith("Permit to work: Hot work: Basement 1.")));
  });

  await check("the daily brief has a Site safety section only where the pack is on", async () => {
    const ctx = (workspaceId) => ({ workspaceId, userId: user.id, date: "2026-11-10", since: new Date(NOW.getTime() - 86400000), now: NOW, deps: { executeTool: async () => ({ success: false }), listDocuments: () => [] } });
    const on = await collectSections(ctx(ws.id));
    const safety = on.find((s) => s.id === "safety");
    assert.equal(safety.title, "Site safety");
    assert.equal(safety.state, "ok");
    assert.ok(safety.items.some((i) => /Hot work: Basement 1/.test(i)));
    assert.ok(on.findIndex((s) => s.id === "safety") < on.findIndex((s) => s.id === "flats"), "near the top of the brief");
    const off = await collectSections(ctx(empty.id));
    assert.equal(off.find((s) => s.id === "safety"), undefined);
  });

  await check("reminders go out once per stage: 30 and 7 days for certificates, 2 hours for permits", async () => {
    const pending = await reminders.pendingSafetyReminder(ws.id, NOW);
    assert.match(pending.text, /Mobile crane MC-01/);
    assert.match((await reminders.pendingSafetyReminder(ws.id, NOW)).text, /Mobile crane MC-01/, "not marked as sent until delivery is confirmed");
    const first = await reminders.dueSafetyReminder(ws.id, NOW);
    assert.match(first, /^Site safety\n/);
    assert.match(first, /Mobile crane MC-01: Mobile crane or piling machine expires on 5 Dec 2026/);
    assert.doesNotMatch(first, /Permit/, "the permit still has 7 hours left");
    assert.equal(await reminders.dueSafetyReminder(ws.id, NOW), null, "nothing new a moment later");
    const afternoon = await reminders.dueSafetyReminder(ws.id, new Date("2026-11-10T07:30:00Z")); // 3:30 pm, 1.5 hours left
    assert.match(afternoon, /Permit "Hot work: Basement 1" ends at 10 Nov, 5:00 pm/);
    const evening = await reminders.dueSafetyReminder(ws.id, new Date("2026-11-10T10:00:00Z"));
    assert.match(evening, /ended at 10 Nov, 5:00 pm and is still open/);
    const weekBefore = await reminders.dueSafetyReminder(ws.id, new Date("2026-11-29T02:00:00Z"));
    assert.match(weekBefore, /Mobile crane MC-01/, "7-day reminder");
    assert.match(weekBefore, /MOM report was due on 19 Nov 2026/, "late MOM report");
    assert.equal(await reminders.dueSafetyReminder(other.id, NOW), null, "pack not switched on");
    const crane = await reg.createSafetyRecord(ws.id, user.id, "INCIDENT", { type: "DANGEROUS_OCCURRENCE", occurredAt: "2026-11-09T08:00", location: "Yard", what: "Crane boom dropped" });
    assert.match(await reminders.dueSafetyReminder(ws.id, new Date("2026-11-18T02:00:00Z")), /Crane boom dropped": if it must be reported, the MOM report is due by 19 Nov 2026/);
    await reg.deleteSafetyRecord(ws.id, crane.id);
  });

  await check("closing a permit and marking an incident reported stops their reminders; moving a date restarts them", async () => {
    const closed = await reg.updateSafetyRecord(ws.id, permit.id, { closed: true, closedNote: "Work done, area checked" });
    assert.equal(closed.status, "CLOSED");
    assert.equal(reg.flagFor(closed, NOW).text, "Closed");
    const reported = await reg.updateSafetyRecord(ws.id, incident.id, { reported: true, reportRef: "TEST-REF" });
    assert.equal(reported.status, "REPORTED");
    assert.equal(reported.dueAt, null);
    const moved = await reg.updateSafetyRecord(ws.id, cert.id, { expiresOn: "2027-12-05" });
    assert.equal((await prisma.safetyRecord.findUnique({ where: { id: moved.id } })).remindedStages, "", "a new date clears the sent reminders");
    assert.equal(await reminders.dueSafetyReminder(ws.id, new Date("2026-12-01T02:00:00Z")), null);
    const approved = await reg.updateSafetyRecord(ws.id, ra.id, { approved: true, approvedBy: "Manager T" });
    assert.equal(approved.status, "APPROVED");
    assert.equal(approved.data.rows.length, 2, "other fields are kept");
  });

  await check("Word and Excel files are real Office files with the content and the draft warning", async () => {
    const fresh = await reg.getSafetyRecord(ws.id, ra.id);
    const word = exp.recordDocx(fresh, "Demo Builder Pte Ltd");
    assert.match(word.filename, /^Risk-Assessment-Erecting-scaffold-at-Block-A-B\.docx$/);
    const doc = unzip(word.body);
    assert.deepEqual(Object.keys(doc).sort(), ["[Content_Types].xml", "_rels/.rels", "word/document.xml"]);
    const xml = doc["word/document.xml"];
    assert.ok(xml.includes("Erecting scaffold at Block A &amp; B"), "special characters are escaped");
    assert.ok(xml.includes("15 (High)") && xml.includes("5 (Medium)"), "risk before and after");
    assert.ok(xml.includes('w:orient="landscape"'));
    assert.ok(xml.includes("Draft only. Check with your WSH officer before use."));
    assert.ok(xml.includes("Your company may set its own levels"));
    for (const r of [talk, permit, incident]) {
      const f = exp.recordDocx(await reg.getSafetyRecord(ws.id, r.id), "");
      assert.ok(unzip(f.body)["word/document.xml"].includes("Draft only."), f.filename);
    }
    assert.equal(exp.recordDocx(await reg.getSafetyRecord(ws.id, cert.id), ""), null, "certificates export as a register");
    const all = exp.allRegistersXlsx(await reg.listSafetyRecords(ws.id), NOW);
    const book = unzip(all.body);
    assert.equal(Object.keys(book).filter((k) => k.startsWith("xl/worksheets/")).length, 5);
    assert.ok(book["xl/workbook.xml"].includes('name="Risk assessments"') && book["xl/workbook.xml"].includes('name="Certs and checks"'));
    assert.ok(book["xl/worksheets/sheet1.xml"].includes("<v>15</v>"), "scores are numbers");
    assert.ok(book["xl/worksheets/sheet4.xml"].includes("TEST-REF"));
    assert.ok(exp.talkWhatsApp(talk).startsWith("*Toolbox talk: Working at height*"));
  });

  await check("assistant tools: draft an RA, log a talk, list what is due, and refuse unclear record names", async () => {
    const connector = new SiteSafetyConnector();
    assert.ok(connectorRegistry.list().some((c) => c.key === "site_safety" && c.authType === "NO_AUTH"));
    const ctx = { workspaceId: other.id, userId: user.id };
    const made = await connector.executeTool("safety.ra_create", ctx, { activity: "Hacking of wall", rows: [{ step: "Hack wall", hazard: "Dust and flying chips", severity: 3, likelihood: 5 }] });
    assert.equal(made.success, true);
    assert.equal(made.data.highestScore, 15);
    assert.deepEqual(made.data.stillHighAfterControls, ["Dust and flying chips"]);
    assert.match(made.data.message, /work must not start/);
    assert.equal(made.data.note, "Draft only. Check with your WSH officer before use.");
    const talked = await connector.executeTool("safety.talk_log", ctx, { topic: "Housekeeping", points: ["Clear walkways", "Stack materials safely"] });
    assert.match(talked.data.whatsappText, /\*Toolbox talk: Housekeeping\*/);
    const inc = await connector.executeTool("safety.incident_draft", ctx, { type: "INJURY", occurredAt: "2026-11-09T10:00", location: "Site", what: "Sprained ankle" });
    assert.equal(inc.data.momReport, "Check");
    assert.equal(inc.data.saved, false, "an incident report waits for Approve");
    assert.match(inc.data.message, /has not sent anything to MOM/);
    assert.equal((await reg.listSafetyRecords(other.id, "INCIDENT")).length, 0, "nothing saved before approval");
    const { pendingActions } = await import("../lib/nexus/connectors/pending-actions.ts");
    const waiting = await prisma.pendingAction.findUnique({ where: { id: inc.data.pendingActionId } });
    assert.equal(waiting.status, "PENDING");
    assert.match(waiting.summary, /^Save incident report: Sprained ankle \(Site, 9 Nov 2026, 10:00 am\)\. MOM report: check/);
    const approved = await pendingActions.approveAndExecute({ id: waiting.id, workspaceId: other.id, userId: user.id });
    assert.equal(approved.status, "EXECUTED");
    const saved = await reg.listSafetyRecords(other.id, "INCIDENT");
    assert.equal(saved.length, 1, "saved after approval");
    const change = await connector.executeTool("safety.update", ctx, { kind: "INCIDENT", record: "Sprained ankle", changes: { reported: true } });
    assert.equal(change.data.saved, false, "marking reported also waits for Approve");
    assert.equal((await reg.getSafetyRecord(other.id, saved[0].id)).status, "DRAFT");
    await pendingActions.reject({ id: change.data.pendingActionId, workspaceId: other.id, userId: user.id });
    assert.equal((await reg.getSafetyRecord(other.id, saved[0].id)).status, "DRAFT", "rejected change is not applied");
    const bogus = await connector.executeTool("safety.incident_draft", ctx, { type: "INJURY", occurredAt: "2026-02-30T10:00", location: "Site", what: "x" });
    assert.equal(bogus.error.code, "INVALID_INPUT", "bad details are refused before anything is queued");
    await connector.executeTool("safety.cert_add", ctx, { subject: "WORKER", name: "Worker A", item: "CSOC", expiresOn: "2026-11-20" });
    await connector.executeTool("safety.cert_add", ctx, { subject: "WORKER", name: "Worker B", item: "CSOC", expiresOn: "2027-11-20" });
    const due = await connector.executeTool("safety.due", ctx, {});
    assert.ok(due.data.needsAttention.some((a) => /Worker A: CSOC/.test(a.title)));
    assert.ok(!due.data.needsAttention.some((a) => /Worker B/.test(a.title)));
    const unclear = await connector.executeTool("safety.update", ctx, { kind: "CERT", record: "CSOC", changes: { expiresOn: "2028-01-01" } });
    assert.equal(unclear.success, false);
    assert.equal(unclear.error.code, "AMBIGUOUS");
    const missing = await connector.executeTool("safety.update", ctx, { kind: "PERMIT", record: "nothing here", changes: { closed: true } });
    assert.equal(missing.error.code, "NOT_FOUND");
    assert.ok(!connector.listTools().some((t) => t.key === "safety.remove"), "the assistant cannot delete records");
    const byFieldName = await connector.executeTool("safety.update", ctx, { kind: "CERT", record: "subject", changes: { notes: "x" } });
    assert.equal(byFieldName.error.code, "NOT_FOUND", "field names are not searched");
    const bad = await connector.executeTool("safety.permit_add", ctx, { type: "HOT_WORK", location: "", description: "x", validFrom: "2026-11-10T09:00", validTo: "2026-11-10T10:00" });
    assert.equal(bad.error.code, "INVALID_INPUT");
    assert.deepEqual(filterConnectorToolKeysForRole("wsh_coordinator", ["safety.ra_create", "gmail.send"]), ["safety.ra_create"]);
    assert.deepEqual(filterConnectorToolKeysForRole("finance", ["safety.ra_create"]), []);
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
