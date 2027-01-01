import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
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
  const tick = (now) => runOutbox(async () => assert.fail("KSK must stay in the local test inbox"), undefined, now);
  const due = () => tick(new Date(Date.parse(knownDeadline) + 1000));
  let knownDeadline;
  const create = (reference, changes = {}) => command(staff, {
    action: "create", workflow: "ksk-demo", ownerId: staff.userId, consultantId: priya.userId, applicant: "Sam Tan",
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
  assert.equal((await state()).reminders.length, 0);
  await tick();
  await tick();
  const initial = await state();
  assert.equal(initial.ksk.version, "KSK-DEMO-1");
  assert.equal(initial.confirmed, true);
  assert.deepEqual(initial.items.map(item => item.label), ["Passport", "Employment letter", "Payslip"]);
  assert.ok(initial.items.every(item => item.source.startsWith(initial.ksk.version)));
  assert.equal(initial.assignments.find(assignment => assignment.userId === staff.userId).role, "PREPARER");
  assert.equal(initial.reminders.length, 1);
  assert.equal(initial.reminders[0].status, "DRAFT");
  assert.equal(initial.reminders[0].testInbox, false);
  assert.equal(initial.followUpAt, null);
  await assert.rejects(create("KSK-001"));
  await assert.rejects(act("draft"));
  await assert.rejects(act("approve", { reminderId: initial.reminders[0].id }, staff));
  await assert.rejects(open(initial.reminders[0].id));
  await act("approve", { reminderId: initial.reminders[0].id });
  await assert.rejects(act("approve", { reminderId: initial.reminders[0].id }));
  await tick();
  const receipt = await db.caseDeliveryEvent.findFirstOrThrow({ where: { reminderId: initial.reminders[0].id } });
  knownDeadline = (await state()).followUpAt;
  assert.equal(Date.parse(knownDeadline) - receipt.createdAt.getTime(), 48 * 3600_000);
  assert.ok(Date.parse((await state()).grants[0].expiresAt) > Date.parse(knownDeadline));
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
  await due();
  await due();
  const followUp = (await state()).reminders[0];
  assert.equal(followUp.status, "DRAFT");
  assert.equal((await state()).reminders.filter(reminder => reminder.testInbox).length, 1);
  assert.match(followUp.text, /Following up on Payslip/);
  assert.doesNotMatch(followUp.text, /Passport|Employment letter/);
  await act("approve", { reminderId: followUp.id });
  await tick();
  const followUpCookie = await open(followUp.id);
  const followUpSession = (await session(undefined, followUpCookie)).data;
  assert.deepEqual(followUpSession.items.map(item => item.label), ["Payslip"]);
  assert.equal(followUpSession.ksk, undefined);
  await assert.rejects(confirmed(followUpCookie));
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
  await tick();
  const reviewed = await state();
  assert.ok(reviewed.draftPackId);
  assert.equal(reviewed.packId, null);
  await assert.rejects(act("export"));
  await assert.rejects(downloadPack(workspaceId, priya.userId, reviewed.draftPackId));
  const pack = await db.caseExport.findUniqueOrThrow({ where: { id: reviewed.draftPackId } });
  assert.equal(pack.manifest.ksk.client.answers.previousName, "None");
  assert.match(pack.manifest.ksk.fields.find(field => field.key === "employer").sources[0].citation, /\?page=1$/);
  await act("assign", { userId: staff.userId, role: "REVIEWER" });
  await tick();
  const currentDraft = (await state()).draftPackId;
  await assert.rejects(act("approve-pack", { packId: currentDraft }, staff));
  await assert.rejects(act("ksk-sign-off", { packId: "old-pack" }));
  await assert.rejects(act("approve-pack", { packId: reviewed.draftPackId }));
  await act("approve-pack", { packId: currentDraft });
  assert.ok((await state()).signedOffAt);
  assert.equal((await db.caseReviewApproval.findUniqueOrThrow({ where: { packId: currentDraft } })).revision, (await state()).revision);
  assert.ok((await downloadPack(workspaceId, priya.userId, currentDraft)).bytes.length);
  await receive(cookie, "Passport", "different-name.pdf");
  assert.equal((await state()).signedOffAt, null);
  assert.equal((await state()).ksk.declaredAt, null);
  await assert.rejects(downloadPack(workspaceId, priya.userId, currentDraft));
  await tick();
  assert.equal((await state()).reminders.length, 2);

  ({ caseId } = await create("KSK-RECEIVED-EARLY"));
  await tick();
  const earlyId = (await state()).reminders[0].id;
  await act("approve", { reminderId: earlyId });
  await tick();
  knownDeadline = (await state()).followUpAt;
  const earlyCookie = await open(earlyId);
  await receive(earlyCookie, "Passport", "passport.pdf");
  await receive(earlyCookie, "Employment letter", "profile-letter.pdf");
  await receive(earlyCookie, "Payslip", "corrected-payslip.pdf");
  assert.equal((await state()).followUpAt, null);
  assert.ok((await state()).events.some(event => event.message.includes("Stopped KSK reminders")));
  await due();
  assert.equal((await state()).reminders.length, 1);

  ({ caseId } = await create("KSK-STALE-FOLLOW-UP"));
  await tick();
  const initialId = (await state()).reminders[0].id;
  await act("approve", { reminderId: initialId });
  await tick();
  knownDeadline = (await state()).followUpAt;
  const activeCookie = await open(initialId);
  await due();
  const staleDraft = (await state()).reminders[0];
  assert.equal(staleDraft.status, "DRAFT");
  await receive(activeCookie, "Passport", "passport.pdf");
  await tick();
  const updated = await state();
  assert.equal(updated.reminders.find(reminder => reminder.id === staleDraft.id).status, "CANCELLED");
  const rebuilt = updated.reminders.find(reminder => reminder.status === "DRAFT");
  assert.ok(rebuilt && /Employment letter, Payslip/.test(rebuilt.text));
  await assert.rejects(act("approve", { reminderId: staleDraft.id }));
  assert.equal(updated.reminders.filter(reminder => reminder.testInbox).length, 1);
  const { kskDemoTemplate } = await import("../lib/nexus/immigration/ksk.ts");
  const reviewTemplate = JSON.parse(await readFile(new URL("../docs/immigration-pilot/ICA-PR-EP-REVIEW.json", import.meta.url), "utf8"));
  await assert.rejects(create("ICA-DRAFT", { templateVersion: reviewTemplate.version }), /approved case template/);
  await command(priya, { action: "approve-template", template: reviewTemplate });
  ({ caseId } = await create("ICA-APPROVED", { templateVersion: reviewTemplate.version }));
  assert.equal((await state()).ksk.version, reviewTemplate.version);
  assert.equal((await state()).items.filter(item => /^Payslip for month/.test(item.label)).length, 6);
  await db.immigrationCase.update({ where: { id: caseId }, data: { kskTemplate: kskDemoTemplate } });
  await assert.rejects(state, error => error.status === 409 && /approved case template/.test(error.message));
  await db.immigrationCase.update({ where: { id: caseId }, data: { kskTemplate: reviewTemplate } });
  assert.equal((await state()).ksk.version, reviewTemplate.version);

  const template = {
    ...kskDemoTemplate, version: "KSK-FICTIONAL-V2",
    fields: [
      ...kskDemoTemplate.fields.filter(field => field.key !== "previousName"),
      { key: "hasPreviousName", label: "Used a previous name?" },
      { key: "previousName", label: "Previous name", when: { field: "hasPreviousName", equals: "Yes" } },
    ],
  };
  await assert.rejects(command(staff, { action: "approve-template", template }));
  await command(priya, { action: "approve-template", template });
  await assert.rejects(command(priya, { action: "approve-template", template }));
  ({ caseId } = await create("KSK-VERSIONED", { templateVersion: template.version }));
  const originalJob = await db.caseWorkflowJob.findFirstOrThrow({ where: { caseId, kind: "PREPARE_INTAKE" } });
  await db.caseWorkflowJob.update({ where: { id: originalJob.id }, data: { status: "RUNNING", attempts: 1, leaseUntil: new Date(0) } });
  await tick();
  assert.equal((await db.caseWorkflowJob.findUniqueOrThrow({ where: { id: originalJob.id } })).attempts, 2);
  assert.equal((await state()).ksk.version, template.version);
  const templatedReminderId = (await state()).reminders[0].id;
  await act("approve", { reminderId: templatedReminderId });
  await tick();
  const templateCookie = await open(templatedReminderId);
  await receive(templateCookie, "Passport", "passport.pdf");
  await receive(templateCookie, "Employment letter", "profile-letter.pdf");
  await receive(templateCookie, "Payslip", "corrected-payslip.pdf");
  const submitTemplate = (revision, answers, corrections) =>
    submitKskConfirmation(templateCookie, { revision, answers, corrections, declared: true });
  const revisionBeforeCorrection = (await state()).revision;
  await assert.rejects(submitTemplate(revisionBeforeCorrection, { hasPreviousName: "Yes" }));
  await submitTemplate(revisionBeforeCorrection, { hasPreviousName: "Yes", previousName: "Fictional Old Name" }, { employer: "Fictional Corrected Employer" });
  assert.equal((await state()).ksk.corrections.employer, "Fictional Corrected Employer");
  assert.ok((await state()).findings.some(finding => finding.kind === "APPLICANT_CORRECTION"));
  await receive(templateCookie, "Payslip", "conflicting-employer-payslip.pdf");
  const pendingQuestionnaire = (await session(undefined, templateCookie)).data.ksk;
  assert.equal(pendingQuestionnaire.confirmed, false);
  assert.equal(pendingQuestionnaire.answers.previousName, "Fictional Old Name");
  assert.equal(pendingQuestionnaire.corrections.employer, "Fictional Corrected Employer");

  const { purgeExpiredCases } = await import("../lib/nexus/immigration/retention.ts");
  const { createCaseStore } = await import("../lib/nexus/immigration/evidence/index.ts");
  const sample = await db.caseDocument.findFirstOrThrow({ where: { caseId } });
  const store = createCaseStore(process.env.NEXUS_CASE_ROOT, workspaceId, caseId);
  await assert.rejects(purgeExpiredCases({ workspaceId, before: new Date(Date.now() - 1000), apply: false }));
  await command(priya, { action: "settings", enabled: false });
  await db.immigrationCase.update({ where: { id: caseId }, data: { updatedAt: new Date(0) } });
  const retention = { workspaceId, before: new Date("2020-01-01"), apply: false };
  assert.deepEqual(await purgeExpiredCases(retention), { matching: 1, deleted: 0 });
  assert.ok((await store.get(sample.id)).length);
  assert.deepEqual(await purgeExpiredCases({ ...retention, apply: true }), { matching: 1, deleted: 1 });
  await assert.rejects(store.get(sample.id));
  assert.equal(await db.caseWorkflowJob.count({ where: { caseId } }), 0);
  assert.equal(await db.caseDocument.count({ where: { caseId } }), 0);
  assert.equal(await db.caseUploadGrant.count({ where: { caseId } }), 0);
  console.log("PASS · Synthetic KSK checklist, cited prefill, conflicts, 48-hour follow-up, stop-on-receipt, declarations, versioning, lease recovery, revision approval and local retention");
} finally {
  await db?.$disconnect();
  await rm(root, { recursive: true, force: true });
}
