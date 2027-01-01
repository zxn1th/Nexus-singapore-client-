import { z } from "zod";

export const reliableOcrConfidence = 0.85;
const fact = z.object({
  field: z.string(), value: z.string(), page: z.number().int().positive(),
  excerpt: z.string(), method: z.string(), confidence: z.number().min(0).max(1),
});
export type SourceFact = z.infer<typeof fact>;
export type EvidenceSource = Omit<SourceFact, "field"> & {
  documentId: string;
  label: string;
  version: number;
};
export type EvidenceItem = {
  id: string;
  label: string;
  applicable: boolean;
  required: boolean;
  currentId: string | null;
  documents: { id: string; version: number; facts: unknown }[];
};

export function sourceMap(items: EvidenceItem[]) {
  const sources = new Map<string, EvidenceSource[]>();
  for (const item of items) {
    if (!item.applicable) continue;
    const doc = item.documents.find(candidate => candidate.id === item.currentId);
    if (!doc) continue;
    for (const input of Array.isArray(doc.facts) ? doc.facts : []) {
      const parsed = fact.safeParse(input);
      if (!parsed.success) continue;
      const { field, ...value } = parsed.data;
      const entries = sources.get(field) ?? [];
      entries.push({ ...value, documentId: doc.id, label: item.label, version: doc.version });
      sources.set(field, entries);
    }
  }
  return sources;
}
