/**
 * Telegram replies are read on a phone, so they should be short and in simple English.
 * NEXUS answers in full on the desktop; for Telegram a long answer is rewritten short
 * (by the workspace's own AI), and cut down by rule if the AI is not reachable.
 */

/** Answers at or under this length go out as they are. */
export const SHORT_ENOUGH = 320;
/** The most a rule-shortened answer keeps before the links. */
const FALLBACK_MAX = 450;
const FALLBACK_LINES = 5;
const MAX_LINKS = 3;

export const SHORTEN_SYSTEM_PROMPT = `You rewrite answers from NEXUS, a personal assistant, so they read well in a phone chat.
Rules:
- Simple, everyday English. Short sentences.
- At most 4 short lines, about 60 words in total.
- Keep the actual answer: times, dates, prices, numbers, names, places and next steps.
- Keep every link exactly as written, as a full URL on its own line.
- No headings, no tables, no bold, no greetings, no "here is a summary".
- Do not add anything that is not in the answer.
Reply with the rewritten answer only.`;

const URL_RE = /https?:\/\/[^\s)\]>"']+/g;

/** Every URL in the text, in order, without duplicates. */
export function linksIn(text: string): string[] {
  return [...new Set(text.match(URL_RE) || [])];
}

/** Cuts an answer down by rule: the first few real lines, plain text, then any links that were dropped. */
export function shortenByRule(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^\|?[\s:-]+\|[\s|:-]*$/.test(l)) // table separators
    .map((l) => l.replace(/^#{1,6}\s+/, "").replace(/\*\*(.+?)\*\*/g, "$1").replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, "$1: $2"));
  let out = "";
  for (const line of lines.slice(0, FALLBACK_LINES)) {
    if ((out + "\n" + line).length > FALLBACK_MAX) break;
    out = out ? `${out}\n${line}` : line;
  }
  if (!out) out = (lines[0] || text).slice(0, FALLBACK_MAX - 3).trimEnd() + "...";
  const missing = linksIn(text).filter((u) => !out.includes(u)).slice(0, MAX_LINKS);
  return missing.length ? `${out}\n${missing.join("\n")}` : out;
}

/**
 * Makes an answer phone-sized. `rewrite` asks the AI; if it fails, returns nothing useful, or
 * loses a link the answer had, the rule-based cut is used instead.
 */
export async function shortenForPhone(text: string, rewrite: (text: string) => Promise<string>): Promise<string> {
  const clean = text.trim();
  if (clean.length <= SHORT_ENOUGH) return clean;
  try {
    const short = (await rewrite(clean)).trim();
    if (!short || short.length >= clean.length) return shortenByRule(clean);
    const lost = linksIn(clean).filter((u) => !short.includes(u));
    // A Grab or map link is often the whole point of the answer; never drop one.
    return lost.length ? `${short}\n${lost.slice(0, MAX_LINKS).join("\n")}` : short;
  } catch {
    return shortenByRule(clean);
  }
}
