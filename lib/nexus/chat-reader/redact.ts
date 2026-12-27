/**
 * Before any chat text leaves the PC: senders become "Person A", "Person B"..., phone numbers,
 * emails, NRIC/FIN numbers and links are replaced, and sender names typed inside messages are
 * swapped for their pseudonym (best effort). The map back to real first names stays on the PC.
 * Pure code.
 */

export interface NameMap {
  /** Sender as written in the export -> "Person A". */
  toPseudonym: Map<string, string>;
  /** "Person A" -> what NEXUS shows on this PC (a first name, or "Contact ending 4567"). */
  toShown: Map<string, string>;
}

/** "Person A" ... "Person Z", "Person AA", "Person AB"... */
export function pseudonym(index: number): string {
  let n = index;
  let label = "";
  do {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return `Person ${label}`;
}

const PHONE_SENDER = /^[+\d][\d\s().-]{6,}$/;

/** What NEXUS shows for a sender on this PC: the first name, or the last digits of a number. */
export function shownName(sender: string): string {
  const clean = sender.replace(/[~‎‏‪-‮]/g, "").trim();
  if (PHONE_SENDER.test(clean)) {
    const digits = clean.replace(/\D/g, "");
    return `Contact ending ${digits.slice(-4)}`;
  }
  return clean.split(/\s+/)[0] || "Someone";
}

/** Gives every sender a pseudonym in order of first appearance. */
export function buildNameMap(senders: Array<string | null>): NameMap {
  const toPseudonym = new Map<string, string>();
  const toShown = new Map<string, string>();
  for (const s of senders) {
    if (!s || toPseudonym.has(s)) continue;
    const p = pseudonym(toPseudonym.size);
    toPseudonym.set(s, p);
    toShown.set(p, shownName(s));
  }
  return { toPseudonym, toShown };
}

// 8 or more digits with spaces, dashes, dots or brackets between them, optionally starting with "+".
const PHONE = /(?:\+|\b)\d(?:[\s().-]?\d){7,14}\b/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const NRIC = /\b[STFGMstfgm]\d{7}[A-Za-z]\b/g;
const LINK = /\b(?:https?:\/\/|www\.)[^\s<>]+/gi;

const DATE_LIKE = /^(?:\d{4}[-.]\d{1,2}[-.]\d{1,2}|\d{1,2}[-.]\d{1,2}[-.]\d{4})$/;

export function redactNumbers(text: string): string {
  return text
    .replace(EMAIL, "[email]")
    .replace(LINK, "[link]")
    .replace(NRIC, "[id]")
    .replace(PHONE, (m) => (DATE_LIKE.test(m.trim()) ? m : "[phone]"));
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Name parts worth replacing inside messages: whole names, and single words of 3+ letters. */
function namePatterns(map: NameMap): Array<[RegExp, string]> {
  const pairs: Array<[string, string]> = [];
  for (const [sender, p] of map.toPseudonym) {
    const clean = sender.replace(/[~‎‏‪-‮]/g, "").trim();
    if (PHONE_SENDER.test(clean)) continue;
    pairs.push([clean, p]);
    for (const part of clean.split(/\s+/)) if (/^\p{L}{3,}$/u.test(part)) pairs.push([part, p]);
  }
  // Longer names first, so "Tan Ah Kow" wins over "Tan".
  pairs.sort((x, y) => y[0].length - x[0].length);
  const seen = new Set<string>();
  const out: Array<[RegExp, string]> = [];
  for (const [name, p] of pairs) {
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push([new RegExp(`(?<![\\p{L}\\p{N}])@?${escapeRegex(name)}(?![\\p{L}\\p{N}])`, "giu"), p]);
  }
  return out;
}

/** A redactor for one chat: replaces numbers, emails, links, and the known names inside text. */
export function makeRedactor(map: NameMap): (text: string) => string {
  const patterns = namePatterns(map);
  return (text: string) => {
    let out = redactNumbers(text);
    for (const [re, p] of patterns) out = out.replace(re, p);
    return out;
  };
}

/** Puts this PC's names back into text the AI wrote with pseudonyms. Unknown pseudonyms stay as they are. */
export function restoreNames(text: string, map: NameMap): string {
  return text.replace(/\bPerson ([A-Z]{1,3})\b/g, (whole) => map.toShown.get(whole) ?? whole);
}
