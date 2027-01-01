import { z } from "zod";
import { fixtureMode } from "./policy";
import type { ChecklistInput } from "./types";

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

export const kskChecklist: ChecklistInput[] = ["Passport", "Employment letter", "Payslip"].map(label => ({
  label, required: true, applicable: true, category: "SUPPORTING",
  source: `${kskDemoVersion} · Synthetic pilot checklist`, checkedAt: "2026-12-31",
}));

const fields = [
  { key: "name", label: "Full name" },
  { key: "employer", label: "Current employer" },
  { key: "occupation", label: "Job title" },
  { key: "previousName", label: "Previous name, if any (enter None if there is none)" },
] as const;

export type KskSource = { documentId: string; label: string; version: number; page: number; excerpt: string; value: string };
export type KskField = {
  key: typeof fields[number]["key"];
  label: string;
  status: "evidence" | "missing" | "conflict";
  value: string | null;
  sources: KskSource[];
};
type DocumentInput = { id: string; version: number; facts: unknown };
type Item = { id: string; label: string; applicable: boolean; required: boolean; currentId: string | null; documents: DocumentInput[] };
const norm = (value: string) => value.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
const fact = z.object({ field: z.string(), value: z.string(), page: z.number(), excerpt: z.string() });
const facts = z.array(fact);
const answer = z.string().trim().min(1).max(120).regex(/^[^\p{Cc}\p{Cf}<>]+$/u);
export const kskConfirmation = z.object({
  revision: z.number().int().positive(),
  answers: z.partialRecord(z.enum(["name", "employer", "occupation", "previousName"]), answer),
  declared: z.literal(true),
}).strict();
const responseSchema = z.object({ evidenceKey: z.string(), declaredAt: z.string(), answers: z.record(z.string(), answer) });

export function kskEvidenceKey(items: ReadonlyArray<Pick<Item, "id" | "applicable" | "currentId">>) {
  return JSON.stringify(items.filter(item => item.applicable).map(item => [item.id, item.currentId]).sort());
}

export function kskResponseFor(response: unknown, items: Parameters<typeof kskEvidenceKey>[0]) {
  const value = responseSchema.safeParse(response);
  return value.success && value.data.evidenceKey === kskEvidenceKey(items) ? value.data : null;
}

export function kskFields(items: Item[], applicant: string): KskField[] {
  const documents = items.flatMap(item => {
    const document = item.applicable && item.documents.find(doc => doc.id === item.currentId);
    return document ? [{ item, document, facts: facts.safeParse(document.facts).data ?? [] }] : [];
  });
  return fields.map(({ key, label }) => {
    const sources = documents.flatMap(({ item, document, facts }) => facts.filter(f => f.field === key)
      .map(({ value, page, excerpt }) => ({ documentId: document.id, label: item.label, version: document.version, value, page, excerpt })));
    const values = new Set(sources.map(source => norm(source.value)));
    const conflict = values.size > 1 || (key === "name" && values.size > 0 && !values.has(norm(applicant)));
    const value = conflict ? null : sources[0]?.value ?? null;
    return { key, label, status: conflict ? "conflict" : value ? "evidence" : "missing", value, sources };
  });
}
