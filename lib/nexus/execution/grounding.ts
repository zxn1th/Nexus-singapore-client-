import type { GenerateResult, NexusToolResult } from "@/lib/ai/types";

type History = ReadonlyArray<{ role: string; content: string }>;

const handover = /\b(?:hand[\s-]?over|hand[\s-]?off|shift (?:update|report|brief)|dispatch (?:brief|update|instructions))\b/i;

/** Local read and draft requests must not accidentally acquire external tools.
 * Leave navigation, writes and requests involving other services on the normal path. */
export function groundingTask(command: string, recent: History = []) {
  const request = command.replace(/\b(?:not|no|without|don't use|do not use)\s+(?:notion|gmail|google drive)\b/gi, "").replace(/\b(?:do not|don't|never|without)\s+(?:send|save|publish)(?:\s+or\s+(?:send|save|publish))?/gi, "");
  if (/\b(?:send|delete|publish|book|save|upload|connect|schedule a|gmail|notion|google drive|github|telegram)\b/i.test(request)) return;
  if (/\b(?:second[\s-]?brain|local (?:workspace )?(?:documents?|files?|notes?)|saved (?:workspace )?notes?)\b/i.test(request) &&
      /\b(?:search|find|look up|lookup|retrieve|read|cite|what|which|where|when|who|check|quote|according to|summari[sz]e)\b/i.test(request)) {
    return "document";
  }
  const revision = /\b(?:revise|rewrite|change|update|remove|adjust|correct|move|shorten|amend)\b/i.test(request);
  if (handover.test(request) && /\b(?:calculator|calculate|compute|arithmetic)\b/i.test(request)) return;
  if (handover.test(request) && (revision || /\b(?:draft|write|prepare|compose|create|give me)\b/i.test(request))) return "draft";
  const previous = recent.filter(m => m.role === "user").at(-1);
  if (revision && previous && handover.test(previous.content) &&
      /\b(?:that|same|it|draft|collection|pickup|time|deadline|cutoff|quantity)\b/i.test(request)) return "draft";
}

export const operationalRules = "Use only supplied facts for operational drafts. Never invent a time, deadline, quantity, commitment, operational action or identifier. Damaged goods are not necessarily discarded, quarantined or returned. Preserve their reported condition without asserting a disposition. Preserve order IDs and quantities. Label any recommended action as a suggestion. Ask for missing facts instead of guessing.";

/** Keep warehouse instructions out of unrelated work. */
export function workerRules(task: string) {
  if (handover.test(task)) return operationalRules;
  return "Keep facts, proposals and hypotheses distinct. For business drafts use only the supplied or verified facts. Preserve names, identifiers, quantities and timing. Never invent commitments or claim an action happened without evidence.";
}

function timeFacts(text: string): string[] {
  const times: string[] = [];
  const pattern = /\b(\d{1,2})(?::([0-5]\d))?\s*(a\.?m|p\.?m)\b|\b([01]?\d|2[0-3]):([0-5]\d)\b|\b(noon|midnight|midday|today|tonight|tomorrow|yesterday|eod|cob|end of (?:the )?(?:day|shift)|close of business|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/gi;
  for (const m of text.matchAll(pattern)) {
    if (m[6]) times.push(m[6].toLowerCase());
    else {
      const hour = m[3] ? Number(m[1]) % 12 + (m[3].toLowerCase().startsWith("p") ? 12 : 0) : Number(m[4]);
      times.push(String(hour) + ":" + (m[2] || m[5] || "00"));
    }
  }
  return times;
}

/** An outgoing draft must not promise a response window the worker didn't specify. */
export function unsupportedDeadline(text: string, task: string) {
  const allowed = new Set(timeFacts(task));
  if (timeFacts(text).some(time => !allowed.has(time))) return true;
  const windows = (s: string) => Array.from(s.matchAll(/\b(?:within|in|by|over)\s+(?:the\s+)?(?:next\s+)?((?:\d+|one|two|three|four|five|six|seven|eight|twelve|twenty.four|an?)\s+(?:(?:business|working)\s+)?(?:minutes?|hours?|days?|weeks?))\b/gi),
    m => m[1].toLowerCase().replace(/\s+/g, " "));
  const known = new Set(windows(task));
  return windows(text).some(window => !known.has(window));
}

/** Only the worker's messages establish facts. A prior model suggestion is not authority. */
export function draftMatchesFacts(text: string, facts: string, latest = facts) {
  const outcomes = /\b(?:discarded|disposed of|scrapped|destroyed|written off|quarantined|returned|shipped|delivered|dispatched|refunded|approved|rejected|cancelled|canceled|sent|paid|replaced|repaired|signed off|inspected|relocated|resold|recycled|thrown away|thrown out|transferred)\b/gi;
  if ((text.match(outcomes) ?? []).some(s => !facts.toLowerCase().includes(s.toLowerCase()))) return false;
  const latestTimes = timeFacts(latest).filter(t => t.includes(":"));
  const output = timeFacts(text);
  const replacing = latestTimes.length === 1 && /\b(?:moved|change[d]?|now|instead|rescheduled|updated|delayed|shifted)\b/i.test(latest);
  const supplied = new Set(timeFacts(facts).filter(t => !replacing || !t.includes(":") || t === latestTimes[0]));
  if (output.some(time => !supplied.has(time))) return false;
  if (replacing && !output.includes(latestTimes[0])) return false;
  // Relative cutoffs are deadlines too, even if no clock time is given.
  const relative = /\b(?:by|within|before|after|in)\s+(?:(?:the next |an? |one |two |half an? |\d+\s*)?(?:minutes?|hours?|days?)|(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?:\s+o'clock)?)\b/gi;
  if ((text.match(relative) ?? []).some(s => !facts.toLowerCase().includes(s.toLowerCase()))) return false;
  const identifiers = (s: string) => s.toUpperCase().match(/\b[A-Z]+-\d[\w-]*\b/g) ?? [];
  const numbers = (s: string) => s.replace(/\b\d{1,2}(?::\d\d)?\s*[ap]\.?m\b|\b\d{1,2}:\d\d\b/gi, "")
    .match(/\d+(?:\.\d+)?/g) ?? [];
  const allowed = new Set([...identifiers(facts), ...numbers(facts)]);
  return [...identifiers(text), ...numbers(text)].every(value => allowed.has(value));
}

/** Verify the narrative that follows a calculator call. A rewrite sees the
 * calculation result and user instructions, but cannot invoke any tools. */
export async function checkCalculatedHandover(
  task: string,
  answer: string,
  tools: NexusToolResult[],
  rewrite: (instructions: string) => Promise<GenerateResult>,
) {
  if (!handover.test(task)) return answer;
  const totals = tools.flatMap(tool => {
    const data = tool.data;
    return tool.success && tool.toolName === "calculator" && data && typeof data === "object" &&
      "result" in data && typeof data.result === "number" ? [data.result] : [];
  });
  if (!totals.length) return answer;
  const facts = task + "\nCalculator result(s): " + totals.join(", ");
  const valid = (text: string) => draftMatchesFacts(text, facts) &&
    totals.some(value => text.match(/\d+(?:\.\d+)?/g)?.includes(String(value)));
  if (valid(answer)) return answer;
  const corrected = await rewrite(facts);
  if (valid(corrected.text)) return corrected.text;
  throw Error("Could not verify the handover against the worker’s facts and calculator results.");
}
