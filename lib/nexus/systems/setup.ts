import { connectionService } from "../../ai/connection.service";
import { DATA_BLOCK_RULE, wrapExtract } from "../../ai/prompt-safety";
import { getSystemsPage, saveAnswers, writeSystems, type SystemsPageView } from "./service";
import {
  MAX_ROUTINE_TEXT,
  SYSTEMS,
  SetupAnswers,
  checkDraftedSystem,
  ownerRoleFor,
  startHereSystems,
  type SetupAnswersValue,
  type SystemKey,
  type SystemText,
} from "./rules";

/**
 * The 4-question setup: the user's own connected AI drafts the text of the 8 parts. Only the text:
 * the numbers, the Try it targets and which part feeds which stay fixed in code. Every part the AI
 * gets wrong (bad JSON, too long, a law or a number in HR or Legal) uses the standard text instead.
 * No AI connected, or the call fails: only the answers are saved and nothing on the page changes;
 * the page offers "Use the standard version" (UX design 2.5). A redraft ("Draft again") never touches
 * a part the user has edited, and ticks stay.
 * The answers go to the user's own AI connection only, wrapped as data (wrapExtract).
 */

export interface SetupRuntime {
  providerType: unknown;
  adapter: { generate: (messages: Array<{ role: string; content: string }>, options: Record<string, unknown>, config: unknown) => Promise<{ text?: string }> };
  config: unknown;
}
export interface SetupDeps {
  resolveProvider: (workspaceId: string, userId: string) => Promise<SetupRuntime>;
}
export function defaultSetupDeps(): SetupDeps {
  return { resolveProvider: (workspaceId, userId) => connectionService.resolveActiveProvider(workspaceId, { userId }) as Promise<SetupRuntime> };
}

export type SetupOutcome = "AI" | "NO_AI" | "AI_FAILED";
export interface SetupResult {
  outcome: SetupOutcome;
  /** Parts that fell back to the standard text although the AI answered. */
  fellBack: SystemKey[];
  view: SystemsPageView;
}

const SYSTEM_PROMPT = `You help a small business owner in Singapore see how their business runs, in 8 parts: ${SYSTEMS.map((s) => `${s.key} (${s.name})`).join(", ")}.
From the owner's answers, write for EACH part:
- "purpose": one plain sentence, at most 120 characters, about this business.
- "routine": 3 to 5 short weekly checklist items, each at most ${MAX_ROUTINE_TEXT} characters, things the owner can tick off this week.
Put first the items that help with what takes most of their time.
Rules:
- Short, everyday English. No jargon.
- Never state a law, a rule, a number of leave days, a CPF rate, a licence, a permit, a fine or a deadline. For hr and legal, only point to mom.gov.sg or pdpc.gov.sg.
- Never invent customers, prices, revenue, staff names or results. No promises.
- Reply with JSON only, no other text: {"marketing":{"purpose":"...","routine":["...","..."]}, ... one key for each of the 8 parts}.
${DATA_BLOCK_RULE}`;

function answersText(a: SetupAnswersValue): string {
  return [
    `What the business does: ${a.trade}${a.sells ? `. In their words: ${a.sells}` : ""}`,
    `Who works in it: ${a.team}`,
    `How customers find them: ${a.channels.length ? a.channels.join(", ") : "not said"}`,
    `What takes most of their time: ${a.timeSinks.length ? a.timeSinks.join(", ") : "not said"}`,
  ].join("\n");
}

/** The first {...} block in the AI's reply, parsed. Null when there is none. */
export function parseDraftJson(text: string): Record<string, unknown> | null {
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

/** Checks each part on its own: one bad part never breaks the others. */
export function checkDraft(raw: Record<string, unknown> | null, answers: SetupAnswersValue): { texts: Partial<Record<SystemKey, SystemText>>; fellBack: SystemKey[] } {
  const owner = ownerRoleFor(answers.team);
  const texts: Partial<Record<SystemKey, SystemText>> = {};
  const fellBack: SystemKey[] = [];
  for (const def of SYSTEMS) {
    const checked = raw ? checkDraftedSystem(def.key, raw[def.key], owner) : null;
    if (checked) texts[def.key] = checked;
    else fellBack.push(def.key);
  }
  return { texts, fellBack };
}

/** Saves the answers, asks the AI, writes all 8 parts (drafted or standard) and returns the page. */
export async function runSetup(userId: string, workspaceId: string, rawAnswers: unknown, deps: SetupDeps = defaultSetupDeps()): Promise<SetupResult> {
  const answers = await saveAnswers(userId, workspaceId, SetupAnswers.parse(rawAnswers));
  let runtime: SetupRuntime | null = null;
  try {
    runtime = await deps.resolveProvider(workspaceId, userId);
    // The built-in template engine is not an AI: it never drafts.
    if (String(runtime.providerType).toUpperCase() === "DETERMINISTIC") runtime = null;
  } catch {
    runtime = null;
  }
  if (!runtime) return { outcome: "NO_AI", fellBack: [], view: await getSystemsPage(userId, workspaceId) };

  let raw: Record<string, unknown> | null = null;
  try {
    const res = await runtime.adapter.generate(
      [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: `${wrapExtract("Owner's 4 answers", answersText(answers), "DOC")}\n\nWrite the JSON for all 8 parts.` },
      ],
      { maxTokens: 2500, temperature: 0.3, timeoutMs: 90000 },
      runtime.config
    );
    raw = parseDraftJson(String(res?.text || ""));
  } catch {
    raw = null;
  }
  const { texts, fellBack } = checkDraft(raw, answers);
  if (Object.keys(texts).length === 0) return { outcome: "AI_FAILED", fellBack: [], view: await getSystemsPage(userId, workspaceId) };
  await writeSystems(userId, workspaceId, { answers, texts, source: "AI", keepEdited: true });
  return { outcome: "AI", fellBack, view: await getSystemsPage(userId, workspaceId) };
}

export { startHereSystems };
