import type { HookScoreBreakdown } from "../types";

const FILLER = new Set([
  "basically", "actually", "literally", "just", "really", "very", "so", "kind", "sort", "like",
  "guys", "hey", "welcome", "today", "video", "subscribe", "channel"
]);

const VAGUE = new Set([
  "amazing", "incredible", "insane", "crazy", "huge", "massive", "game", "changer", "secret",
  "powerful", "ultimate", "best", "revolutionary", "mind", "blowing", "unbelievable"
]);

const CONCRETE_RE = /\b(\d[\d,.]*\s?(%|k|m|x|s|m|h)?|\$\d|\d+\s?(second|minute|hour|day|week|month|year)s?)\b/gi;
const YOU_RE = /\b(you|your|you're|youre|yourself)\b/gi;
const STAKE_RE = /\b(lose|lost|wasting|waste|quit|fail|broke|cost|risk|before|stop|never|die|dying|dead)\b/gi;
const CURIOSITY_RE = /\b(why|how|what|which|until|before|but|nobody|almost|except|reason|actually)\b/gi;

function getWords(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9'%$.]+/g) || []);
}

function clamp(val: number): number {
  return Math.max(0, Math.min(100, Math.round(val)));
}

export function scoreYouTubeHook(hookText: string): HookScoreBreakdown {
  const t = hookText.trim();
  const w = getWords(t);

  if (!w.length) {
    return {
      score: 0,
      verdict: "WEAK",
      weakestDimension: "SPECIFICITY",
      weakestScore: 0,
      dealbreaker: "Empty hook input.",
      dimensions: [
        { name: "SPECIFICITY", score: 0, description: "Concrete numbers and data points." },
        { name: "ADDRESS", score: 0, description: "Direct viewer address (you/your)." },
        { name: "STAKES", score: 0, description: "Consequences, loss aversion, or tangible outcomes." },
        { name: "CURIOSITY", score: 0, description: "Information gaps and open loops." },
        { name: "FRONTLOAD", score: 0, description: "Value packed into the first 6-8 words." },
      ],
    };
  }

  // 1. Specificity (numbers, named things, absence of vague hype words or filler)
  const nums = (t.match(CONCRETE_RE) || []).length;
  const vagueHits = w.filter(x => VAGUE.has(x)).length;
  const fillerHits = w.filter(x => FILLER.has(x)).length;
  const tokens = t.split(/\s+/);
  const properNouns = tokens.slice(1).filter(tok => /^[A-Z][a-z0-9]/.test(tok)).length;
  const rawSpecificity = 34 + nums * 22 - vagueHits * 16 - fillerHits * 5 + Math.min(18, properNouns * 6);
  const specificityScore = clamp(rawSpecificity);

  // 2. Address (you / your focus)
  const youHits = (t.match(YOU_RE) || []).length;
  const firstSixWords = tokens.slice(0, 6).join(" ");
  const earlyAddress = YOU_RE.test(firstSixWords) ? 30 : 0;
  const rawAddress = 26 + youHits * 20 + earlyAddress;
  const addressScore = clamp(rawAddress);

  // 3. Stakes (risk, cost, consequence, stop, fail)
  const stakeHits = (t.match(STAKE_RE) || []).length;
  const hasConcrete = CONCRETE_RE.test(t) ? 14 : 0;
  const rawStakes = 22 + stakeHits * 26 + hasConcrete;
  const stakesScore = clamp(rawStakes);

  // 4. Curiosity (open loop, question, why, how, nobody)
  const curiosityHits = (t.match(CURIOSITY_RE) || []).length;
  const hasQuestion = t.endsWith("?") ? 18 : 0;
  const rawCuriosity = 24 + curiosityHits * 22 + hasQuestion;
  const curiosityScore = clamp(rawCuriosity);

  // 5. Frontload (payload delivered immediately, no slow greeting or throat-clearing)
  let rawFrontload = 60;
  const first3 = tokens.slice(0, 3).map(x => x.toLowerCase().replace(/[^a-z]/g, ""));
  if (first3.some(x => ["hey", "hi", "welcome", "today", "guys", "yo"].includes(x))) {
    rawFrontload -= 45;
  }
  if (tokens.length > 0 && /^(so|basically|alright|okay|um)\b/i.test(tokens[0])) {
    rawFrontload -= 25;
  }
  const earlyHits = (firstSixWords.match(CONCRETE_RE) || []).length + (firstSixWords.match(STAKE_RE) || []).length;
  rawFrontload += Math.min(30, earlyHits * 15);
  const frontloadScore = clamp(rawFrontload);

  const dimensions = [
    { name: "SPECIFICITY", score: specificityScore, description: `${nums} concrete figures, ${vagueHits} vague terms, ${properNouns} named entities` },
    { name: "ADDRESS", score: addressScore, description: `${youHits} direct address mentions${earlyAddress ? " (front-loaded in first 6 words)" : ""}` },
    { name: "STAKES", score: stakesScore, description: `${stakeHits} stakes / tension markers detected` },
    { name: "CURIOSITY", score: curiosityScore, description: `${curiosityHits} curiosity triggers${hasQuestion ? " with question mark" : ""}` },
    { name: "FRONTLOAD", score: frontloadScore, description: `Hook opening efficiency: payload immediacy and lack of preamble` },
  ];

  // Weakest-link calculation: 60% mean, 40% weakest dimension
  const mean = dimensions.reduce((acc, d) => acc + d.score, 0) / dimensions.length;
  const sorted = [...dimensions].sort((a, b) => a.score - b.score);
  const weakest = sorted[0];

  const finalScore = Math.round(0.60 * mean + 0.40 * weakest.score);
  const verdict: "STRONG" | "OK" | "WEAK" = finalScore >= 75 ? "STRONG" : finalScore >= 50 ? "OK" : "WEAK";

  let dealbreaker: string | undefined;
  if (/^(hey|hi|hello|welcome)\b/i.test(t)) {
    dealbreaker = 'Greeting detected. Nobody comes to YouTube to be greeted; start with the payoff.';
  } else if (/stop scrolling/i.test(t)) {
    dealbreaker = 'Opens with "stop scrolling". Begging for attention proves you have not earned it.';
  }

  return {
    score: finalScore,
    verdict,
    weakestDimension: weakest.name,
    weakestScore: weakest.score,
    dealbreaker,
    dimensions,
  };
}

export function rankYouTubeHooks(hooks: string[]): { hook: string; breakdown: HookScoreBreakdown; rank: number }[] {
  const scored = hooks.map(h => ({
    hook: h,
    breakdown: scoreYouTubeHook(h),
  }));

  scored.sort((a, b) => b.breakdown.score - a.breakdown.score);

  return scored.map((item, idx) => ({
    ...item,
    rank: idx + 1,
  }));
}
