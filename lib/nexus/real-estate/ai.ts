import { connectionService } from "../../ai/connection.service";
import { DATA_BLOCK_RULE, wrapExtract } from "../../ai/prompt-safety";
import { LANGUAGE_LABEL, MAX_MESSAGE, sgd, type AgentProfileValue, type Language, type ListingFacts, type QuestionKey } from "./rules";

/**
 * The AI's part of the WhatsApp agent: it rewords a message NEXUS has already decided to send, in
 * the agent's tone and the lead's language. It never picks the question, a price or who is
 * contacted. Every draft is checked; a draft that fails, or no AI at all, uses the built-in wording.
 * The text goes only to the AI service the user chose in AI Setup, wrapped as data.
 */

export interface ReaRuntime {
  providerType: unknown;
  adapter: { generate: (messages: Array<{ role: string; content: string }>, options: Record<string, unknown>, config: unknown) => Promise<{ text?: string }> };
  config: unknown;
}
export interface ReaAiDeps {
  resolveProvider: (workspaceId: string, userId: string) => Promise<ReaRuntime>;
}
export function defaultAiDeps(): ReaAiDeps {
  return { resolveProvider: (workspaceId, userId) => connectionService.resolveActiveProvider(workspaceId, { userId }) as Promise<ReaRuntime> };
}

/** The user's AI, or null when none is set up (the built-in template engine is not an AI). */
export async function resolveAi(workspaceId: string, userId: string, deps: ReaAiDeps): Promise<ReaRuntime | null> {
  try {
    const runtime = await deps.resolveProvider(workspaceId, userId);
    return String(runtime.providerType).toUpperCase() === "DETERMINISTIC" ? null : runtime;
  } catch {
    return null;
  }
}

export function firstJson(text: string): Record<string, unknown> | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const value = JSON.parse(text.slice(start, end + 1));
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export interface DraftRequest {
  /** The built-in English wording: what the message must say. */
  base: string;
  language: Language;
  leadName: string;
  profile: AgentProfileValue;
  /** The agent's own listings that fit this buyer. Only these prices may appear. */
  listings: ListingFacts[];
  /** Earlier messages with this lead, oldest first. */
  history: Array<{ direction: string; text: string }>;
}
export interface DraftResult {
  text: string;
  /** The English version, when the message is not in English. */
  textEn: string | null;
  source: "AI" | "TEMPLATE";
}

const RULE_WORDS = /\b(ltv|tdsr|msr|absd|bsd|stamp duty|eligib\w*|grant|interest rate|valuation|cov|cpf|loan|mortgage|lend\w*|borrow\w*|down ?payment|psf|per square foot)\b/i;
const PROMISE_WORDS = /\b(guarantee\w*|confirmed deal|sure to|definitely will|best price|lowest price|cheapest|discount\w*|negotiab\w*)\b/i;
// A price or a share written in words ("one point two million", "ten percent off").
const AMOUNT_WORDS = /\b(million|thousand|percent|per cent)\b/i;
// The same ideas in Mandarin, Malay and Tamil messages, which the agent may not be able to read.
const OTHER_LANGUAGE_RISK = /保证|保證|折扣|打折|％|[\d一二三四五六七八九十百千]\s*万|公积金|贷款|印花税|jaminan|dijamin|diskaun|peratus|juta|pinjaman|உத்தரவாதம்|தள்ளுபடி|சதவீதம்|லட்சம்|கோடி|கடன்/i;

/**
 * Why an AI draft may not be used, or null. A reworded message keeps to the base message: no rule
 * of law, no promise, no percentage, and no dollar amount that is not one of the agent's own prices.
 */
export function draftProblem(text: string, base: string, listings: ListingFacts[]): string | null {
  const t = text.trim();
  if (!t) return "empty";
  if (t.length > MAX_MESSAGE) return "too long";
  if (RULE_WORDS.test(t) && !RULE_WORDS.test(base)) return "states a rule";
  if (PROMISE_WORDS.test(t)) return "makes a promise";
  if (/\d\s*%/.test(t)) return "states a percentage";
  if (AMOUNT_WORDS.test(t) && !AMOUNT_WORDS.test(base)) return "states an amount in words";
  if (OTHER_LANGUAGE_RISK.test(t) && !OTHER_LANGUAGE_RISK.test(base)) return "states a rule, a price or a promise";
  const allowed = new Set(listings.map((l) => String(l.priceSgd)));
  const digitsIn = (s: string) => (s.match(/\d[\d,.]*\d|\d/g) || []).map((n) => n.replace(/[,.]/g, ""));
  const baseNumbers = new Set(digitsIn(base));
  // Any long number (a price) must be in the base message or be one of the agent's listing prices.
  for (const n of digitsIn(t)) if (n.length >= 5 && !allowed.has(n) && !baseNumbers.has(n)) return "states a price that is not one of the listings";
  if (/\b\d+(\.\d+)?\s*(m|mil|million|k)\b/i.test(t) && !/\b\d+(\.\d+)?\s*(m|mil|million|k)\b/i.test(base)) return "states a price that is not one of the listings";
  if (/https?:\/\/|www\.|\b[a-z0-9-]+\.(com|sg|ly|net|org|io|co|me|app|link)\b/i.test(t)) return "contains a link";
  return null;
}

