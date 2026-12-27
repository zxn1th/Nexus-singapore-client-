import type { HumanizePassReport } from "../types";

interface SlopReplacement {
  find: string;
  replace: string;
}

const COMMON_SLOP_TERMS: SlopReplacement[] = [
  { find: "delve into", replace: "look at" },
  { find: "delve", replace: "look" },
  { find: "testament to", replace: "proof of" },
  { find: "tapestry of", replace: "mix of" },
  { find: "beacon of", replace: "example of" },
  { find: "realm of", replace: "world of" },
  { find: "game-changer", replace: "breakthrough" },
  { find: "game changer", replace: "breakthrough" },
  { find: "utilize", replace: "use" },
  { find: "leverage", replace: "use" },
  { find: "in today's fast-paced world", replace: "today" },
  { find: "in today's digital landscape", replace: "today" },
  { find: "it is crucial to", replace: "make sure to" },
  { find: "it's crucial to", replace: "make sure to" },
  { find: "vital to remember", replace: "remember" },
  { find: "embark on a journey", replace: "start" },
  { find: "embark", replace: "start" },
  { find: "foster a sense of", replace: "build" },
  { find: "harness the power of", replace: "use" },
  { find: "unlock the potential", replace: "get the most out of" },
  { find: "shed light on", replace: "explain" },
  { find: "supercharge", replace: "boost" },
  { find: "skyrocket", replace: "grow" },
  { find: "paradigm shift", replace: "major change" },
  { find: "revolutionize", replace: "transform" },
];

export function humanizeDraft(rawText: string): HumanizePassReport {
  let text = rawText;
  const changesLog: { rule: string; before: string; after: string }[] = [];
  const remainingFlags: string[] = [];

  // Protect URLs
  const urls: string[] = [];
  text = text.replace(/https?:\/\/\S+|www\.\S+/gi, match => {
    urls.push(match);
    return `__URL_TOKEN_${urls.length - 1}__`;
  });

  // Pass 1: Invisible character stripping
  let invisibleRemovedCount = 0;
  const invisiblePatterns = [
    /[\u200B\u200C\u200D\u2060\uFEFF]/g, // Zero-width spaces, word joiner, BOM
    /\u00AD/g,                            // Soft hyphen
    /\u202F/g,                            // Narrow no-break space
    /[\u{E0000}-\u{E007F}]/gu,           // Unicode tag characters
  ];

  for (const pat of invisiblePatterns) {
    const hits = (text.match(pat) || []).length;
    if (hits > 0) {
      invisibleRemovedCount += hits;
      text = text.replace(pat, "");
    }
  }
  if (invisibleRemovedCount > 0) {
    changesLog.push({
      rule: "INVISIBLE_CHARS",
      before: `${invisibleRemovedCount} invisible/zero-width formatting characters`,
      after: "Stripped completely",
    });
  }

  // Pass 2: Typographic normalizations
  let typographicConvertedCount = 0;

  // Em-dash to comma or spaced hyphen
  if (text.includes("—")) {
    const hits = (text.match(/—/g) || []).length;
    typographicConvertedCount += hits;
    text = text.replace(/\s*—\s*/g, ", ");
    changesLog.push({ rule: "EM_DASH", before: "— (em dash)", after: ", " });
  }

  // En-dash between numbers to hyphen
  if (text.includes("–")) {
    const hits = (text.match(/–/g) || []).length;
    typographicConvertedCount += hits;
    text = text.replace(/\s*–\s*(?=\d)/g, "-").replace(/\s+–\s+/g, ", ").replace(/–/g, "-");
    changesLog.push({ rule: "EN_DASH", before: "– (en dash)", after: "-" });
  }

  // Curly double quotes to straight
  if (/[“”]/.test(text)) {
    const hits = (text.match(/[“”]/g) || []).length;
    typographicConvertedCount += hits;
    text = text.replace(/[“”]/g, '"');
    changesLog.push({ rule: "CURLY_DOUBLE_QUOTES", before: "“”", after: '""' });
  }

  // Curly single quotes to straight
  if (/[‘’]/.test(text)) {
    const hits = (text.match(/[‘’]/g) || []).length;
    typographicConvertedCount += hits;
    text = text.replace(/[‘’]/g, "'");
    changesLog.push({ rule: "CURLY_SINGLE_QUOTES", before: "‘’", after: "'" });
  }

  // Ellipsis symbol to 3 dots
  if (text.includes("…")) {
    const hits = (text.match(/…/g) || []).length;
    typographicConvertedCount += hits;
    text = text.replace(/…/g, "...");
    changesLog.push({ rule: "ELLIPSIS", before: "…", after: "..." });
  }

  // Clean trailing comma artifacts like ", ." or ", ,"
  text = text.replace(/,\s*([,.;:!?])/g, "$1");

  // Pass 3: Lexical slop replacement
  let lexicalSlopReplacedCount = 0;
  for (const entry of COMMON_SLOP_TERMS) {
    const regex = new RegExp(`\\b${entry.find}\\b`, "gi");
    if (regex.test(text)) {
      const hits = (text.match(regex) || []).length;
      lexicalSlopReplacedCount += hits;
      text = text.replace(regex, entry.replace);
      changesLog.push({
        rule: "LEXICAL_SLOP",
        before: entry.find,
        after: entry.replace,
      });
    }
  }

  // Check remaining stylistic flags (reported, not automatically rewritten)
  if (/not just (?:a|the)?[^,]+,\s*(?:it's|but)/i.test(text)) {
    remainingFlags.push('Formulaic "not just X, it\'s Y" rhetorical contrast detected.');
  }
  if (/(?:^|\n)[-•*]\s.*\n[-•*]\s.*\n[-•*]\s/m.test(text)) {
    remainingFlags.push("Rigid rule-of-three bullet list. Consider varying list lengths or prose flow.");
  }

  // Restore URLs
  for (let i = 0; i < urls.length; i++) {
    text = text.replace(`__URL_TOKEN_${i}__`, urls[i]);
  }

  return {
    invisibleRemovedCount,
    typographicConvertedCount,
    lexicalSlopReplacedCount,
    remainingFlags,
    cleanedText: text,
    changesLog,
  };
}
