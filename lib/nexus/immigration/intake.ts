import { localAIEnabled } from "./assistant-model";
import { setTimeout as delay } from "node:timers/promises";
import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../../prisma";
import {
  CaseError,
  caseAccess,
  ensure,
  hash,
  caseOrigin,
  caseRoot,
  storageMode,
  fixtureMode,
  changeContent,
  recordEvent,
  type Scope,
  type Tx,
} from "./policy";
import { currentItems, loadCase, type RecordData } from "./rules";
import {
  compareEvidence,
  createCaseStore,
  scanAndExtract,
  syntheticFixtures,
  type EvidenceFact,
  type EvidenceFinding,
} from "./evidence";
import { documentLabel, extractFacts } from "./evidence/rules";
import { original } from "./pack";
import { caseTemplate, kskWorkflowAvailable, kskFields, kskResponseFor, kskSavedResponse } from "./ksk";
import type { Intake } from "./types";

const secret = () => randomBytes(32).toString("base64url");
const invalid =
  "This upload link is unavailable. Request a new one from your consultant.";
const scopeOf = (g: Scope) => ({
  workspaceId: g.workspaceId,
  caseId: g.caseId,
});
export async function issue(
  db: Tx,
  c: RecordData,
  userId: string,
  ids?: string[],
  questionnaire = false,
  expiresAt = new Date(Date.now() + 3600000),
) {
  if (questionnaire) {
    ensure(!c.confirmedAt && c.checklistVersion === 1 && !c.intakeProfile,
      "Only a new, unedited checklist can receive a questionnaire.", 409);
  } else ensure(c.confirmedAt, "Confirm the checklist first.", 409);
  const candidates = currentItems(c)
    .filter((i) => i.applicable)
    .map((i) => i.id);
  // Empty scope is reserved for a one-time questionnaire. It grants no file access.
  const itemIds = questionnaire ? [] : ids ?? candidates;
  ensure(
    questionnaire || (itemIds.length && itemIds.every((id) => candidates.includes(id))),
    "Check the selected items.",
    400,
  );
  const token = secret();
  const scope = { workspaceId: c.workspaceId, caseId: c.id };
  const grant = await db.caseUploadGrant.create({
    data: {
      ...scope,
      verifier: hash(token),
      issuedBy: userId,
      checklistVersion: c.checklistVersion,
      itemIds,
      expiresAt,
    },
  });
  await recordEvent(
    db,
    scope,
    userId,
    questionnaire ? "Issued a one-hour questionnaire link." : c.kskVersion
      ? `Issued a private KSK intake link for ${itemIds.length} item(s), valid until ${expiresAt.toISOString()}.`
      : "Issued a one-hour upload link for " + itemIds.length + " item(s).",
  );
  return { grant, link: caseOrigin() + "/intake#" + token };
}

