import { setTimeout as delay } from "node:timers/promises";
import { randomBytes } from "node:crypto";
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
) {
  ensure(c.confirmedAt, "Confirm the checklist first.", 409);
  const candidates = currentItems(c)
    .filter((i) => i.applicable)
    .map((i) => i.id);
  const itemIds = ids ?? candidates;
  ensure(
    itemIds.length && itemIds.every((id) => candidates.includes(id)),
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
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  await recordEvent(
    db,
    scope,
    userId,
    "Issued a one-hour upload link for " + itemIds.length + " item(s).",
  );
  return { grant, link: caseOrigin() + "/intake#" + token };
}

export async function checkSession(db: Tx, key: string, byToken = false) {
  ensure(/^[a-zA-Z0-9_-]{43}$/.test(key), invalid, 403);
  const g = await db.caseUploadGrant.findUnique({
    where: byToken ? { verifier: hash(key) } : { sessionHash: hash(key) },
    include: {
      record: {
        select: {
          checklistVersion: true,
          confirmedAt: true,
          items: {
            select: {
              id: true,
              checklistVersion: true,
              label: true,
              applicable: true,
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
      g.record.confirmedAt &&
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
  return { g, scope, items };
}
export async function session(token: string | undefined, cookie: string) {
  return prisma.$transaction(async (db) => {
    const { g, scope, items } = await checkSession(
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
      await recordEvent(db, scope, "applicant", "Opened the upload page.");
    }
    const data: Intake = {
      items: items.map(({ id, label }) => ({ id, label })),
      expiresAt: g.expiresAt.toISOString(),
      fixtures: fixtureMode() ? Object.keys(syntheticFixtures()) : [],
      local: process.env.NEXUS_CASE_REMOTE !== "on",
    };
    return { sessionId, data };
  });
}

export async function flagIssues(
  db: Tx,
  scope: Scope,
  docId: string,
  issues: string[],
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
    const key = hash(JSON.stringify(flag));
    if (c.findings.some((f) => f.key === key)) continue;
    await db.caseFinding.create({ data: { ...scope, key, ...flag } });
    await db.caseDocument.updateMany({
      where: { ...scope, id: { in: flag.sources.map((s) => s.documentId) } },
      data: { verifiedAt: null, verifiedBy: null },
    });
  }
}
async function itemAccess(db: Tx, cookie: string, itemId: string) {
  const { scope, items } = await checkSession(db, cookie);
  const item = items.find((i) => i.id === itemId);
  ensure(item, invalid, 403);
  return { scope, item };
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
) {
  const { scope, item } = await itemAccess(prisma, cookie, itemId);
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
  if (existing?.status === "STORED") return { ok: true, duplicate: true };
  // Bound and validate untrusted input before it can affect an existing case.
  const parsed = await scanAndExtract(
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
    if (prior?.status === "STORED") return null;
    if (prior?.status === "PENDING" && prior.leaseUntil > new Date())
      return { waiting: prior.id };
    ensure(
      item.currentId === refreshed.item.currentId,
      "A newer file arrived. Check before replacing it.",
      409,
    );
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
  if (!job) return { ok: true, duplicate: true };
  // The first request owns the write. Concurrent copies wait briefly for its receipt.
  if ("waiting" in job) {
    for (let i = 0; i < 25; i++) {
      await delay(100);
      const stored = await prisma.caseUpload.findUnique({
        where: { id: job.waiting },
        select: { status: true },
      });
      if (stored?.status === "STORED") {
        await itemAccess(prisma, cookie, itemId);
        return { ok: true, duplicate: true };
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
  return { ok: true, duplicate: false };
}
