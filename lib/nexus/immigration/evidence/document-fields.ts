const fullDate = (value: string) => {
  const date = new Date(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
};

export const identityFields = ["passportNumber", "birthDate", "nationality", "issueDate", "employmentStart"] as const;
type IdentityField = typeof identityFields[number];

const exactFields: { kind: string; field: IdentityField; pattern: RegExp; valid: (value: string) => boolean }[] = [
  { kind: "Passport", field: "passportNumber", pattern: /^passport (?:number|no\.?)\s*:\s*(.+)$/i, valid: value => /^[a-z0-9]{5,16}$/i.test(value) },
  { kind: "Passport", field: "birthDate", pattern: /^(?:date of birth|birth date)\s*:\s*(.+)$/i, valid: fullDate },
  { kind: "Passport", field: "nationality", pattern: /^nationality\s*:\s*(.+)$/i, valid: value => /^[\p{L}\p{M} .'-]{2,60}$/u.test(value) },
  { kind: "Passport", field: "issueDate", pattern: /^(?:date of issue|issue date)\s*:\s*(.+)$/i, valid: fullDate },
  { kind: "Employment letter", field: "employmentStart", pattern: /^(?:employment )?(?:start date|date of commencement)\s*:\s*(.+)$/i, valid: fullDate },
];

/** Extract only explicit labelled values for the identified checklist document. */
export function documentSpecificFields(kind: string, line: string) {
  return exactFields.flatMap(rule => {
    if (rule.kind.toLowerCase() !== kind.toLowerCase()) return [];
    const value = rule.pattern.exec(line)?.[1].trim();
    return value ? [{ field: rule.field, value: rule.valid(value) ? value : null }] : [];
  });
}