export async function checkSession(db: Tx, key: string, byToken = false) {
  ensure(/^[a-zA-Z0-9_-]{43}$/.test(key), invalid, 403);
  const g = await db.caseUploadGrant.findUnique({
    where: byToken ? { verifier: hash(key) } : { sessionHash: hash(key) },
    include: {
      reminders: {
        select: { workflowStage: true, receipts: { select: { key: true } } },
      },
      record: {
        select: {
          checklistVersion: true,
          confirmedAt: true,
          revision: true,
          kskVersion: true,
          items: {
            select: {
              id: true,
              checklistVersion: true,
              label: true,
              applicable: true,
              required: true,
              currentId: true,
            },
            orderBy: { position: "asc" },
          },
        },
      },
    },
  });
  ensure(
    g &&
      !g.revokedAt &&
      g.expiresAt > new Date() &&
      (!g.record.kskVersion || kskWorkflowAvailable(g.workspaceId)) &&
      (Array.isArray(g.itemIds) && (g.itemIds.length ? !!g.record.confirmedAt : !g.record.confirmedAt && g.checklistVersion === 1)) &&
      g.record.checklistVersion === g.checklistVersion,
    invalid,
    403,
  );
  const scope = scopeOf(g);
  const actor = await caseAccess(db, scope, g.issuedBy);
  ensure(actor.prepare, invalid, 403);
  const items = g.record.items.filter(
    (i) =>
      i.applicable &&
      i.checklistVersion === g.checklistVersion &&
      (g.itemIds as string[]).includes(i.id),
  );
  const uploadOnly = g.reminders.some(reminder => reminder.workflowStage === "follow-up" ||
    reminder.receipts.some(receipt => receipt.key === "ksk-follow-up-" + g.caseId));
  const coversRequired = g.record.items.every(item =>
    !item.applicable || !item.required || item.checklistVersion !== g.checklistVersion || items.some(scoped => scoped.id === item.id)
  );
  return {
    g, scope, items,
    ksk: !!g.record.kskVersion && !uploadOnly && coversRequired,
    questionnaire: (g.itemIds as string[]).length === 0,
  };
}
export async function session(token: string | undefined, cookie: string) {
  return prisma.$transaction(async (db) => {
    const { g, scope, items, questionnaire, ksk } = await checkSession(
      db,
      token ?? cookie,
      token !== undefined,
    );
    const sessionId = token !== undefined ? secret() : cookie;
    if (token !== undefined) {
      await db.caseUploadGrant.update({
        where: { id: g.id },
        data: { sessionHash: hash(sessionId) },
      });
      await recordEvent(db, scope, "applicant", questionnaire ? "Opened the questionnaire." : "Opened the upload page.");
    }
    const data: Intake = {
      ...(questionnaire && { questionnaire, localAI: localAIEnabled() }),
      items: items.map(({ id, label }) => ({ id, label })),
      expiresAt: g.expiresAt.toISOString(),
      fixtures: !questionnaire && fixtureMode() ? Object.keys(syntheticFixtures()) : [],
      local: process.env.NEXUS_CASE_REMOTE !== "on",
    };
    if (ksk) {
      const c = await db.immigrationCase.findUniqueOrThrow({ where: { id: scope.caseId }, include: loadCase });
      const all = currentItems(c);
      const template = caseTemplate(c.kskTemplate, c.kskVersion);
      const saved = kskSavedResponse(c.kskResponse);
      data.ksk = {
        revision: c.revision, version: c.kskVersion!, declaration: template.declaration,
        fields: kskFields(all, c.applicant, template).map(field => ({
          ...field, sources: field.sources.map(({ label, page, version, value, method, confidence }) => ({ label, page, version, value, method, confidence })),
        })),
        canConfirm: !all.some(item => item.applicable && item.required && (!item.currentId || item.uploads.length)),
        confirmed: !!kskResponseFor(c.kskResponse, all),
        answers: saved?.answers ?? {},
        corrections: saved?.corrections ?? {},
      };
    }
    return { sessionId, data };
  });
}

