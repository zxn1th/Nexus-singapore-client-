import { prisma } from "../../prisma";
import { suggestProfile } from "./assistant-model";
import { caseAccess, ensure, stale, type Actor } from "./policy";
import { profileSchema } from "./profile";
import type { EvidencePage } from "./evidence";

// A model can point to a literal excerpt. Only the existing reviewer workflow
// can resolve a discrepancy or verify a document.
export async function reviewEmployment(actor: Actor, caseId: string, revision: number) {
  const { workspaceId, userId } = actor;
  const scope = { caseId, workspaceId };
  async function current() {
    ensure((await caseAccess(prisma, scope, userId)).review);
    const record = await prisma.immigrationCase.findFirst({
      where: { workspaceId, id: caseId, revision, confirmedAt: { not: null } },
      select: {
        intakeProfile: true, checklistVersion: true,
        items: { where: { label: "Employment letter", applicable: true },
          select: { currentId: true, checklistVersion: true } },
      },
    });
    ensure(record?.intakeProfile, stale, 409);
    const documentId = record.items.find(i => i.checklistVersion === record.checklistVersion)?.currentId;
    ensure(documentId, stale, 409);
    return { documentId, profile: profileSchema.parse(record.intakeProfile) };
  }
  const { documentId, profile } = await current();
  const doc = await prisma.caseDocument.findFirst({
    where: { ...scope, id: documentId }, select: { pages: true },
  });
  ensure(doc);
  const pages = doc.pages as EvidencePage[];
  const source = pages.map(p => p.text).join("\n").slice(0, 4000);
  ensure(source.trim(), "This letter has no readable text. Inspect the original.", 422);
  const extracted = await suggestProfile(source);
  ensure((await current()).documentId === documentId, stale, 409);
  return {
    documentId,
    fields: (["employer", "occupation"] as const).map(key => {
      const value = extracted[key];
      const page = value && pages.find(p => p.text.includes(value));
      return {
        label: key === "employer" ? "Employer" : "Job title",
        value: page ? value : undefined,
        page: page ? page.page : undefined,
        matches: !!page && value?.toLowerCase() === profile[key].toLowerCase(),
      };
    }),
  };
}
