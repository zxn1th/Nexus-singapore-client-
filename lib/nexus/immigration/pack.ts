import type { CaseDocument } from "@prisma/client";
import { zip } from "../office/ooxml";
import { prisma } from "../../prisma";
import {
  caseAccess,
  caseOrigin,
  caseRoot,
  storageMode,
  CaseError,
  ensure,
  hash,
  recordEvent,
  type Tx,
  type Scope,
} from "./policy";
import {
  createCaseStore,
  type EvidencePage,
  type EvidenceFact,
} from "./evidence";
import { currentItems, summary, loadCase, packMatchesOrigin, type RecordData } from "./rules";
import type { Finding } from "./types";
import { requireReviewApproval } from "./review-approval";
import { caseTemplate, kskFields, kskResponseFor } from "./ksk";

import { coverLetter } from "./cover-letter";
import { activeKskFields } from "./ksk-template";

export async function original(doc: CaseDocument) {
  ensure(
    storageMode() === doc.storage,
    "Restore access to the original storage provider.",
    503,
  );
  try {
    const store = createCaseStore(caseRoot(), doc.workspaceId, doc.caseId);
    const data = await store.get(doc.id);
    ensure(
      doc.providerId === (await store.providerId(doc.id)) &&
        hash(data) === doc.digest,
    );
    return data;
  } catch {
    throw new CaseError(
      "Original unavailable. Check storage access and integrity.",
      503,
    );
  }
}
export async function documentRead(
  workspaceId: string,
  userId: string,
  id: string,
  page?: number,
) {
  const doc = await prisma.caseDocument.findFirst({
    include: { item: { select: { label: true } } },
    where: {
      workspaceId,
      id,
      item: { record: { assignments: { some: { userId } } } },
    },
  });
  ensure(doc);
  const scope = { workspaceId, caseId: doc.caseId };
  await caseAccess(prisma, scope, userId);
  const data = await original(doc);
  await caseAccess(prisma, scope, userId);
  const pages = doc.pages as EvidencePage[];
  if (page !== undefined) {
    ensure(Number.isInteger(page) && pages[page - 1]);
    return {
      page,
      pages: pages.length,
      text: pages[page - 1].text,
      mime: doc.mime,
    };
  }
  const label = doc.item.label.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 50);
  return { data, mime: doc.mime, filename: `${label}-v${doc.version}-${doc.id}` };
}

