import { z } from "zod";

export const fieldKey = z.string().regex(/^[a-z][a-zA-Z0-9]{0,39}$/).refine(key =>
  !["constructor", "prototype", "toString", "valueOf", "hasOwnProperty"].includes(key)
);
export const answer = z.string().trim().min(1).max(120).regex(/^[^\p{Cc}\p{Cf}<>]+$/u);
const label = z.string().trim().min(1).max(120).regex(/^[^\p{Cc}\p{Cf}<>]+$/u);
const evidenceKeys = [
  "name", "employer", "occupation", "passportNumber", "birthDate", "nationality",
  "issueDate", "expiry", "employmentStart", "amountCents", "currency", "period", "basis",
] as const;
export const templateSchema = z.object({
  version: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,49}$/),
  declaration: z.string().trim().min(10).max(700).regex(/^[^\p{Cc}\p{Cf}<>]+$/u),
  supportingNote: z.string().trim().min(1).max(1000).regex(/^[^<>\p{Cf}]+$/u).optional(),
  checklist: z.array(z.object({
    label: label.max(80), required: z.boolean(), applicable: z.boolean(),
    category: z.enum(["OFFICIAL", "SUPPORTING", "OPTIONAL"]),
    source: label, checkedAt: z.iso.date(),
  }).strict()).min(1).max(18),
  fields: z.array(z.object({
    key: fieldKey, label, evidenceField: z.enum(evidenceKeys).optional(),
    when: z.object({ field: fieldKey, equals: answer }).strict().optional(),
  }).strict()).min(1).max(40),
}).strict().superRefine((template, ctx) => {
  const keys = new Set<string>();
  for (const [index, field] of template.fields.entries()) {
    if (keys.has(field.key) || (field.when && !keys.has(field.when.field))) ctx.addIssue({
      code: "custom", path: ["fields", index],
      message: "Field keys must be unique and conditions must reference an earlier field.",
    });
    keys.add(field.key);
  }
});
export type KskTemplate = z.infer<typeof templateSchema>;
const publishedSchema = z.array(z.object({
  template: templateSchema, approvedBy: z.string(), approvedAt: z.string(),
}));
export const publishedTemplates = (value: unknown) => publishedSchema.safeParse(value).data ?? [];
export const normalizeAnswer = (value: string) => value.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");

export function activeKskFields<T extends { key: string; value: string | null; when?: { field: string; equals: string } }>(
  fields: T[], answers: Record<string, string>, corrections: Record<string, string>,
) {
  const values = new Map<string, string>();
  return fields.filter(field => {
    const condition = field.when;
    if (condition && values.get(condition.field) !== normalizeAnswer(condition.equals)) return false;
    const value = corrections[field.key] ?? field.value ?? answers[field.key];
    if (value) values.set(field.key, normalizeAnswer(value));
    return true;
  });
}
