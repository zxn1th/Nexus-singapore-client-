/**
 * Requests about the user's HDB flat ("watch my flat blk 487A ...", "what is my flat worth",
 * "4-room") always go to the agent with the HDB flat tools, never to a clarifying question:
 * the flat tool itself asks for anything missing, such as the flat type.
 */
const FLAT_WORDS = /\b(hdb|resale|bto|flat value|my flat|flat worth|this flat|property agent|cea agent|[2-5][- ]?room( flat)?|executive flat)\b/;
const FLAT_NOUN = /\b(flat|blk)\b/;
const FLAT_VERB = /\b(watch|worth|value|price|sell|selling|track)\b/;

export function isFlatRequest(command: string): boolean {
  const text = String(command || "").toLowerCase();
  return FLAT_WORDS.test(text) || (FLAT_NOUN.test(text) && FLAT_VERB.test(text));
}
