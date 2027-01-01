import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHmac, randomUUID } from "node:crypto";
import { prepareDemo } from "./lib/synthetic-demo.mjs";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "case-contract-"));
Object.assign(process.env, await prepareDemo(root), {
  NEXUS_CASE_ORIGIN: "http://127.0.0.1:3000",
});
const { prisma: db } = await import("../lib/prisma.ts");
const { workspaceActor, CaseError } =
  await import("../lib/nexus/immigration/policy.ts");
const { dashboard, command, submitProfile } =
  await import("../lib/nexus/immigration/service.ts");
const { documentRead, downloadPack } =
  await import("../lib/nexus/immigration/pack.ts");
const { session, upload } = await import("../lib/nexus/immigration/intake.ts");
const { runOutbox, callback } =
  await import("../lib/nexus/immigration/delivery.ts");
const { syntheticFixtures } =
  await import("../lib/nexus/immigration/evidence/index.ts");
const files = syntheticFixtures();
const workspaceId = "demo-consultancy";
const userId = "demo-consultant";
const owner = await workspaceActor(userId, workspaceId);
const member = await workspaceActor("demo-member", workspaceId);
const outsider = await workspaceActor("demo-other", "demo-second");
const denied = (promise) =>
  assert.rejects(
    promise,
    (e) => e instanceof CaseError || e.name === "WorkspaceAccessError",
  );
const data = {
  action: "create",
  channel: "EMAIL",
  route: "EP",
  family: false,
  contact: "sam@example.test",
  applicant: "Sam Tan",
  ownerId: userId,
};
let caseId;
const state = async () => (await dashboard(owner, caseId)).selected;
const act = async (action, extra = {}, actor = owner) =>
  command(actor, {
    action,
    caseId,
    revision: (await state()).revision,
    ...extra,
  });
const open = async (link) => (await session(link.split("#")[1], "")).sessionId;
const file = (cookie, item, name, key = randomUUID(), token) =>
  upload(cookie, item, key, files[name], name, "application/pdf", token);
const reminder = async () => (await state()).reminders[0];
const decision = async (action) =>
  act(action, { reminderId: (await reminder()).id });
