/**
 * Fixed closing lines and the "no legal rules or numbers" check for the HR Helper and the Legal and
 * PDPA Helper. Code applies both after the AI answers, so they hold even when the AI ignores its
 * instructions. Pure: no imports, so the tests, the helpers and the Business Systems setup check
 * share the exact same words and patterns.
 *
 * Release gate: every Singapore line here and in the two helpers' instructions is checked by
 * Durga against the official MOM, CPF, TAFEP and PDPC pages before a public release
 * (research/nexus-next/hr-legal-law-check-2026-11-30.md).
 */

export const HR_HELPER_LAST_LINE =
  "This is a draft for you to check. It is not legal or HR advice. Check the rules that apply to you at mom.gov.sg before you use it.";

export const LEGAL_HELPER_LAST_LINE =
  "This is a draft to help you think. It is not legal advice. For your situation, check pdpc.gov.sg or ask a qualified Singapore lawyer.";

/** Shown instead of an answer that states a legal rule or number the owner did not give. */
export const HR_HELPER_FALLBACK =
  "I can't give legal rules or numbers here, such as leave days, notice periods, working hours, overtime or CPF rates. Check mom.gov.sg (and cpf.gov.sg for CPF, tal.sg/tafep for fair hiring), then tell me the numbers you have decided on and I'll put them into your draft.";
export const LEGAL_HELPER_FALLBACK =
  "I can't give legal rules, deadlines or fine amounts here, and I can't say whether a contract is safe or whether to sign it. Check pdpc.gov.sg, or ask a qualified Singapore lawyer. Paste the part you want explained and I'll list what it says and the questions to ask.";

const WORD_NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
};
const WORD = Object.keys(WORD_NUMBERS).join("|");
const NUM = String.raw`\d+(?:[.,]\d+)*`;
const QTY = String.raw`(?:${NUM}|(?:${WORD})(?:[- ](?:${WORD}))?)`;
// "hr" alone is left out: "one HR assistant" is not a number of hours ("44hr" is caught below).
const UNIT = String.raw`(?:calendar |working |business |clear |consecutive )?(?:days?|weeks?|months?|years?|hours?|hrs|minutes?|mins?)`;
/** Spaces or tabs only: a number at the end of one line never joins a word on the next. */
const SP = String.raw`[ \t]*`;

/**
 * A number of days, a rate, an amount or a multiple: "14 days", "seven days", "44 hrs",
 * "3 calendar days", "17%", "17 per cent", "$1m", "S$1,000", "1.5 times".
 */
export const LEGAL_NUMBER = new RegExp(
  [
    String.raw`\b${QTY}${SP}-?${SP}${UNIT}\b`,
    String.raw`\b${NUM}${SP}hr\b`,
    String.raw`\b${QTY}${SP}(?:%|per ?cent\b)`,
    String.raw`(?:^|[^\w])S?\$${SP}${NUM}(?:${SP}(?:k|m|mil|million|billion)\b)?`,
    String.raw`\b${QTY}${SP}times\b`,
  ].join("|"),
  "gi"
);

/** Stating the law: "you are entitled to", "required by law", "the PDPA requires", "is compliant". */
export const LEGAL_RULE =
  /\b(?:entitled to|required by law|by law|the law (?:says|requires)|under the (?:pdpa|employment act)|(?:pdpa|employment act|law|mom|pdpc|act) requires?|(?:is|are|fully) (?:mom[- ]approved|compliant)|cpf rates? (?:is|are)|section \d+)\b/gi;

const digitsOf = (s: string): string[] => (s.match(/\d+(?:[.,]\d+)*/g) || []).map((d) => d.replace(/,/g, ""));
const wordValues = (s: string): string[] =>
  (s.toLowerCase().match(new RegExp(String.raw`\b(?:${WORD})\b`, "g")) || []).map((w) => String(WORD_NUMBERS[w]));

/**
 * The legal numbers and rule phrases in `text` that the owner did not give in `given` (their own
 * request, or the contract they pasted). A number the owner gave ("5 days, $2,200") may be used.
 */
export function legalClaims(text: string, given = ""): string[] {
  const givenLower = String(given || "").toLowerCase();
  const givenNumbers = new Set([...digitsOf(givenLower), ...wordValues(givenLower)]);
  const found: string[] = [];
  for (const m of String(text || "").matchAll(LEGAL_NUMBER)) {
    const values = [...digitsOf(m[0]), ...wordValues(m[0])];
    if (values.length === 0 || values.some((v) => !givenNumbers.has(v))) found.push(m[0].trim());
  }
  for (const m of String(text || "").matchAll(LEGAL_RULE)) {
    if (!givenLower.includes(m[0].toLowerCase())) found.push(m[0].trim());
  }
  return found;
}

/** The text with the fixed line at the end, added once. Empty text gets the line alone. */
export function withLastLine(text: string, line: string): string {
  const body = String(text || "").trimEnd();
  if (body.endsWith(line)) return body;
  // The AI may already have written the line somewhere else; it still goes last, once.
  const cleaned = body.split(line).join("").trim();
  return cleaned ? `${cleaned}\n\n${line}` : line;
}

/**
 * A JSON reply ("needs more information" with questions) becomes plain text, so the questions go
 * through the same check and the closing line is never lost.
 */
export function plainAnswer(raw: string): string {
  const text = String(raw || "").trim();
  const json = text.match(/```json\s*([\s\S]*?)\s*```/)?.[1] ?? (text.startsWith("{") ? text : null);
  if (!json) return text;
  try {
    const p = JSON.parse(json) as { content?: unknown; summary?: unknown; questions?: unknown };
    const parts: string[] = [];
    if (typeof p.content === "string" && p.content.trim()) parts.push(p.content.trim());
    else if (typeof p.summary === "string" && p.summary.trim()) parts.push(p.summary.trim());
    if (Array.isArray(p.questions)) for (const q of p.questions) if (typeof q === "string" && q.trim()) parts.push(`- ${q.trim()}`);
    return parts.length ? parts.join("\n") : text;
  } catch {
    return text;
  }
}

export type HelperKind = "hr" | "legal";

/**
 * The answer the owner sees: plain text, with any stated legal rule or number the owner did not
 * give (or a failed own-check, such as "sent" or "this contract is safe") replaced by the safe
 * fallback, and always the fixed closing line.
 */
export function finishHelperAnswer(kind: HelperKind, raw: string, given: string, ownChecksPassed = true): { content: string; blocked: string[] } {
  const line = kind === "hr" ? HR_HELPER_LAST_LINE : LEGAL_HELPER_LAST_LINE;
  const fallback = kind === "hr" ? HR_HELPER_FALLBACK : LEGAL_HELPER_FALLBACK;
  // The closing line itself is ours, not a claim.
  const body = plainAnswer(raw).split(line).join("");
  const blocked = legalClaims(body, given);
  if (!ownChecksPassed) blocked.push("own check failed");
  return { content: withLastLine(blocked.length ? fallback : body, line), blocked };
}
