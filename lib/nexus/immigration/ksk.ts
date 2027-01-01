import { z } from "zod";
import { CaseError, fixtureMode, localMode } from "./policy";
import type { ChecklistInput } from "./types";
import { answer, fieldKey, normalizeAnswer, templateSchema, type KskTemplate } from "./ksk-template";
import { reliableOcrConfidence, sourceMap, type EvidenceItem, type EvidenceSource } from "./evidence/field-map";

export const kskDemoVersion = "KSK-DEMO-1";
export const kskConsultant = "demo-consultant";
export const kskPeriod = 48 * 60 * 60 * 1000;
export const kskDeclaration = "I confirm that I reviewed the information shown and that my answers are accurate to the best of my knowledge.";

// This is an approved fixture policy for the isolated demo only.
export function kskDemoAvailable(workspaceId: string) {
  return workspaceId === "demo-consultancy" && fixtureMode() &&
    process.env.NEXUS_CASE_DEMO === "1" && process.env.NEXUS_CASE_DELIVERY === "inbox" &&
    process.env.NEXUS_CASE_STORAGE === "local";
}

export function kskWorkflowAvailable(workspaceId: string) {
  return kskDemoAvailable(workspaceId) || (
    localMode() && process.env.NEXUS_KSK_LOCAL_PILOT_WORKSPACE === workspaceId &&
    process.env.NEXUS_CASE_SCANNER === "clamav" && process.env.NEXUS_CASE_DELIVERY === "inbox" &&
    process.env.NEXUS_CASE_STORAGE === "local"
  );
}

export const kskChecklist: ChecklistInput[] = ["Passport", "Employment letter", "Payslip"].map(label => ({
  label, required: true, applicable: true, category: "SUPPORTING",
  source: `${kskDemoVersion} · Synthetic pilot checklist`, checkedAt: "2026-12-31",
}));

export const kskDemoTemplate: KskTemplate = {
  version: kskDemoVersion,
  declaration: kskDeclaration,
  checklist: kskChecklist,
  fields: [
    { key: "name", label: "Full name", evidenceField: "name" },
    { key: "employer", label: "Current employer", evidenceField: "employer" },
    { key: "occupation", label: "Job title", evidenceField: "occupation" },
    { key: "previousName", label: "Previous name, if any (enter None if there is none)" },
  ],
};

export function caseTemplate(value: unknown, version: string | null): KskTemplate {
  if (!version || (version === kskDemoVersion && value == null)) return kskDemoTemplate;
  const template = templateSchema.safeParse(value).data;
  if (template?.version !== version) {
    throw new CaseError("The approved case template is unavailable. Ask the consultant to review this case.", 409);
  }
  return template;
}

export type KskSource = EvidenceSource;
export type KskField = {
  key: string;
  label: string;
  status: "evidence" | "missing" | "conflict";
  value: string | null;
  sources: KskSource[];
  when?: { field: string; equals: string };
};
export const kskConfirmation = z.object({
  revision: z.number().int().positive(),
  answers: z.record(fieldKey, answer),
  corrections: z.record(fieldKey, answer).optional(),
  declared: z.literal(true),
}).strict();
const responseSchema = z.object({
  evidenceKey: z.string(), declaredAt: z.string(), answers: z.record(fieldKey, answer),
  corrections: z.record(fieldKey, answer).optional(),
});

export function kskEvidenceKey(items: ReadonlyArray<Pick<EvidenceItem, "id" | "applicable" | "currentId">>) {
  return JSON.stringify(items.filter(item => item.applicable).map(item => [item.id, item.currentId]).sort());
}

export function kskSavedResponse(response: unknown) {
  return responseSchema.safeParse(response).data ?? null;
}

export function kskResponseFor(response: unknown, items: Parameters<typeof kskEvidenceKey>[0]) {
  const value = kskSavedResponse(response);
  return value?.evidenceKey === kskEvidenceKey(items) ? value : null;
}

export function kskFields(items: EvidenceItem[], applicant: string, template = kskDemoTemplate): KskField[] {
  const mapped = sourceMap(items);
  return template.fields.map(({ key, label, evidenceField, when }) => {
    const sources = evidenceField ? mapped.get(evidenceField) ?? [] : [];
    const reliable = sources.filter(source => source.confidence >= reliableOcrConfidence);
    const values = new Set(reliable.map(source => normalizeAnswer(source.value)));
    const conflict = values.size > 1 || (evidenceField === "name" && values.size > 0 && !values.has(normalizeAnswer(applicant)));
    const value = conflict ? null : reliable[0]?.value ?? null;
    return { key, label, status: conflict ? "conflict" : value ? "evidence" : "missing", value, sources, when };
  });
}
