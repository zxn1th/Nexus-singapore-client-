import { documentSpecificFields, identityFields } from "./document-fields";
import { reliableOcrConfidence } from "./field-map";

export type EvidencePage = { page: number; text: string; method?: "LOCAL_OCR"; confidence?: number };
export type EvidenceFact = {
  field: "name" | "employer" | "occupation" | "amountCents" | "currency" | "period" | "basis" | "expiry" | typeof identityFields[number];
  value: string;
  page: number;
  excerpt: string;
  method: string;
  confidence: number;
};
type Source = { documentId: string; page: number };
export type EvidenceFinding = { kind: string; message: string; sources: Source[] };
type SourceDocument = { id: string; facts: ReadonlyArray<Pick<EvidenceFact, "value" | "page"> & { field: string }> };

const PAY_FIELDS = ["amountCents", "currency", "period", "basis"] as const;
const periodPattern = /^\d{4}-(?:0[1-9]|1[012])$/;
const normalize = (s: string) => s.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
const formatSgd = (cents: number) =>
  "SGD " + (cents / 100).toLocaleString("en-SG", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 });

/** Restrict machine claims to explicit labeled facts. Never execute or prompt on the extracted text. */
export function extractFacts(pages: EvidencePage[], itemLabel = "") {
  const facts: EvidenceFact[] = [];
  const issues: string[] = [];
  let payDocument = /\b(?:pay\s*slip|employment letter)\b/i.test(itemLabel);
  const kind = itemLabel || documentLabel(pages) || "";
  for (const { page, text, method, confidence } of pages) {
    if (!/[\p{L}\p{N}]{2}/u.test(text)) {
      issues.push(`Page ${page} has no readable text. Check the original or request a clearer copy.`);
      continue;
    }
    if (method === "LOCAL_OCR" && (confidence ?? 0) < reliableOcrConfidence) {
      issues.push(`Page ${page} has low OCR confidence. Compare it with the original before using it.`);
      continue;
    }
    if (/\b(?:pay\s*slip|employment letter|pay period|pay basis|salary schedule)\b/i.test(text)) payDocument = true;
    for (const raw of text.split(/\r?\n/)) {
      const excerpt = raw.trim();
      if (excerpt.length > 220) continue;
      const line = normalize(excerpt);
      const add = (field: EvidenceFact["field"], value: string) => {
        if (facts.length >= 100) throw new Error("Too many evidence fields. Provide a shorter document.");
        facts.push({ field, value, page, excerpt, method: method ?? "PDF_TEXT", confidence: confidence ?? 1 });
      };
      for (const field of documentSpecificFields(kind, excerpt)) {
        if (field.value) add(field.field, field.value);
        else issues.push(`Page ${page} has an unclear ${field.field}. Check the original.`);
      }
      const name = /^(?:(?:employee|applicant|full) )?name\s*:\s*(.{1,120})$/i.exec(excerpt);
      if (name && /^[\p{L}\p{M} .'’\-]+$/u.test(name[1]) && /\p{L}/u.test(name[1])) {
        add("name", name[1].trim().replace(/\s+/g, " "));
      }
      const work = /^(employer|company name|job title|designation)\s*:\s*([^\p{Cc}\p{Cf}<>]{2,120})$/iu.exec(excerpt);
      if (work && /\p{L}/u.test(work[2])) {
        add(/^(?:employer|company name)$/i.test(work[1]) ? "employer" : "occupation", work[2].trim().replace(/\s+/g, " "));
      }
      const expiry = /^(?:date of expiry|expir(?:y|ation)(?: date)?|expires(?: on)?|valid until)\s*:\s*(.*)$/.exec(line);
      if (expiry) {
        const value = expiry[1];
        const date = new Date(value);
        if (/^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(date.getTime()) && date.toISOString().startsWith(value)) {
          add("expiry", value);
        } else issues.push(`Page ${page} has an unclear expiry date. Check the original.`);
      }
      const period = /^(?:pay |salary )?period\s*:\s*(.+)$/.exec(line);
      if (period && periodPattern.test(period[1])) add("period", period[1]);
      const basis = /^(?:pay )?basis\s*:\s*((?:monthly |annual |weekly )?(?:basic|base|gross|net))$/.exec(line);
      if (basis) add("basis", basis[1]);
      const amount = /^(?:amount|salary|pay amount)\s*:\s*([a-z]{3})\s*([0-9]{1,3}(?:,[0-9]{3}){1,3}|[0-9]{1,10})(?:\.([0-9]{1,2}))?$/.exec(line);
      if (amount) {
        const cents = Number(amount[2].replaceAll(",", "")) * 100 + Number((amount[3] || "").padEnd(2, "0"));
        add("amountCents", String(cents));
        add("currency", amount[1].toUpperCase());
        payDocument = true;
      }
    }
  }
  if (!facts.some(f => f.field === "name") && pages.some(p => p.text)) {
    issues.push("No reliable name was found. Check the identity on the original.");
  }
  if (payDocument && PAY_FIELDS.some(field => !facts.some(f => f.field === field))) {
    issues.push("Check the amount, currency, pay period and basis. The document could not be fully read.");
  }
  for (const field of ["name", "expiry", ...identityFields, ...PAY_FIELDS]) {
    const values = new Set(facts.filter(f => f.field === field).map(f => normalize(f.value)));
    if (values.size > 1) issues.push(`Several values appear for ${field === "amountCents" ? "the amount" : field}. Review the original.`);
  }
  return { facts, issues };
}

/** Compare current versions only. A difference in dates, currency or basis is a review question, never a salary mismatch. */
export function compareEvidence(documents: SourceDocument[], applicantName = ""): EvidenceFinding[] {
  const findings: EvidenceFinding[] = [];
  const names: Array<{ value: string; source: Source }> = [];
  const pay: Array<{ cents: number; period: string; basis: string; currency: string; source: Source }> = [];
  const expected = normalize(applicantName);
  for (const { id, facts } of documents) {
    function single(field: string) {
      const matches = facts.filter(f => f.field === field);
      return new Set(matches.map(f => normalize(f.value))).size === 1 ? matches[0] : undefined;
    }
    const name = single("name");
    if (name) names.push({ value: normalize(name.value), source: { documentId: id, page: name.page } });
    if (!facts.some(f => PAY_FIELDS.some(field => field === f.field))) continue;
    const amount = single("amountCents");
    const period = single("period")?.value;
    const currency = single("currency")?.value;
    const basis = single("basis")?.value;
    const source = { documentId: id, page: amount?.page ?? facts[0].page };
    if (!amount || !/^\d{1,12}$/.test(amount.value) || !period || !periodPattern.test(period) || !basis?.trim() || !currency?.trim()) {
      findings.push({ kind: "PAY_CONTEXT", message: "Confirm the amount, currency, period and pay basis before comparing.", sources: [source] });
      continue;
    }
    pay.push({ cents: Number(amount.value), period, basis: normalize(basis), currency: normalize(currency), source });
  }
  const nameConflict = new Set(names.map(n => n.value)).size > 1 || names.some(({ value }) =>
    expected && expected !== value && (expected.includes(" ") || expected !== value.split(" ")[0]));
  if (nameConflict) {
    findings.push({ kind: "NAME_MISMATCH", message: "The names do not match. Check the applicant and cited documents.", sources: names.map(n => n.source) });
  }
  for (const [index, a] of pay.entries()) {
    for (const b of pay.slice(index + 1)) {
      const sources = [a.source, b.source];
      if (a.period !== b.period || a.basis !== b.basis || a.currency !== "sgd" || b.currency !== "sgd") {
        findings.push({ kind: "PAY_CONTEXT", message: "These figures cannot be compared yet. Check the month, SGD currency and pay basis.", sources });
      } else if (a.cents !== b.cents) {
        findings.push({
          kind: "AMOUNT_MISMATCH",
          message: `${formatSgd(a.cents)} and ${formatSgd(b.cents)} differ for ${a.period} (${a.basis}). Review both sources.`,
          sources,
        });
      }
    }
  }
  return findings;
}

// A filename is applicant-controlled. Match only an unambiguous document heading.
export function documentLabel(pages: EvidencePage[]) {
  const headings = pages[0]?.text.split(/\r?\n/).slice(0, 8).map(normalize) ?? [];
  const known = [
    ["Passport", /^passport(?: details(?: \(illustrative\))?)?$/],
    ["Employment letter", /^(?:employment letter|letter of employment)$/],
    ["Payslip", /^pay ?slip$/],
    ["Name change record", /^name change record$/],
    ["Previous employment record", /^previous employment record$/],
    ["Translated document", /^translated document$/],
  ] as const;
  const matches = known.filter(([, pattern]) => headings.some(line => pattern.test(line)));
  return matches.length === 1 ? matches[0][0] : undefined;
}
