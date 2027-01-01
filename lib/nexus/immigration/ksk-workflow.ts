import { decryptSecretStrict, encryptSecret } from "../../ai/crypto";
import { prisma } from "../../prisma";
import { checkSession, issue } from "./intake";
import { createPack } from "./pack";
import { caseAccess, caseOrigin, changeContent, ensure, recordEvent, stale, type Scope, type Tx } from "./policy";
import { currentItems, loadCase, packMatchesOrigin, summary, type RecordData } from "./rules";
import { kskConfirmation, kskConsultant, kskDemoAvailable, kskDemoVersion, kskEvidenceKey, kskFields, kskPeriod, kskResponseFor } from "./ksk";

type Notice = "initial" | "follow-up";
const receiptKey = (caseId: string, stage: Notice) => `ksk-${stage}-${caseId}`;

export async function deliverKskNotice(db: Tx, c: RecordData, stage: Notice, now: Date) {
  const scope = { caseId: c.id, workspaceId: c.workspaceId };
  ensure(kskDemoAvailable(c.workspaceId) && c.kskVersion === kskDemoVersion &&
    c.channel === "EMAIL" && /@example\.test$/i.test(c.contact), "KSK delivery is restricted to the local test inbox.", 403);
  caseOrigin();
  ensure((await caseAccess(db, scope, kskConsultant)).prepare);
  const missing = currentItems(c).filter(item => item.applicable && item.required && !item.currentId);
  if (!missing.length) return;
  const deadline = new Date(now.getTime() + kskPeriod);
  // The initial grant supports replacements and remains usable through the follow-up window.
  const ids = stage === "initial" ? undefined : missing.map(item => item.id);
  const expires = new Date(deadline.getTime() + (stage === "initial" ? kskPeriod : 0));
  const { grant, link } = await issue(db, c, kskConsultant, ids, false, expires);
  const request = stage === "initial" ? "Please upload" : "Following up on";
  const reminder = await db.caseReminder.create({ data: {
    ...scope, grantId: grant.id, revision: c.revision, itemIds: grant.itemIds as string[],
    text: `${request} ${missing.map(item => item.label).join(", ")}. Please send these by ${deadline.toISOString()}. Use the private upload link in this test inbox.`,
    recipient: c.contact, channel: c.channel, status: "DELIVERED", sealedLink: encryptSecret(link),
  } });
  await db.caseDeliveryEvent.create({ data: { key: receiptKey(c.id, stage), reminderId: reminder.id, status: "TEST_INBOX" } });
  if (stage === "initial") await db.immigrationCase.update({
    where: { id: c.id }, data: { kskDeadline: deadline, followUpAt: deadline, followUpBy: kskConsultant },
  });
  await recordEvent(db, scope, "system", stage === "initial"
    ? "Delivered the initial KSK request to the local test inbox and scheduled the 48-hour check."
    : "Delivered the single KSK follow-up for outstanding documents to the local test inbox.");
}

export async function followUpKsk(db: Tx, c: RecordData, now: Date) {
  const scope = { caseId: c.id, workspaceId: c.workspaceId };
  const initial = await db.caseDeliveryEvent.findUnique({ where: { key: receiptKey(c.id, "initial") }, include: { reminder: { include: { grant: true } } } });
  if (initial?.reminder.grant.revokedAt) {
    await recordEvent(db, scope, "system", "Skipped the KSK follow-up because the initial intake link was revoked.");
    return;
  }
  const missing = currentItems(c).filter(item => item.applicable && item.required && !item.currentId);
  if (!missing.length) {
    await recordEvent(db, scope, "system", "Stopped KSK reminders because all required documents were received.");
    return;
  }
  if (missing.some(item => item.uploads.some(upload => upload.status === "PENDING" && upload.leaseUntil > now))) {
    await db.immigrationCase.update({ where: { id: c.id }, data: { followUpAt: new Date(now.getTime() + 30_000), followUpBy: kskConsultant } });
    return;
  }
  if (!await db.caseDeliveryEvent.findUnique({ where: { key: receiptKey(c.id, "follow-up") } })) await deliverKskNotice(db, c, "follow-up", now);
}

