import { z } from "zod";
import type { ChecklistInput } from "./types";

const field = z.string().trim().min(2).max(100).regex(/^[^\p{Cc}\p{Cf}<>]+$/u);
export const questions = {
  changedName: "Do any of your documents use a previous name?",
  changedEmployer: "Have you changed employers in the past year?",
  translation: "Do any of your documents need translation?",
} as const;
export const profileSchema = z.object({
  employer: field,
  occupation: field,
  changedName: z.boolean(),
  changedEmployer: z.boolean(),
  translation: z.boolean(),
}).strict();
export type Profile = z.infer<typeof profileSchema>;

export const support = [
  ["changedName", "Name change record", "Documents use a previous name"],
  ["changedEmployer", "Previous employment record", "Employer changed in the past year"],
  ["translation", "Translated document", "Applicant indicated a translation is needed"],
] as const;

export function suggestedItems(profile: Profile): ChecklistInput[] {
  return support.filter(([key]) => profile[key]).map(([, label, reason]) => ({
    label, applicable: true, required: true, category: "SUPPORTING",
    source: "Proposed from questionnaire · " + reason,
    checkedAt: new Date().toISOString().slice(0, 10),
  }));
}
