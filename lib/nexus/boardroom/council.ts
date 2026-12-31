import {
  CouncilReplyError,
  openingsMessages,
  parseOpenings,
  parseRebuttals,
  parseVerdict,
  rebuttalsAndVerdictMessages,
  rebuttalsMessages,
  verdictMessages,
  verdictPart,
  type CouncilMode,
  type CouncilRound,
  type PromptInput,
  type Verdict,
} from "./rules";

/**
 * Runs one council on the user's own AI with as few calls as possible: quick = 2 (openings, then
 * rebuttals with the verdict), full = 3. `ask` is injected, so tests never touch a real model.
 * Nothing here sends, posts, pays or changes anything.
 */

export type CouncilMessage = { role: "system" | "user"; content: string };
export type AskResult = { ok: true; text: string } | { ok: false; error: string; retryable?: boolean };
export type Ask = (messages: CouncilMessage[], maxTokens: number) => Promise<AskResult>;

export const OPENINGS_TOKENS = 1800;
export const VERDICT_TOKENS = 2600;

export class CouncilError extends Error {
  constructor(
    message: string,
    readonly aiCalls: number,
    readonly rounds: CouncilRound[]
  ) {
    super(message);
    this.name = "CouncilError";
  }
}

export interface CouncilResult {
  rounds: CouncilRound[];
  verdict: Verdict;
  aiCalls: number;
}

export async function runCouncil(input: PromptInput, mode: CouncilMode, today: string, ask: Ask): Promise<CouncilResult> {
  const rounds: CouncilRound[] = [];
  let calls = 0;
  let retried = false;
  const call = async (messages: CouncilMessage[], tokens: number): Promise<string> => {
    calls += 1;
    let reply = await ask(messages, tokens);
    // One extra read-only request per session, only on a confirmed HTTP 503.
    if (!reply.ok && reply.retryable && !retried) {
      retried = true;
      await new Promise(resolve => setTimeout(resolve, 1500));
      calls += 1;
      reply = await ask(messages, tokens);
    }
    if (!reply.ok) throw new CouncilError(reply.error, calls, rounds);
    return reply.text;
  };
  const optionCount = input.brief.options.length;
  const verdictOpts = { lenses: input.lenses, optionCount, thin: input.thin, today };

  try {
    const openings = parseOpenings(await call(openingsMessages(input), OPENINGS_TOKENS), input.lenses, optionCount);
    rounds.push({ round: 1, title: "Opening positions", entries: openings });

    if (mode === "QUICK") {
      const text = await call(rebuttalsAndVerdictMessages(input, openings), VERDICT_TOKENS);
      rounds.push({ round: 2, title: "Rebuttals", entries: parseRebuttals(text, input.lenses) });
      return { rounds, verdict: parseVerdict(verdictPart(text), verdictOpts), aiCalls: calls };
    }

    const rebuttals = parseRebuttals(await call(rebuttalsMessages(input, openings), OPENINGS_TOKENS), input.lenses);
    rounds.push({ round: 2, title: "Rebuttals", entries: rebuttals });
    const verdict = parseVerdict(await call(verdictMessages(input, openings, rebuttals), VERDICT_TOKENS), verdictOpts);
    return { rounds, verdict, aiCalls: calls };
  } catch (err) {
    if (err instanceof CouncilError) throw err;
    if (err instanceof CouncilReplyError) throw new CouncilError(err.message, calls, rounds);
    throw new CouncilError("The council could not finish. Try again.", calls, rounds);
  }
}
