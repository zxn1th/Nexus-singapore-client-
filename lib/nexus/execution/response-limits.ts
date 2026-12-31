/** Explicit overall limits on English prose. A per-item limit is not a global cap. */
export function responseWordLimit(task: string): number | undefined {
  const match = task.match(/\b(under|fewer than|less than|within|at most|no more than|maximum(?: of)?|max|up to)\s+(\d{1,5})\s+words?\b(?!\s+(?:each|per|apiece)\b)|\b(\d{1,5})\s+words?\s+(?:maximum|max|or less|or fewer)\b(?!\s+(?:each|per|apiece)\b)/i);
  if (!match) return;
  const limit = Number(match[2] ?? match[3]) - (/^(under|fewer than|less than)$/i.test(match[1]) ? 1 : 0);
  if (limit > 0) return limit;
}

export function countWords(text: string) {
  return text.split(/\s+/).filter(word => /[\p{L}\p{N}]/u.test(word)).length;
}

/** Approximate conversational delivery at 90–150 words per minute. */
export function voiceoverWordRange(task: string) {
  if (!/\b(?:voice[\s-]?over|spoken script|narration)\b/i.test(task)) return;
  const duration = task.match(/\b(\d{1,3})[ -]+seconds?\b(?!\s+(?:or less|at most|maximum|\d))/i);
  if (!duration) return;
  const prefix = task.slice(0, duration.index);
  if (/(?:\b(?:up to|max(?:imum)?|under|at most|no more than)|\d\s*(?:[-–—]|\bto))\s*$/i.test(prefix)) return;
  const seconds = Number(duration[1]);
  if (seconds < 5) return;
  const min = Math.ceil(seconds * 1.5);
  const max = Math.min(Math.floor(seconds * 2.5), responseWordLimit(task) ?? Infinity);
  // A strict word cap takes precedence over estimated timing.
  if (max < min + 4) return;
  return { min, max };
}

export function spokenWordCount(text: string) {
  const plain = text.replace(/[*_#]/g, "");
  const section = plain.match(/^\s*(?:voice[\s-]?over|narration|spoken script)(?: ?\([^\n)]*\))?\s*[:–-][ \t]*([\s\S]*?)(?=\n[ \t]*(?:on[ -]screen|screen text|overlay|visuals?)\b|(?![\s\S]))/im);
  if (!section) return;
  // A leading timestamp or stage direction is not spoken.
  return countWords(section[1].replace(/\[[^\]\n]+\]|\([^\)\n]+\)/g, ""));
}

/** High-confidence changes in frequency in a plain-language rewrite. */
export function addedRecurrence(task: string, text: string) {
  const recurring = /\b(?:daily|weekly|monthly|yearly|annually|everyday|(?:every|each) (?:working |business )?(?:day|week|month|year|shift|morning|evening))\b/i;
  return /\b(?:rewrite|rephrase|simplify|translate|reword)\b/i.test(task)
    && !recurring.test(task) && recurring.test(text);
}

/** Flag common factual claims added to short marketing drafts. This is
 * intentionally narrower than checking arbitrary creative language. */
export function addedPromotion(task: string, text: string) {
  const claims = /\b(?:fresh(?:ly)?|warm|handmade|handcrafted|organic|eco[- ](?:friendly|design)|sustainable|effortless(?:ly)?|streamlines?|award[- ]winning|limited (?:time|offer|stock|seats?|spots?)|last chance|selling fast|(?:starts?|starting|begins?|opening|ending|ends?) soon|now available|available now|master (?:the art of|\w+ today)|free (?:\w+ )?(?:check|consultation|trial|sample|shipping|delivery|gift|service|inspection|session|assessment)|complimentary|guaranteed|sold out)\b/gi;
  const supplied = new Set(task.toLowerCase().match(claims));
  return (text.toLowerCase().match(claims) ?? []).some(term => !supplied.has(term));
}

/** Catch contradictory price lines such as "$12/person × 3 = $24".
 * Leave ranges, conversions and multi-term math to their own tools. */
export function inconsistentPriceLine(text: string) {
  const lines = text.replace(/\*\*/g, "").matchAll(/\$([\d,]+(?:\.\d+)?)\s*(?:\/(?:person|seat|ticket)|per (?:person|seat|ticket))?\s*[×x*]\s*(\d+)\s*=\s*(?:S|US)?\$([\d,]+(?:\.\d+)?)(?![\d.,]*\d|\s*[+\-*/×])/gi);
  for (const [, price, units, total] of lines) {
    const amount = Number(price.replaceAll(",", "")) * Number(units);
    if (Math.abs(amount - Number(total.replaceAll(",", ""))) > 0.005) return true;
  }
  return false;
}