export async function openKskInboxLink(db: Tx, scope: Scope, reminderId: string) {
  ensure(kskDemoAvailable(scope.workspaceId));
  const reminder = await db.caseReminder.findFirst({ where: {
    ...scope, id: reminderId, status: "DELIVERED", receipts: { some: { status: "TEST_INBOX" } },
  } });
  ensure(reminder?.sealedLink, "This test inbox link is unavailable.", 409);
  const link = decryptSecretStrict(reminder.sealedLink);
  ensure(link && link.startsWith(`${caseOrigin()}/intake#`), "This inbox link belongs to an earlier demo session.", 409);
  await checkSession(db, new URL(link).hash.slice(1), true);
  return link;
}

export async function prepareKskPack(db: Tx, scope: Scope) {
  const record = await db.immigrationCase.findUniqueOrThrow({
    where: { workspaceId_id: { workspaceId: scope.workspaceId, id: scope.caseId } }, include: loadCase,
  });
  if (record.kskVersion !== kskDemoVersion || !kskDemoAvailable(scope.workspaceId) || !summary(record).ready) return;
  const latest = await db.caseExport.findFirst({ where: { ...scope, revision: record.revision }, orderBy: { createdAt: "desc" } });
  if (latest && packMatchesOrigin(latest.manifest)) return latest.id;
  return createPack(db, scope, record, "system");
}

export async function submitKskConfirmation(cookie: string, input: unknown) {
  const confirmation = kskConfirmation.parse(input);
  return prisma.$transaction(async db => {
    const { g, scope, ksk } = await checkSession(db, cookie);
    ensure(ksk);
    ensure(g.record.revision === confirmation.revision, "Documents changed. Refresh this page and review the current questionnaire.", 409);
    const c = await db.immigrationCase.findUniqueOrThrow({
      where: { workspaceId_id: { workspaceId: scope.workspaceId, id: scope.caseId } }, include: loadCase,
    });
    const items = currentItems(c);
    ensure(!items.some(item => item.applicable && item.required && (!item.currentId || item.uploads.length)), "Finish uploading the requested documents before confirming.", 409);
    ensure(!kskResponseFor(c.kskResponse, items), "The current declaration has already been received.", 409);
    const missing = kskFields(items, c.applicant).filter(field => field.status === "missing").map(field => field.key);
    ensure(Object.keys(confirmation.answers).length === missing.length && missing.every(key => confirmation.answers[key]), "Answer each unsupported field and confirm the declaration.", 400);
    await changeContent(db, scope, c.revision);
    await db.immigrationCase.update({ where: { id: c.id }, data: {
      kskResponse: { evidenceKey: kskEvidenceKey(items), declaredAt: new Date().toISOString(), answers: confirmation.answers },
    } });
    await recordEvent(db, scope, "applicant", `Confirmed the ${kskDemoVersion} declaration and supplied ${missing.length} unsupported answer(s).`);
    await prepareKskPack(db, scope);
    return { ok: true };
  });
}

export async function approveKskPack(db: Tx, scope: Scope, c: RecordData, userId: string, packId: string) {
  ensure(userId === kskConsultant && kskDemoAvailable(c.workspaceId) && c.kskVersion === kskDemoVersion);
  ensure(summary(c).ready, "Finish the case review before final approval.", 409);
  const pack = await db.caseExport.findFirst({ where: { ...scope, revision: c.revision }, orderBy: { createdAt: "desc" } });
  ensure(pack?.id === packId && packMatchesOrigin(pack.manifest), stale, 409);
  if (c.kskApprovedPackId === pack.id) return;
  await db.immigrationCase.update({ where: { id: c.id }, data: {
    kskApprovedPackId: pack.id, kskApprovedRevision: c.revision, kskApprovedBy: userId, kskApprovedAt: new Date(),
  } });
  await recordEvent(db, scope, userId, `Recorded final consultant approval for KSK case revision ${c.revision}.`);
}