function manifest(c: RecordData, actorId: string) {
  ensure(summary(c).ready, "Finish review before exporting.", 409);
  const url =
    caseOrigin() +
    "/api/workspaces/" +
    encodeURIComponent(c.workspaceId) +
    "/immigration/documents/";
  const documents = currentItems(c).flatMap((i) =>
    i.documents
      .filter((d) => i.applicable && d.id === i.currentId && d.verifiedAt)
      .map((d) => ({
        item: i.label,
        id: d.id,
        version: d.version,
        sha256: d.digest,
        original: url + d.id,
        verifiedBy: d.verifiedBy,
        verifiedAt: d.verifiedAt!.toISOString(),
        facts: (d.facts as EvidenceFact[]).map((f) => ({
          ...f,
          citation: url + d.id + "?page=" + f.page,
        })),
      })),
  );
  const included = new Set(documents.map(doc => doc.id));
  const resolutions = c.findings.filter(f =>
    (f.sources as Finding["sources"]).some(source => included.has(source.documentId))
  ).map((f) => ({
    kind: f.kind,
    message: f.message,
    reason: f.reason,
    reviewer: f.resolvedBy,
    at: f.resolvedAt?.toISOString() ?? null,
    sources: (f.sources as Finding["sources"]).filter(source => included.has(source.documentId)).map((s) => ({
      ...s,
      version:
        c.items.flatMap((i) => i.documents).find((d) => d.id === s.documentId)
          ?.version ?? null,
      citation: url + s.documentId + "?page=" + s.page,
    })),
  }));
  const checklist = currentItems(c).map(
    ({ label, required, applicable, source, checkedAt, category }) => ({
      label,
      required,
      applicable,
      source,
      checkedAt,
      category,
    }),
  );
  const template = caseTemplate(c.kskTemplate, c.kskVersion);
  const response = kskResponseFor(c.kskResponse, currentItems(c));
  const fields = activeKskFields(kskFields(currentItems(c), c.applicant, template), response?.answers ?? {}, response?.corrections ?? {});
  return {
    manifestVersion: 2,
    reference: c.reference,
    applicant: c.applicant,
    profile: c.intakeProfile,
    revision: c.revision,
    createdAt: new Date().toISOString(),
    actorId,
    checklistVersion: c.checklistVersion,
    confirmedBy: c.confirmedBy,
    checklist,
    documents,
    resolutions,
    ...(c.kskVersion && { supportingNote: template.supportingNote ?? "", ksk: {
      version: c.kskVersion,
      declaration: template.declaration,
      client: response,
      fields: fields.map(field => ({
        ...field, sources: field.sources.map(source => ({ ...source, citation: url + source.documentId + "?page=" + source.page })),
      })),
    } }),
    nonblocking: currentItems(c)
      .filter(
        (i) =>
          i.applicable &&
          !i.required &&
          !documents.some((d) => d.id === i.currentId),
      )
      .map((i) => i.label + " omitted from verified summary"),
  };
}
export async function createPack(
  db: Tx,
  scope: Scope,
  c: RecordData,
  userId: string,
) {
  const snapshot = manifest(c, userId);
  const pack = await db.caseExport.create({
    data: {
      ...scope,
      revision: c.revision,
      actorId: userId,
      manifest: snapshot,
    },
  });
  await recordEvent(
    db,
    scope,
    userId,
    "Prepared review pack draft for revision " + c.revision + ".",
  );
  return pack.id;
}
export async function downloadPack(
  workspaceId: string,
  userId: string,
  id: string,
) {
  const pack = await prisma.caseExport.findFirst({
    where: { workspaceId, id, record: { assignments: { some: { userId } } } },
    include: { record: { include: loadCase } },
  });
  ensure(pack);
  const scope = { workspaceId, caseId: pack.caseId };
  ensure(
    (await caseAccess(prisma, scope, userId)).review &&
      pack.revision === pack.record.revision &&
      summary(pack.record).ready,
  );
  const approval = await requireReviewApproval(prisma, scope, pack.revision, pack.id);
  const m = pack.manifest as ReturnType<typeof manifest>;
  ensure(
    packMatchesOrigin(pack.manifest),
    "The server address changed. Export a fresh pack.",
    409,
  );
  const title = `${m.reference} · Revision ${m.revision} · ${m.createdAt}`;
  const watermark = m.ksk ? "SYNTHETIC KSK DEMO · For consultant rehearsal only" : null;
  const index = [
    ...(watermark ? [watermark] : []),
    title,
    "Consultant review only. A downloaded snapshot may become outdated.",
    "Sign in to Nexus to open original versions and cited pages.",
    "See evidence.json for checklist sources, dates, document checksums and reviewer decisions.",
    "",
    "VERIFIED EVIDENCE",
  ];
  const draft = [
    ...(watermark ? [watermark] : []),
    title,
    "Draft supporting notes for review. Verify against the cited originals before use.",
    "",
  ];
  for (const d of m.documents) {
    index.push("", d.item + " v" + d.version + " · " + d.original);
    for (const f of d.facts) {
      const value =
        f.field === "amountCents"
          ? "Amount " + (Number(f.value) / 100).toFixed(2)
          : f.field + " = " + f.value;
      const note = `${d.item} v${d.version}, page ${f.page} · ${value} · ${f.citation}`;
      index.push(note);
      draft.push(note);
    }
  }
  index.push(
    "",
    "RESOLUTION HISTORY",
    ...m.resolutions.map((r) =>
      [
        r.message,
        r.reason,
        r.at,
        ...r.sources.map((s) => "v" + s.version + " " + s.citation),
      ].join("\n"),
    ),
    "",
    "OPTIONAL ITEMS",
    ...m.nonblocking,
  );
  await prisma.$transaction(async db => {
    ensure((await caseAccess(db, scope, userId)).review);
    const latest = await db.immigrationCase.findUnique({
      where: { workspaceId_id: { workspaceId, id: pack.caseId } }, include: loadCase,
    });
    ensure(latest?.revision === pack.revision && summary(latest).ready, "Case evidence changed. Review the current revision.", 409);
    await requireReviewApproval(db, scope, pack.revision, pack.id);
  });
  return {
    revision: m.revision,
    bytes: zip([
      { path: "INDEX.txt", content: index.join("\n") },
      { path: "cover-letter.txt", content: coverLetter(m) },
      { path: "draft.txt", content: draft.join("\n") },
      { path: "evidence.json", content: JSON.stringify({ ...m, approval: { approvedBy: approval.approvedBy, approvedAt: approval.approvedAt.toISOString(), revision: approval.revision } }, null, 2) },
    ]),
  };
}
