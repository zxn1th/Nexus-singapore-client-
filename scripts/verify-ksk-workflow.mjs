import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareDemo } from "./lib/synthetic-demo.mjs";

const root = await mkdtemp(join(tmpdir(), "nexus-ksk-test-"));
let db;
try {
  Object.assign(process.env, await prepareDemo(root), { NEXUS_CASE_ORIGIN: "http://127.0.0.1:3000" });
  ({ prisma: db } = await import("../lib/prisma.ts"));
  const { workspaceActor } = await import("../lib/nexus/immigration/policy.ts");
  const { command, dashboard } = await import("../lib/nexus/immigration/service.ts");
  const { submitKskConfirmation } = await import("../lib/nexus/immigration/ksk-workflow.ts");
  const { session, upload } = await import("../lib/nexus/immigration/intake.ts");
  const { runOutbox } = await import("../lib/nexus/immigration/delivery.ts");
  const { downloadPack } = await import("../lib/nexus/immigration/pack.ts");
  const { syntheticFixtures } = await import("../lib/nexus/immigration/evidence/fixtures.ts");
  const workspaceId = "demo-consultancy";
  const priya = await workspaceActor("demo-consultant", workspaceId);
  const staff = await workspaceActor("demo-member", workspaceId);
  const files = syntheticFixtures();
  const tick = () => runOutbox(async () => assert.fail("KSK must stay in the local test inbox"));
  const create = (reference, changes = {}) => command(priya, {
    action: "create", workflow: "ksk-demo", ownerId: staff.userId, applicant: "Sam Tan",
    route: "EP", family: false, channel: "EMAIL", contact: "sam@example.test", reference, ...changes,
  });
  let caseId;
  const state = async () => (await dashboard(priya, caseId)).selected;
  const act = async (action, fields = {}, actor = priya) => command(actor, {
    action, caseId, revision: (await state()).revision, ...fields,
  });
  const open = async reminderId => {
    const { link } = await act("ksk-inbox-link", { reminderId });
    return (await session(new URL(link).hash.slice(1), "")).sessionId;
  };
  const receive = async (cookie, label, name) => {
    const item = (await state()).items.find(item => item.label === label);
    return upload(cookie, item.id, randomUUID(), files[name], name, "application/pdf");
  };
  const confirmed = async cookie => submitKskConfirmation(cookie, {
    revision: (await state()).revision, answers: { previousName: "None" }, declared: true,
  });

  await assert.rejects(create("KSK-NOT-SYNTHETIC", { contact: "sam@example.com" }));
  await assert.rejects(create("KSK-NO-PROVIDER", { channel: "WHATSAPP", contact: "+6590000000" }));
  ({ caseId } = await create("KSK-001"));
  const initial = await state();
  assert.equal(initial.ksk.version, "KSK-DEMO-1");
  assert.equal(initial.confirmed, true);
  assert.deepEqual(initial.items.map(item => item.label), ["Passport", "Employment letter", "Payslip"]);
  assert.ok(initial.items.every(item => item.source.startsWith(initial.ksk.version)));
  assert.equal(initial.assignments.find(assignment => assignment.userId === staff.userId).role, "PREPARER");
  assert.equal(initial.reminders.filter(reminder => reminder.testInbox).length, 1);
  assert.equal(initial.followUpAt, initial.ksk.deadline);
  assert.ok(Date.parse(initial.grants[0].expiresAt) > Date.parse(initial.ksk.deadline));
  const hoursToDeadline = (Date.parse(initial.ksk.deadline) - Date.parse(initial.reminders[0].createdAt)) / 3600000;
  assert.ok(Math.abs(hoursToDeadline - 48) < 0.01);
  await assert.rejects(create("KSK-001"));
  assert.equal((await state()).reminders.length, 1);
  await assert.rejects(act("draft"));
  await act("assign", { userId: staff.userId, role: "REVIEWER" });
  assert.equal((await dashboard(staff, caseId)).selected.canReview, true);
  const cookie = await open(initial.reminders[0].id);
  await assert.rejects(confirmed(cookie));
  await receive(cookie, "Passport", "passport.pdf");
  await receive(cookie, "Employment letter", "profile-letter.pdf");
  const intake = (await session(undefined, cookie)).data.ksk;
  assert.equal(intake.fields.find(field => field.key === "occupation").value, "Designer");
  assert.equal(intake.fields.find(field => field.key === "employer").sources[0].page, 1);
  assert.equal(intake.fields.find(field => field.key === "previousName").status, "missing");

  await tick();
  assert.equal((await state()).reminders.length, 1);
  await db.immigrationCase.update({ where: { id: caseId }, data: { followUpAt: new Date(0) } });
  await tick();
  await tick();
  const followUp = (await state()).reminders[0];
  assert.equal((await state()).reminders.filter(reminder => reminder.testInbox).length, 2);
  assert.match(followUp.text, /Following up on Payslip/);
  assert.doesNotMatch(followUp.text, /Passport|Employment letter/);
  const followUpCookie = await open(followUp.id);
  assert.deepEqual((await session(undefined, followUpCookie)).data.items.map(item => item.label), ["Payslip"]);
  await receive(followUpCookie, "Payslip", "conflicting-employer-payslip.pdf");
  const conflict = (await state()).ksk.fields.find(field => field.key === "employer");
  assert.equal(conflict.status, "conflict");
  assert.equal(conflict.value, null);
  assert.equal(conflict.sources.length, 2);
  await receive(cookie, "Payslip", "corrected-payslip.pdf");
  const finding = (await state()).findings.find(finding => finding.kind === "KSK_FIELD_CONFLICT");
  await act("resolve", { findingId: finding.id, reason: "Reviewed the corrected payslip and cited employer details." });
  for (const item of (await state()).items) await act("verify", { documentId: item.documents.find(doc => doc.current).id });
  assert.equal((await state()).packId, null);
  const revision = (await state()).revision;
  await assert.rejects(submitKskConfirmation(cookie, { revision, answers: { previousName: "None" }, declared: false }));
  await assert.rejects(submitKskConfirmation(cookie, { revision, answers: { previousName: "None", employer: "Incorrect override" }, declared: true }));
  await confirmed(cookie);
  await assert.rejects(confirmed(cookie));
  const reviewed = await state();
  assert.ok(reviewed.packId);
  const pack = await db.caseExport.findUniqueOrThrow({ where: { id: reviewed.packId } });
  assert.equal(pack.manifest.ksk.client.answers.previousName, "None");
  assert.match(pack.manifest.ksk.fields.find(field => field.key === "employer").sources[0].citation, /\?page=1$/);
  await assert.rejects(act("ksk-sign-off", { packId: reviewed.packId }, staff));
  await assert.rejects(act("ksk-sign-off", { packId: "old-pack" }));
  await act("ksk-sign-off", { packId: reviewed.packId });
  assert.ok((await state()).ksk.signedOffAt);
  assert.equal((await db.immigrationCase.findUniqueOrThrow({ where: { id: caseId } })).kskApprovedRevision, reviewed.revision);
  assert.ok((await downloadPack(workspaceId, priya.userId, reviewed.packId)).bytes.length);
  await receive(cookie, "Passport", "different-name.pdf");
  assert.equal((await state()).ksk.signedOffAt, null);
  assert.equal((await state()).ksk.declaredAt, null);
  await assert.rejects(downloadPack(workspaceId, priya.userId, reviewed.packId));
  await tick();
  assert.equal((await state()).reminders.length, 2);

  ({ caseId } = await create("KSK-RECEIVED-EARLY"));
  const earlyCookie = await open((await state()).reminders[0].id);
  await receive(earlyCookie, "Passport", "passport.pdf");
  await receive(earlyCookie, "Employment letter", "profile-letter.pdf");
  await receive(earlyCookie, "Payslip", "corrected-payslip.pdf");
  assert.equal((await state()).followUpAt, null);
  assert.ok((await state()).events.some(event => event.message.includes("Stopped KSK reminders")));
  await tick();
  assert.equal((await state()).reminders.length, 1);
  console.log("PASS · Synthetic KSK checklist, cited prefill, conflicts, 48-hour follow-up, stop-on-receipt, declarations, automatic pack and revision approval");
} finally {
  await db?.$disconnect();
  await rm(root, { recursive: true, force: true });
}
