import { decryptSecretStrict } from "../../ai/crypto";
import { prisma } from "../../prisma";
import { checkSession } from "./intake";
import { caseOrigin, changeContent, ensure, hash, recordEvent, type Scope, type Tx } from "./policy";
import { activeKskFields } from "./ksk-template";
import { currentItems, loadCase } from "./rules";
import { caseTemplate, kskConfirmation, kskWorkflowAvailable, kskEvidenceKey, kskFields, kskResponseFor } from "./ksk";

export async function openKskInboxLink(db: Tx, scope: Scope, reminderId: string) {
  ensure(kskWorkflowAvailable(scope.workspaceId));
  const reminder = await db.caseReminder.findFirst({ where: {
    ...scope, id: reminderId, status: "DELIVERED", receipts: { some: { status: "TEST_INBOX" } },
  } });
  ensure(reminder?.sealedLink, "This test inbox link is unavailable.", 409);
  const link = decryptSecretStrict(reminder.sealedLink);
  ensure(link && link.startsWith(`${caseOrigin()}/intake#`), "This inbox link belongs to an earlier demo session.", 409);
  await checkSession(db, new URL(link).hash.slice(1), true);
  return link;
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
    const corrections = confirmation.corrections ?? {};
    const active = activeKskFields(kskFields(items, c.applicant, caseTemplate(c.kskTemplate, c.kskVersion)), confirmation.answers, corrections);
    const missing = active.filter(field => field.status === "missing").map(field => field.key);
    const correctable = new Set(active.filter(field => field.status !== "missing").map(field => field.key));
    ensure(Object.keys(confirmation.answers).length === missing.length && missing.every(key => confirmation.answers[key]) &&
      Object.keys(corrections).every(key => correctable.has(key)),
      "Answer the displayed missing fields and confirm the declaration.", 400);
    await changeContent(db, scope, c.revision);
    await db.immigrationCase.update({ where: { id: c.id }, data: {
      kskResponse: { evidenceKey: kskEvidenceKey(items), declaredAt: new Date().toISOString(), answers: confirmation.answers, corrections },
    } });
    for (const field of active.filter(field => Object.hasOwn(corrections, field.key))) {
      const sources = field.sources.map(({ documentId, page }) => ({ documentId, page }));
      await db.caseFinding.create({ data: {
        ...scope, key: hash(JSON.stringify(["applicant-correction", c.revision, field.key])),
        kind: "APPLICANT_CORRECTION", message: `Applicant proposed a correction to ${field.label}. Compare it with the cited evidence.`, sources,
      } });
      await db.caseDocument.updateMany({
        where: { ...scope, id: { in: sources.map(source => source.documentId) } },
        data: { verifiedAt: null, verifiedBy: null },
      });
    }
    await recordEvent(db, scope, "applicant", `Confirmed the ${c.kskVersion} declaration and supplied ${missing.length} unsupported answer(s).`);
    return { ok: true };
  });
}