export async function flagIssues(
  db: Tx,
  scope: Scope,
  docId: string,
  issues: string[],
  restored = false,
) {
  const c = await db.immigrationCase.findUniqueOrThrow({
    where: {
      workspaceId_id: { workspaceId: scope.workspaceId, id: scope.caseId },
    },
    include: loadCase,
  });
  const docs = currentItems(c).flatMap((i) =>
    i.documents.filter((d) => d.id === i.currentId),
  );
  const flags: EvidenceFinding[] = compareEvidence(
    docs.map((d) => ({ id: d.id, facts: d.facts as EvidenceFact[] })),
    c.applicant,
  );
  if (c.kskVersion) {
    const items = currentItems(c);
    const fields = kskFields(items, c.applicant, caseTemplate(c.kskTemplate, c.kskVersion));
    const changes: Prisma.ImmigrationCaseUpdateInput = {};
    for (const field of fields.filter(value => value.status === "conflict" && value.sources.some(source => source.documentId === docId))) {
      flags.push({ kind: "KSK_FIELD_CONFLICT", message: `${field.label} has conflicting evidence. Review the cited pages.`,
        sources: field.sources.map(({ documentId, page }) => ({ documentId, page })) });
    }
    const extracted = fields.filter(value => value.status === "evidence" && value.sources.some(source => source.documentId === docId));
    if (extracted.length) await recordEvent(db, scope, "system", `Prefilled ${extracted.map(field => field.label).join(", ")} from current document evidence.`);
    const saved = kskSavedResponse(c.kskResponse);
    if (saved?.evidenceKey) {
      changes.kskResponse = { ...saved, evidenceKey: "" };
      await recordEvent(db, scope, "system", "Requested fresh client confirmation after the evidence changed.");
    }
    if (items.every(item => !item.applicable || !item.required || item.currentId)) {
      await db.caseWorkflowJob.updateMany({
        where: { ...scope, kind: { in: ["FOLLOWUP_DUE", "PREPARE_REMINDER"] }, status: { in: ["PENDING", "RUNNING", "FAILED"] } },
        data: { status: "CANCELLED", leaseUntil: null, lastError: "All required documents were received." },
      });
      if (c.followUpAt) {
        changes.followUpAt = null;
        changes.followUpBy = null;
      }
      const message = "Stopped KSK reminders because all required documents were received.";
      if (!await db.caseEvent.findFirst({ where: { ...scope, message } })) await recordEvent(db, scope, "system", message);
    }
    if (Object.keys(changes).length) await db.immigrationCase.update({ where: { id: c.id }, data: changes });
  }
  for (const message of issues)
    flags.push({
      kind: "MANUAL_CHECK",
      message,
      sources: [
        {
          documentId: docId,
          page: Number(/^Page (\d+)/.exec(message)?.[1] || 1),
        },
      ],
    });
  const doc = docs.find((d) => d.id === docId)!;
  for (const other of docs)
    if (other.id !== docId && doc.digest === other.digest) {
      flags.push({
        kind: "DUPLICATE",
        message: "The same file was supplied for different checklist items.",
        sources: [
          { documentId: docId, page: 1 },
          { documentId: other.id, page: 1 },
        ],
      });
    }
  for (const flag of flags) {
    const base = hash(JSON.stringify(flag));
    const previous = c.findings.filter(f => f.key === base || f.key.startsWith(base + ":"));
    if (previous.length && (!restored || !flag.sources.some(s => s.documentId === docId) || previous.some(f => !f.resolvedAt))) continue;
    // Keep past resolutions on record. A restored original needs fresh review.
    const key = previous.length ? base + ":" + c.revision : base;
    await db.caseFinding.create({ data: { ...scope, key, ...flag } });
    if (c.kskVersion) await recordEvent(db, scope, "system", `Raised document finding: ${flag.message}`);
    await db.caseDocument.updateMany({
      where: { ...scope, id: { in: flag.sources.map((s) => s.documentId) } },
      data: { verifiedAt: null, verifiedBy: null },
    });
  }
}
async function itemAccess(db: Tx, cookie: string, itemId: string) {
  const { scope, items, g } = await checkSession(db, cookie);
  const item = items.find((i) => i.id === itemId);
  ensure(item, invalid, 403);
  return { scope, item, revision: g.record.revision };
}
async function revise(db: Tx, scope: Scope) {
  const c = await db.immigrationCase.findUniqueOrThrow({
    where: {
      workspaceId_id: { workspaceId: scope.workspaceId, id: scope.caseId },
    },
    select: { revision: true },
  });
  await changeContent(db, scope, c.revision);
}
export async function upload(
  cookie: string,
  itemId: string,
  operation: string,
  bytes: Buffer,
  filename: string,
  mime: string,
  restoreToken?: string,
): Promise<{ ok: true; duplicate: boolean; restoreToken?: string; restored?: boolean }> {
  const automatic = itemId === "auto";
  let detected: Awaited<ReturnType<typeof scanAndExtract>> | undefined;
  if (automatic) {
    const { items } = await checkSession(prisma, cookie);
    ensure(items.length && !restoreToken);
    detected = await scanAndExtract(bytes, filename, mime, fixtureMode() ? "fixture" : "clamav")
      .catch(() => { throw new CaseError("File could not be checked. Use a supported document.", 422); });
    const label = documentLabel(detected.pages);
    const match = items.find(i => i.label === label);
    ensure(match, "No clear match. Choose the requested document type below.", 422);
    itemId = match.id;
  }
  const initial = await itemAccess(prisma, cookie, itemId);
  const { scope, item } = initial;
  ensure(
    /^[a-zA-Z0-9_-]{12,100}$/.test(operation),
    "Supply an upload request ID.",
    400,
  );
  const digest = hash(bytes);
  const conflict =
    "This request ID has already been used with a different file.";
  const provider = storageMode();
  const busy = "An upload is in progress. Retry shortly.";
  const key = { caseId: scope.caseId, operation };
  const existing = (
    await prisma.caseUploadOperation.findUnique({
      where: { caseId_operation: key },
      include: { upload: true },
    })
  )?.upload;
  ensure(
    !existing || (existing.itemId === itemId && existing.digest === digest),
    conflict,
    409,
  );
  // A receipt discloses no document identifiers. Confirmation only applies to
  // this session, the selected bytes and the case revision the applicant saw.
  const receipt = (id: string, access: typeof initial) => ({
    ok: true as const,
    duplicate: true,
    ...(!automatic && id !== access.item.currentId ? {
      restoreToken: hash(JSON.stringify([cookie, itemId, digest, access.item.currentId, access.revision])),
    } : {}),
  });
  if (existing?.status === "STORED") return receipt(existing.id, initial);
  const stale = "The case changed. Select the file again and check before replacing it.";
  if (restoreToken) {
    const doc = await prisma.caseDocument.findFirst({ where: { ...scope, itemId, digest } });
    ensure(doc && receipt(doc.id, initial).restoreToken === restoreToken, stale, 409);
    await original(doc);
  }
  // Bound and validate untrusted input before it can affect an existing case.
  const parsed = detected ? { ...detected, ...extractFacts(detected.pages, item.label) } : await scanAndExtract(
    bytes,
    filename,
    mime,
    fixtureMode() ? "fixture" : "clamav",
    item.label,
  ).catch(async () => {
    await prisma.$transaction(async (db) => {
      await itemAccess(db, cookie, itemId);
      await recordEvent(
        db,
        scope,
        "system",
        item.label +
          " rejected during upload checks. No document accepted. Use a supported file and retry.",
      );
    });
    throw new CaseError(
      fixtureMode()
        ? "File rejected. Use a supplied synthetic PDF, PNG or JPEG."
        : "Could not safely scan or read this file. Try a valid PDF, PNG or JPEG or contact the consultant.",
      422,
    );
  });
  const category = documentLabel(parsed.pages);
  if (category && category.toLowerCase() !== item.label.toLowerCase())
    parsed.issues.push("Page 1 appears to be a " + category + ". Check the selected document type.");
  const job = await prisma.$transaction(async (db) => {
    const refreshed = await itemAccess(db, cookie, itemId);
    const op = (
      await db.caseUploadOperation.findUnique({
        where: { caseId_operation: key },
        include: { upload: true },
      })
    )?.upload;
    ensure(
      !op || (op.itemId === itemId && op.digest === digest),
      conflict,
      409,
    );
    const prior = await db.caseUpload.findUnique({
      where: { itemId_digest: { itemId, digest } },
    });
    if (prior && !op) {
      await db.caseUploadOperation.create({
        data: { ...key, originalOperation: prior.operation },
      });
    }
    if (prior?.status === "STORED") {
      const match = receipt(prior.id, refreshed);
      if (!restoreToken || op) return { receipt: match };
      ensure(match.restoreToken === restoreToken, stale, 409);
      ensure(!(await db.caseUpload.findFirst({
        where: { itemId, status: "PENDING", leaseUntil: { gt: new Date() } },
      })), busy, 409);
      await changeContent(db, scope, refreshed.revision);
      await db.caseUpload.updateMany({
        where: { itemId, status: { in: ["PENDING", "FAILED"] } },
        data: { status: "SUPERSEDED" },
      });
      const doc = await db.caseDocument.update({
        where: { id: prior.id, itemId, digest },
        data: { verifiedAt: null, verifiedBy: null },
      });
      await db.checklistItem.update({ where: { id: itemId }, data: { currentId: doc.id } });
      await flagIssues(db, scope, doc.id, parsed.issues, true);
      await recordEvent(db, scope, "applicant", "Restored " + item.label + " v" + doc.version + " for review.");
      return { receipt: { ok: true as const, duplicate: true, restored: true } };
    }
    ensure(!restoreToken, stale, 409);
    if (prior?.status === "PENDING" && prior.leaseUntil > new Date())
      return { waiting: prior.id };
    ensure(
      item.currentId === refreshed.item.currentId,
      "A newer file arrived. Check before replacing it.",
      409,
    );
    ensure(!automatic || !refreshed.item.currentId,
      "A file already exists for this item. Choose the document type below to replace it.", 409);
    const pending = await db.caseUpload.findFirst({
      where: { itemId, status: "PENDING", leaseUntil: { gt: new Date() } },
    });
    ensure(!pending, busy, 409);
    ensure(
      !prior || prior.provider === provider,
      "Storage configuration changed. Contact the consultant.",
      409,
    );
    const leaseUntil = new Date(Date.now() + 120000);
    await revise(db, scope);
    await db.caseUpload.updateMany({
      where: { itemId, status: { in: ["PENDING", "FAILED"] } },
      data: { status: "SUPERSEDED" },
    });
    await recordEvent(
      db,
      scope,
      "applicant",
      (prior ? "Retrying " : "Storing ") + item.label + ".",
    );
    return prior
      ? db.caseUpload.update({
          where: { id: prior.id },
          data: { status: "PENDING", leaseUntil },
        })
      : db.caseUpload.create({
          data: {
            ...scope,
            itemId,
            digest,
            operation,
            provider,
            status: "PENDING",
            leaseUntil,
            aliases: { create: { operation } },
          },
        });
  });
  if ("receipt" in job) {
    ensure(job.receipt, busy, 409);
    return job.receipt;
  }
  // The first request owns the write. Concurrent copies wait briefly for its receipt.
  if ("waiting" in job) {
    for (let i = 0; i < 25; i++) {
      await delay(100);
      const stored = await prisma.caseUpload.findUnique({
        where: { id: job.waiting },
        select: { status: true },
      });
      if (stored?.status === "STORED") {
        return receipt(job.waiting, await itemAccess(prisma, cookie, itemId));
      }
      if (stored?.status !== "PENDING") break;
    }
    throw new CaseError(busy, 409);
  }
  const claim = { id: job.id, leaseUntil: job.leaseUntil, status: "PENDING" };
  try {
    const store = createCaseStore(caseRoot(), scope.workspaceId, scope.caseId);
    await itemAccess(prisma, cookie, itemId);
    await store.put(job.id, bytes);
    const providerId = await store.providerId(job.id);
    ensure(
      providerId && hash(await store.get(job.id)) === digest,
      "Could not confirm storage.",
      503,
    );
    await prisma.$transaction(async (db) => {
      const refreshed = await itemAccess(db, cookie, itemId);
      ensure(
        job.leaseUntil > new Date() &&
          item.currentId === refreshed.item.currentId &&
          (
            await db.caseUpload.updateMany({
              where: claim,
              data: { status: "STORED" },
            })
          ).count === 1,
        busy,
        409,
      );
      await revise(db, scope);
      const version = 1 + (await db.caseDocument.count({ where: { itemId } }));
      const { pages, facts, scan, issues } = parsed;
      await db.caseDocument.create({
        data: {
          ...scope,
          itemId,
          id: job.id,
          version,
          mime,
          digest,
          storage: provider,
          providerId,
          scan,
          pages,
          facts,
          expiresOn: facts.filter(f => f.field === "expiry").map(f => f.value).sort()[0] ?? null,
        },
      });
      await db.checklistItem.update({
        where: { id: itemId },
        data: { currentId: job.id },
      });
      await flagIssues(db, scope, job.id, issues);
      await recordEvent(
        db,
        scope,
        "applicant",
        `Received ${item.label} v${version} for review.`,
      );
    });
  } catch (e) {
    await prisma.$transaction(async (db) => {
      if (
        (
          await db.caseUpload.updateMany({
            where: claim,
            data: { status: "FAILED" },
          })
        ).count
      )
        await recordEvent(
          db,
          scope,
          "system",
          item.label +
            " could not be stored. Check storage access and retry the upload.",
        );
    });
    throw e instanceof CaseError
      ? e
      : new CaseError(
          "Storage could not be confirmed. Retry the same file or contact your consultant.",
          503,
        );
  }
  return { ok: true, duplicate: false, ...(automatic && { matched: item.label }) };
}