async function create(reference, fields = {}) {
  caseId = (await command(owner, { ...data, reference, ...fields })).caseId;
}
try {
  const { caseAnswer, intentFor, prompts } = await import("../lib/nexus/immigration/questions.ts");
  for (const [key, [, question]] of Object.entries(prompts)) assert.equal(intentFor(question), key);
  assert.equal(intentFor("Whose paperwork is still pending from the applicant?"), "missing");
  const profile = { employer: "Example Studio", occupation: "Designer", changedName: true, changedEmployer: false, translation: true };
  await create("PRESERVE-EDITS");
  const staleInvite = await open((await act("questionnaire")).link);
  await act("checklist", { items: (await state()).items });
  await denied(submitProfile(staleInvite, profile));
  await denied(act("questionnaire"));
  await create("ASSISTANT", { channel: "WHATSAPP", contact: "+6590000000" });
  const invite = await open((await act("questionnaire")).link);
  const form = (await session(undefined, invite)).data;
  assert.equal(form.questionnaire, true);
  assert.equal(form.items.length + form.fixtures.length, 0);
  await denied(file(invite, (await state()).items[0].id, "passport.pdf"));
  await assert.rejects(submitProfile(invite, { ...profile, occupation: "" }));
  await submitProfile(invite, profile);
  await denied(submitProfile(invite, profile));
  assert.deepEqual((await state()).profile, profile);
  assert.deepEqual((await state()).items.slice(3).map(i => i.label), ["Name change record", "Translated document"]);
  assert.equal((await state()).confirmed, false);
  await act("confirm");
  const uploadCookie = await open((await act("link")).link);
  await denied(submitProfile(uploadCookie, profile));
  const passportId = (await state()).items[0].id;
  await denied(file(uploadCookie, "auto", "unreadable.pdf"));
  const restricted = await open((await act("link", {itemIds: [passportId]})).link);
  await denied(file(restricted, "auto", "profile-letter.pdf"));
  assert.equal((await file(uploadCookie, "auto", "expired-passport.pdf")).matched, "Passport");
  await denied(file(uploadCookie, "auto", "passport.pdf"));
  assert.equal((await file(uploadCookie, "auto", "profile-letter.pdf")).matched, "Employment letter");
  const { reviewEmployment } = await import("../lib/nexus/immigration/employment-review.ts");
  const previousFetch = globalThis.fetch;
  const oldModel = process.env.NEXUS_CASE_LOCAL_MODEL;
  let modelCalls = 0;
  try {
    delete process.env.NEXUS_CASE_LOCAL_MODEL;
    globalThis.fetch = async (url, options) => {
      modelCalls++;
      assert.equal(url, "http://127.0.0.1:11434/api/chat");
      assert.equal(options.redirect, "error");
      assert.match(JSON.parse(options.body).messages[1].content, /Example Studio/);
      return Response.json({ message: { content: JSON.stringify({employer:"Example Studio", occupation:"Invented role"}) } });
    };
    const revision = (await state()).revision;
    await denied(reviewEmployment(owner, caseId, revision));
    process.env.NEXUS_CASE_LOCAL_MODEL = "qwen2.5:0.5b";
    await denied(reviewEmployment(member, caseId, revision));
    await denied(reviewEmployment(owner, caseId, revision - 1));
    assert.equal(modelCalls, 0);
    const comparison = await reviewEmployment(owner, caseId, revision);
    assert.equal(comparison.fields[0].matches, true);
    assert.equal(comparison.fields[0].page, 1);
    assert.equal(comparison.fields[1].value, undefined);
    assert.equal(modelCalls, 1);
    assert.equal((await state()).verified, 0);
  } finally {
    globalThis.fetch = previousFetch;
    if (oldModel === undefined) delete process.env.NEXUS_CASE_LOCAL_MODEL;
    else process.env.NEXUS_CASE_LOCAL_MODEL = oldModel;
  }
  assert.deepEqual((await state()).expiredItems, ["Passport"]);
  await denied(act("verify", { documentId: (await state()).items[0].documents[0].id }));
  await act("schedule", {hours: 24});
  await runOutbox();
  assert.equal((await state()).reminders.length, 0);
  await file(uploadCookie, passportId, "passport.pdf");
  assert.deepEqual((await state()).expiredItems, []);
  await db.immigrationCase.update({ where: {id:caseId}, data: {followUpAt:new Date(0)} });
  await runOutbox();
  await runOutbox();
  const scheduled = await state();
  assert.equal(scheduled.reminders.length, 1);
  assert.equal(scheduled.reminders[0].status, "DRAFT");
  assert.match(scheduled.reminders[0].text, /Translated document/);
  assert.doesNotMatch(scheduled.reminders[0].text, /Passport|Employment letter/);
  assert.equal(scheduled.followUpAt, null);
  assert.equal(caseAnswer("follow", (await dashboard(owner)).cases).rows.length, 1);
  assert.equal(caseAnswer("missing", (await dashboard(member)).cases).rows.length, 0);
  await decision("cancel");
  console.log("PASS · One-time intake, protected edits, tailored checklist, expiry, scheduled drafts and scoped answers");
  await create("DEMO-001");
  assert.equal((await state()).confirmed, false);
  await denied(act("link"));
  await denied(command(member, { ...data, reference: "denied" }));
  await denied(command(member, { action: "settings", enabled: true }));
  for (const actor of [member, outsider]) {
    assert.equal((await dashboard(actor)).cases.length, 0);
    await denied(dashboard(actor, caseId));
    await denied(act("confirm", {}, actor));
    await denied(act("assign", { userId: actor.userId, role: "BOTH" }, actor));
  }
  await act("assign", { userId: member.userId, role: "PREPARER" });
  await denied(act("confirm", {}, member));
  await act("checklist", { items: (await state()).items });
  assert.equal((await state()).checklistVersion, 2);
  await act("confirm");
  assert.equal((await state()).missing, 3);
  await denied(act("checklist", { items: [] }));
  await denied(act("export"));
  const [passport, letter, payslip] = (await state()).items.map((x) => x.id);
  const single = await open((await act("link", { itemIds: [passport] })).link);
  await denied(file(single, letter, "passport.pdf"));
  await act("revoke", { grantId: (await state()).grants[0].id });
  await denied(session(undefined, single));
  const expired = await open((await act("link")).link);
  await db.caseUploadGrant.updateMany({
    where: { caseId },
    data: { expiresAt: new Date(0) },
  });
  await denied(session(undefined, expired));
  const cookie = await open((await act("link")).link);
  assert.equal((await session(undefined, cookie)).data.items.length, 3);
  await denied(
    upload(
      cookie,
      passport,
      randomUUID(),
      Buffer.from("not a pdf"),
      "unsafe.pdf",
      "application/pdf",
    ),
  );
  const op = randomUUID();
  const revision = (await state()).revision;
  await file(cookie, passport, "passport.pdf", op);
  assert.equal(
    (await file(cookie, passport, "passport.pdf", op)).duplicate,
    true,
  );
  const copiedOp = randomUUID();
  assert.equal(
    (await file(cookie, passport, "passport.pdf", copiedOp)).duplicate,
    true,
  );
  await denied(file(cookie, passport, "different-name.pdf", copiedOp));
  await denied(file(cookie, passport, "different-name.pdf", op));
  await denied(act("link", { revision }));
  const results = await Promise.allSettled([
    file(cookie, letter, "employment-letter.pdf"),
    file(cookie, letter, "employment-letter.pdf"),
  ]);
  assert.ok(results.every((r) => r.status === "fulfilled"));
  assert.deepEqual(results.map((r) => r.value.duplicate).sort(), [false, true]);
  assert.equal((await state()).items[1].documents.length, 1);
  assert.equal((await state()).verified, 0);
  assert.equal((await state()).missing, 1);
  const link = (await act("draft", {}, member)).link;
  const r = await reminder();
  assert.ok(
    r.text.includes("Payslip") &&
      !/Passport|Employment letter|\/intake#/.test(r.text),
  );
  const scoped = await open(link);
  assert.equal((await session(undefined, scoped)).data.items.length, 1);
  await denied(act("approve", { reminderId: r.id }, member));
  await file(scoped, payslip, "payslip.pdf");
  assert.equal((await reminder()).status, "CANCELLED");
  const finding = (await state()).findings.find(
    (f) => f.kind === "AMOUNT_MISMATCH",
  );
  assert.deepEqual(
    finding.sources.map((s) => s.page),
    [2, 1],
  );
  await denied(act("verify", { documentId: finding.sources[0].documentId }));
  await file(cookie, payslip, "corrected-payslip.pdf");
  await act("resolve", {
    findingId: finding.id,
    reason: "Confirmed current salary against the corrected payslip.",
  });
  for (const item of (await state()).items)
    await act("verify", { documentId: item.documents[0].id });
  assert.equal((await state()).ready, true);
  assert.equal((await state()).items[2].documents.length, 2);
  await denied(act("export"));
  const { packId } = await act("prepare-pack");
  await denied(downloadPack(workspaceId, userId, packId));
  assert.equal((await state()).packId, null);
  await act("approve-pack", { packId });
  assert.equal((await act("export")).packId, packId);
  assert.equal((await state()).packId, packId);
  const originalOrigin = process.env.NEXUS_CASE_ORIGIN;
  process.env.NEXUS_CASE_ORIGIN = "http://127.0.0.1:3099";
  await denied(downloadPack(workspaceId, userId, packId));
  assert.equal((await state()).packId, null);
  const replacement = await act("prepare-pack");
  await act("approve-pack", { packId: replacement.packId });
  assert.equal((await state()).packId, replacement.packId);
  assert.ok((await downloadPack(workspaceId, userId, replacement.packId)).bytes.length);
  process.env.NEXUS_CASE_ORIGIN = originalOrigin;
  assert.ok(
    (await downloadPack(workspaceId, userId, packId)).bytes.length > 500,
  );
  const docId = finding.sources[0].documentId;
  assert.ok(
    (await documentRead(workspaceId, userId, docId, 2)).text.includes("6,500"),
  );
  await denied(downloadPack(workspaceId, member.userId, packId));
  await denied(documentRead(outsider.workspaceId, outsider.userId, docId));
  await act("assign", { userId: member.userId, role: "REMOVE" });
  await denied(documentRead(workspaceId, member.userId, docId, 2));
  const history = await file(cookie, payslip, "payslip.pdf");
  assert.ok(history.restoreToken);
  assert.equal((await state()).ready, true, "matching older bytes does not change the case");
  await denied(file(cookie, payslip, "payslip.pdf", randomUUID(), "invalid"));
  const restoreOp = randomUUID();
  assert.ok((await file(cookie, payslip, "payslip.pdf", restoreOp, history.restoreToken)).restored);
  assert.equal((await file(cookie, payslip, "payslip.pdf", restoreOp, history.restoreToken)).restoreToken, undefined);
  await denied(file(cookie, payslip, "payslip.pdf", randomUUID(), history.restoreToken));
  const restored = await state();
  assert.equal(restored.items[2].documents.length, 2);
  assert.equal(restored.items[2].documents.find(d => d.current).version, 1);
  assert.equal(restored.ready, false);
  assert.ok(restored.findings.some(f => f.kind === "AMOUNT_MISMATCH" && f.id !== finding.id && !f.resolvedAt));
  await denied(downloadPack(workspaceId, userId, packId));
  await file(cookie, passport, "different-name.pdf");
  await denied(downloadPack(workspaceId, userId, packId));
  assert.equal((await state()).ready, false);
  assert.ok((await state()).findings.some((f) => f.kind === "NAME_MISMATCH"));
  console.log(
    "PASS · Scoped permissions, grants, synthetic uploads, discrepancy, review, export and replacement",
  );
  await create("ASSIGNMENTS", { ownerId: member.userId });
  const dropSelf = () => act("assign", { userId, role: "REMOVE" });
  await assert.rejects(dropSelf(), /another active workspace admin/);
  const successor = { workspaceId_userId: { workspaceId, userId: member.userId } };
  const old = await db.workspaceMember.findUniqueOrThrow({ where: successor });
  await db.workspaceMember.update({ where: successor, data: { role: "ADMIN", status: "DISABLED" } });
  await assert.rejects(dropSelf(), /another active workspace admin/);
  await db.workspaceMember.update({ where: successor, data: { status: "ACTIVE" } });
  await dropSelf();
  await denied(state());
  assert.equal((await dashboard(member, caseId)).selected.canApprove, true);
  await db.workspaceMember.update({ where: successor, data: { role: old.role } });
  console.log("PASS · Last active administrator protection and assignment handoff");
  await create("OUTBOX");
  await act("assign", { userId: member.userId, role: "PREPARER" });
  await act("confirm");
  await act("draft");
  const beforeEdit = await reminder();
  await act("edit", {
    reminderId: beforeEdit.id,
    text: "Thank you. " + beforeEdit.text,
  });
  await denied(act("approve", { reminderId: beforeEdit.id }));
  await decision("reject");
  await act("draft");
  await decision("approve");
  await denied(decision("approve"));
  await db.$disconnect();
  await runOutbox();
  await runOutbox();
  assert.equal((await reminder()).testInbox, true);
  assert.equal(
    await db.caseDeliveryEvent.count({ where: { status: "TEST_INBOX" } }),
    1,
  );
  const interruptedLink = (await act("draft")).link;
  await decision("approve");
  const job = await reminder();
  await db.caseReminder.update({
    where: { id: job.id },
    data: { status: "DISPATCHING", leaseUntil: new Date(0) },
  });
  await runOutbox();
  assert.equal((await reminder()).status, "UNKNOWN");
  await denied(decision("retry"));
  await denied(act("draft"));
  const review = { reminderId: job.id, reason: "Checked the local inbox. No receipt found." };
  await denied(act("reconcile", review, member));
  await assert.rejects(act("reconcile", { ...review, reason: " " }));
  await denied(act("reconcile", { ...review, reason: interruptedLink }));
  await act("reconcile", review);
  await denied(act("reconcile", review));
  await denied(open(interruptedLink));
  assert.equal((await reminder()).status, "REVIEWED");
  assert.ok((await state()).events.some((e) => e.message.includes(review.reason)));
  await act("draft");
  await runOutbox();
  assert.equal((await reminder()).status, "DRAFT");
  assert.equal(await db.caseDeliveryEvent.count({ where: { reminderId: job.id } }), 0);
  await decision("cancel");
  await create("STORAGE-RECOVERY");
  await act("confirm");
  const recoveryCookie = await open((await act("link")).link);
  const [first, second] = (await state()).items;
  const privateRoot = process.env.NEXUS_CASE_ROOT;
  const interrupted = randomUUID();
  // Use a file instead of a directory, producing a real storage error.
  const blockedPath = path.join(root, "blocked");
  fs.writeFileSync(blockedPath, "fixture");
  process.env.NEXUS_CASE_ROOT = blockedPath;
  await denied(file(recoveryCookie, first.id, "passport.pdf", interrupted));
  process.env.NEXUS_CASE_ROOT = privateRoot;
  assert.equal((await state()).items[0].uploadStatus, "FAILED");
  assert.equal((await state()).items[0].documents.length, 0);
  await file(recoveryCookie, first.id, "passport.pdf", interrupted);
  assert.equal((await state()).items[0].documents.length, 1);
  await file(recoveryCookie, second.id, "passport.pdf");
  assert.ok((await state()).findings.some((f) => f.kind === "DUPLICATE"));
  await file(recoveryCookie, second.id, "unreadable.pdf");
  const unclear = (await state()).findings.find(
    (f) => f.kind === "MANUAL_CHECK" && f.sources[0].page === 2,
  );
  assert.ok(unclear);
  const transcription = {
    documentId: unclear.sources[0].documentId,
    text: "No legible text on this page.",
  };
  await assert.rejects(act("transcribe", { ...transcription, page: 3 }));
  await act("transcribe", { ...transcription, page: 2 });
  assert.ok(
    (await state()).items[1].documents[0].facts.some(
      (f) => f.page === 2 && f.method === "MANUAL",
    ),
  );
  await denied(act("verify", { documentId: transcription.documentId }));
  const expiredLease = await db.caseUpload.create({
    data: {
      caseId,
      workspaceId,
      itemId: first.id,
      operation: randomUUID(),
      digest: "f".repeat(64),
      leaseUntil: new Date(0),
      provider: "local",
      status: "PENDING",
    },
  });
  await runOutbox();
  assert.equal(
    (await db.caseUpload.findUnique({ where: { id: expiredLease.id } })).status,
    "FAILED",
  );
  console.log(
    "PASS · Failed storage and recovery, cross-item duplicate, unreadable page, manual transcription and expired upload lease",
  );

  await create("LOCAL-RECOVERY");
  await act("confirm");
  await act("draft");
  await decision("approve");
  const unavailable = () => {
    throw new Error("Offline");
  };
  const retryId = (await reminder()).id;
  for (let n = 1; n <= 3; n++) {
    await db.caseReminder.update({
      where: { id: retryId },
      data: { nextAttempt: new Date(0) },
    });
    await runOutbox(undefined, unavailable);
    assert.equal((await reminder()).status, n === 3 ? "FAILED" : "APPROVED");
    assert.equal(
      await db.caseDeliveryEvent.count({ where: { reminderId: retryId } }),
      0,
    );
  }
  await decision("retry");
  await runOutbox();
  assert.equal((await reminder()).status, "DELIVERED");
  assert.equal(
    await db.caseAttempt.count({ where: { reminderId: retryId } }),
    4,
  );
  assert.equal(
    await db.caseDeliveryEvent.count({ where: { reminderId: retryId } }),
    1,
  );
  await create("WITHDRAWN");
  await act("confirm");
  const scoped2 = await open((await act("link")).link);
  await act("draft");
  await decision("approve");
  await file(scoped2, (await state()).items[0].id, "passport.pdf");
  await runOutbox();
  assert.equal((await reminder()).status, "CANCELLED");
  await act("draft");
  await decision("approve");
  const where = { workspaceId_userId: { workspaceId, userId } };
  await db.workspaceMember.update({ where, data: { status: "DISABLED" } });
  await denied(session(undefined, scoped2));
  await denied(dashboard(owner));
  await runOutbox();
  await db.workspaceMember.update({ where, data: { status: "ACTIVE" } });
  assert.equal((await reminder()).status, "CANCELLED");
  for (const status of ["ARCHIVED", "SUSPENDED"]) {
    await db.workspace.update({ where: { id: workspaceId }, data: { status } });
    await denied(dashboard(owner));
    await denied(session(undefined, scoped2));
  }
  await db.workspace.update({
    where: { id: workspaceId },
    data: { status: "ACTIVE" },
  });
  await db.user.update({
    where: { id: userId },
    data: { subscriptionExpiresAt: new Date(0) },
  });
  await denied(dashboard(owner));
  await db.user.update({
    where: { id: userId },
    data: { subscriptionExpiresAt: new Date(Date.now() + 86400000) },
  });
  await command(owner, { action: "settings", enabled: false });
  assert.equal((await dashboard(owner)).cases.length, 0);
  await denied(session(undefined, scoped2));
  await command(owner, { action: "settings", enabled: true });
  await denied(session(undefined, scoped2));
  process.env.NEXUS_IMMIGRATION = "off";
  await denied(dashboard(owner));
  console.log(
    "PASS · Approval, edit, rejection, cancellation, durable inbox, interruption, access withdrawal and off switch",
  );
  Object.assign(process.env, {
    NEXUS_IMMIGRATION: "on",
    NEXUS_CASE_REMOTE: "on",
    NEXUS_CASE_ORIGIN: "https://sandbox.example.test",
    NEXUS_CASE_DELIVERY: "whatsapp-sandbox",
    NEXUS_CASE_WA_WORKSPACE: workspaceId,
    NEXUS_CASE_WA_ACCOUNT: "123",
    NEXUS_CASE_WA_PHONE: "456",
    NEXUS_CASE_WA_TOKEN: randomUUID(),
    NEXUS_CASE_WA_VERSION: "v99.0",
    NEXUS_CASE_WA_RECIPIENT: "+6590000000",
    NEXUS_CASE_WA_TEMPLATE: "test_template",
    NEXUS_CASE_WA_LANGUAGE: "en",
    NEXUS_CASE_WA_SECRET: randomUUID(),
    NEXUS_CASE_WA_VERIFY: randomUUID(),
    NEXUS_CASE_WA_CONSENT: "approved-test-template",
  });
  const whatsapp = { channel: "WHATSAPP", contact: "+6590000000" };
  await create("SANDBOX", whatsapp);
  await act("confirm");
  await act("draft");
  await decision("approve");
  await runOutbox(async () => new Response(null, { status: 403 }));
  assert.equal((await reminder()).status, "FAILED");
  assert.equal((await reminder()).retryable, true);
  await decision("retry");
  let calls = 0;
  const ok = async (url, options) => {
    assert.equal(new URL(url).hostname, "graph.facebook.com");
    assert.ok(
      JSON.parse(
        options.body,
      ).template.components[0].parameters[0].text.includes(
        "https://sandbox.example.test/intake#",
      ),
    );
    calls++;
    return Response.json({ messages: [{ id: "fixture-provider-id" }] });
  };
  await runOutbox(ok);
  assert.equal((await reminder()).status, "ACCEPTED");
  const event = async (status, bad = false, id = "fixture-provider-id") => {
    const raw = Buffer.from(
      JSON.stringify({
        object: "whatsapp_business_account",
        entry: [
          {
            id: "123",
            changes: [
              {
                field: "messages",
                value: {
                  metadata: { phone_number_id: "456" },
                  statuses: [
                    {
                      status,
                      id,
                      recipient_id: "6590000000",
                    },
                  ],
                },
              },
            ],
          },
        ],
      }),
    );
    return callback(
      raw,
      bad
        ? "invalid"
        : "sha256=" +
            createHmac("sha256", process.env.NEXUS_CASE_WA_SECRET)
              .update(raw)
              .digest("hex"),
    );
  };
  await denied(event("delivered", true));
  await event("delivered");
  await event("delivered");
  await event("sent");
  assert.equal((await reminder()).status, "DELIVERED");
  assert.equal(
    await db.caseDeliveryEvent.count({
      where: { reminderId: (await reminder()).id },
    }),
    2,
  );
  await create("DELIVERY-FAILED", whatsapp);
  await act("confirm");
  await act("draft");
  await decision("approve");
  await runOutbox(async () => Response.json({ messages: [{ id: "fixture-rejected" }] }));
  await event("failed", false, "fixture-rejected");
  const terminal = await reminder();
  assert.equal(terminal.status, "FAILED");
  assert.equal(terminal.retryable, false);
  await denied(decision("retry"));
  await denied(decision("cancel"));
  await act("draft");
  await runOutbox(ok);
  assert.equal((await reminder()).status, "DRAFT");
  await decision("cancel");
  assert.equal((await state()).reminders.find(r => r.id === terminal.id).status, "FAILED");
  await create("CHANGED-TEMPLATE", whatsapp);
  await act("confirm");
  await act("draft");
  await decision("approve");
  process.env.NEXUS_CASE_WA_TEMPLATE = "changed";
  await runOutbox(ok);
  assert.equal((await reminder()).status, "CANCELLED");
  assert.equal(calls, 1);
  await create("AMBIGUOUS", whatsapp);
  await act("confirm");
  await act("draft");
  await decision("approve");
  await runOutbox(async () => Response.json({ messages: [] }));
  await runOutbox(ok);
  assert.equal(calls, 1);
  assert.equal((await reminder()).status, "UNKNOWN");
  const unknown = await reminder();
  await act("reconcile", { reminderId: unknown.id, reason: "Checked sandbox log and recorded the uncertainty." });
  await runOutbox(ok);
  assert.equal(calls, 1);
  assert.equal((await reminder()).status, "REVIEWED");
  assert.equal((await db.caseAttempt.findFirstOrThrow({ where: { reminderId: unknown.id } })).status, "UNKNOWN");
  console.log("PASS · Admin review of uncertain outcomes and fresh drafts after terminal provider failures");
  console.log(
    "PASS · Mocked WhatsApp acceptance, safe retry, signed callbacks, replay, ordering and uncertain response",
  );
} finally {
  await db.$disconnect();
  fs.rmSync(root, { recursive: true, force: true });
}