const systemPrompt = (language: Language) => `You write ONE WhatsApp message for a property agent in Singapore to send to a buyer.
You are given the BASE MESSAGE. Reword it in the agent's tone so it sounds natural and warm. Keep exactly the same meaning and the same single question. Do not add a second question.
Rules:
- Short and polite, at most 350 characters. No emoji. No links.
- Never state or suggest a price, a discount, a valuation or a market trend. A price may only be repeated from LISTINGS.
- Never state a CPF, loan, stamp duty, grant or eligibility rule, a percentage or a deadline. Never promise anything.
- Never invent a feature, a place nearby, a travel time or a viewing time.
- Write the message in ${LANGUAGE_LABEL[language]}.
- Reply with JSON only: {"text":"the message in ${LANGUAGE_LABEL[language]}","english":"the same message in English"}.
${DATA_BLOCK_RULE}`;

/** Rewords `base` with the user's AI. Any failure returns the base wording. */
export async function draftMessage(runtime: ReaRuntime | null, req: DraftRequest): Promise<DraftResult> {
  const fallback: DraftResult = { text: req.base, textEn: null, source: "TEMPLATE" };
  if (!runtime) return fallback;
  const profile = [`Agent: ${req.profile.agentName || "not given"}`, `Agency: ${req.profile.agency || "not given"}`, `Areas covered: ${req.profile.areas || "not given"}`, `Tone of voice: ${req.profile.tone || "friendly and professional"}`].join("\n");
  const listings = req.listings.length ? req.listings.slice(0, 5).map((l) => `${l.title} (${l.propertyType}, ${l.area}): ${sgd(l.priceSgd)}`).join("\n") : "None";
  const history = req.history.slice(-8).map((m) => `${m.direction === "IN" ? "Buyer" : "Agent"}: ${m.text}`).join("\n") || "None";
  try {
    const res = await runtime.adapter.generate(
      [
        { role: "system", content: systemPrompt(req.language) },
        {
          role: "user",
          content: [wrapExtract("Agent profile", profile), wrapExtract("LISTINGS", listings), wrapExtract("Earlier messages", history), wrapExtract("Buyer's name", req.leadName), wrapExtract("BASE MESSAGE", req.base), "Write the JSON now."].join("\n\n"),
        },
      ],
      { maxTokens: 500, temperature: 0.4, timeoutMs: 45000 },
      runtime.config
    );
    const parsed = firstJson(String(res?.text || ""));
    const text = typeof parsed?.text === "string" ? parsed.text.trim() : "";
    const english = typeof parsed?.english === "string" ? parsed.english.trim() : "";
    if (!text || (req.language !== "EN" && !english)) return fallback;
    // Both versions are checked: the English one the agent reads, and the one the buyer would get.
    if (draftProblem(text, req.base, req.listings) || text.length > MAX_MESSAGE) return fallback;
    if (req.language !== "EN" && draftProblem(english, req.base, req.listings)) return fallback;
    return { text, textEn: req.language === "EN" ? null : english, source: "AI" };
  } catch {
    return fallback;
  }
}

/** Built-in SIMULATED buyer answers, one per question, used when no AI is set up. */
export const SIMULATED_ANSWER: Record<QuestionKey, string> = {
  budget: "My budget is around 1.2m.",
  location: "Tampines",
  propertyType: "A condo, please.",
  timeline: "Within 3 months.",
  purpose: "For own stay.",
  payment: "CPF and a bank loan.",
};

/** An invented buyer reply for a demo. Always shown as SIMULATED. */
export async function simulateBuyerReply(runtime: ReaRuntime | null, question: string, key: QuestionKey): Promise<string> {
  if (!runtime) return SIMULATED_ANSWER[key];
  try {
    const res = await runtime.adapter.generate(
      [
        {
          role: "system",
          content: `You are playing a home buyer in Singapore in a product demo. Reply to the agent's WhatsApp question in one short, natural sentence that clearly answers it. No questions back. Plain text only.\n${DATA_BLOCK_RULE}`,
        },
        { role: "user", content: `${wrapExtract("Agent's question", question)}\n\nReply as the buyer.` },
      ],
      { maxTokens: 80, temperature: 0.8, timeoutMs: 30000 },
      runtime.config
    );
    const text = String(res?.text || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 300);
    return text || SIMULATED_ANSWER[key];
  } catch {
    return SIMULATED_ANSWER[key];
  }
}
