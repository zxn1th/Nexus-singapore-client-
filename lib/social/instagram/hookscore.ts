import type { HookScoreBreakdown } from "../types";

const SPOKEN_NUMBERS = new Set([
  "zero", "two", "three", "four", "five", "six", "seven", "eight", "nine",
  "ten", "eleven", "twelve", "fifteen", "twenty", "thirty", "forty", "fifty",
  "sixty", "seventy", "eighty", "ninety", "hundred", "thousand", "million",
  "billion", "dozen", "half", "twice", "triple",
]);

const MONEY_WORDS = new Set([
  "dollars", "dollar", "bucks", "grand", "percent", "cents",
  "millionaire", "billionaire", "revenue", "profit", "salary", "rent",
]);

const STAKES = new Set([
  "stop", "never", "wrong", "mistake", "mistakes", "lost", "lose", "losing",
  "cost", "costs", "broke", "broken", "failed", "failure", "fail", "nobody",
  "no", "not", "don't", "dont", "doesn't", "didn't", "can't", "won't",
  "quit", "quitting", "fired", "deleted", "delete", "killed", "kills", "kill",
  "replaced", "replaces", "cut", "beat", "free", "paid", "charged", "hired",
  "saved", "first", "banned", "illegal", "worst", "hate", "hated", "wasted",
  "waste", "scam", "lie", "lied", "lying", "truth", "secret", "hidden",
  "stole", "stolen", "before", "until", "instead", "but", "except", "unless",
  "problem", "risk", "danger", "warning", "regret", "wish", "should",
  "shouldn't", "still", "already", "only", "without", "versus", "vs", "actually",
]);

const WEAK_OPENERS = [
  "so", "ok", "okay", "hey", "hi", "hello", "guys", "yo", "alright",
  "welcome", "today", "basically", "honestly", "look", "listen", "um",
  "just", "let", "lets", "let's", "i wanted", "i want", "one of",
  "have you", "did you", "do you", "are you", "in this", "in today",
  "the thing", "a lot", "there is", "there are", "this is", "it is",
  "as a", "when it", "if you've", "you know",
];

const IMPERATIVES = new Set([
  "stop", "steal", "copy", "delete", "try", "watch", "read", "save",
  "use", "build", "make", "write", "send", "take", "start", "quit",
  "never", "always", "don't", "dont", "do", "put", "run", "check",
]);

const DEALBREAKERS: [RegExp, string][] = [
  [/^\s*(?:stop scrolling|don'?t scroll)/i, 'Opens with "stop scrolling". Asking for attention proves you have not earned it.'],
  [/\b(?:in (?:this|today'?s) (?:video|reel)|i'?m going to show you|i'?ll show you how)\b/i, 'Video preamble detected. Delete it and open directly on the payoff.'],
  [/^\s*(?:hey |hi |what'?s up |welcome |yo )/i, 'Greeting opener. Nobody came to Instagram Reels to be greeted; start with the story.'],
  [/(?:^|\s)#\w+/, 'Hashtag in the hook. Hashtags belong at the bottom of the caption, never spoken in the hook.'],
  [/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u, 'Emoji inside the hook text. Spoken hooks rely on words, not pictograms.'],
];

const NUMBER_RE = /\$\s?\d[\d,]*(?:\.\d+)?|\b\d[\d,]*(?:\.\d+)?\s?(?:%|k\b|x\b|hrs?\b|hours?\b|mins?\b|minutes?\b|days?\b|weeks?\b|months?\b|years?\b)?/gi;
const PROPER_RE = /(?<!^)\b[A-Z][a-z]{2,}\b/g;
const YOU_RE = /\b(you|your|you're|youre|yourself)\b/gi;

function clamp(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function scoreInstagramHook(hookText: string): HookScoreBreakdown {
  const t = hookText.trim();
  const words = (t.toLowerCase().match(/[a-z0-9$%'’-]+/g) || []);

  if (!words.length) {
    return {
      score: 0,
      verdict: "WEAK",
      weakestDimension: "CONCRETE",
      weakestScore: 0,
      dealbreaker: "Empty hook line.",
      dimensions: [
        { name: "LENGTH", score: 0, description: "Speech duration (must fit under 3.0 seconds)." },
        { name: "CONCRETE", score: 0, description: "Numbers, dollars, or specific named entities." },
        { name: "STAKES", score: 0, description: "Consequences, loss, or tangible outcomes." },
        { name: "FRONTLOAD", score: 0, description: "Actionable payload in first 3-4 words." },
        { name: "ADDRESS", score: 0, description: "Direct viewer address (you/your)." },
      ],
    };
  }

  // Check dealbreakers
  let hitDealbreaker: string | undefined;
  for (const [re, msg] of DEALBREAKERS) {
    if (re.test(t)) {
      hitDealbreaker = msg;
      break;
    }
  }

  // 1. Length (Spoken in <= 3 seconds: ~7-10 words at 165 wpm)
  const wordCount = words.length;
  let rawLength = 100;
  if (wordCount < 4) rawLength = 65; // Too brief to establish context
  else if (wordCount > 12) rawLength = Math.max(10, 100 - (wordCount - 12) * 12);
  const lengthScore = clamp(rawLength);

  // 2. Concrete (digits, money, spoken numbers, proper nouns)
  const digitMatches = (t.match(NUMBER_RE) || []).filter(s => s.trim().length > 0).length;
  const spokenNumMatches = words.filter(w => SPOKEN_NUMBERS.has(w)).length;
  const moneyMatches = words.filter(w => MONEY_WORDS.has(w)).length;
  const properMatches = (t.match(PROPER_RE) || []).length;
  const concreteTotal = digitMatches + spokenNumMatches + moneyMatches + properMatches;
  const concreteScore = clamp(concreteTotal === 0 ? 30 : 50 + concreteTotal * 20);

  // 3. Stakes (loss, warning, mistake, cost, stop, quit)
  const stakeMatches = words.filter(w => STAKES.has(w)).length;
  const stakesScore = clamp(stakeMatches === 0 ? 35 : 55 + stakeMatches * 20);

  // 4. Frontload (payload at front, not back)
  let rawFrontload = 70;
  const firstFour = words.slice(0, 4).join(" ");
  const firstWord = words[0] || "";

  if (WEAK_OPENERS.some(wo => firstFour.startsWith(wo))) {
    rawFrontload -= 45;
  }
  if (IMPERATIVES.has(firstWord)) {
    rawFrontload += 25;
  }
  const frontloadScore = clamp(rawFrontload);

  // 5. Address (you / your)
  const youMatches = (t.match(YOU_RE) || []).length;
  const addressScore = clamp(25 + youMatches * 30 + (YOU_RE.test(firstFour) ? 20 : 0));

  const dimensions = [
    { name: "LENGTH", score: lengthScore, description: `${wordCount} words (ideal is 6-10 words to fit under 3.0s)` },
    { name: "CONCRETE", score: concreteScore, description: `${concreteTotal} concrete markers (digits, figures, or named nouns)` },
    { name: "STAKES", score: stakesScore, description: `${stakeMatches} stakes words detected putting something on the line` },
    { name: "FRONTLOAD", score: frontloadScore, description: `Payload positioning in first 4 words vs preamble` },
    { name: "ADDRESS", score: addressScore, description: `${youMatches} direct viewer references (you/your)` },
  ];

  const mean = dimensions.reduce((acc, d) => acc + d.score, 0) / dimensions.length;
  const sorted = [...dimensions].sort((a, b) => a.score - b.score);
  const weakest = sorted[0];

  let finalScore = Math.round(0.60 * mean + 0.40 * weakest.score);
  if (hitDealbreaker) {
    finalScore = Math.min(finalScore, 42); // Dealbreaker penalizes severely
  }

  const verdict: "STRONG" | "OK" | "WEAK" = finalScore >= 75 ? "STRONG" : finalScore >= 50 ? "OK" : "WEAK";

  return {
    score: finalScore,
    verdict,
    weakestDimension: weakest.name,
    weakestScore: weakest.score,
    dealbreaker: hitDealbreaker,
    dimensions,
  };
}

export function rankInstagramHooks(hooks: string[]): { hook: string; breakdown: HookScoreBreakdown; rank: number }[] {
  const scored = hooks.map(h => ({
    hook: h,
    breakdown: scoreInstagramHook(h),
  }));

  scored.sort((a, b) => b.breakdown.score - a.breakdown.score);

  return scored.map((item, idx) => ({
    ...item,
    rank: idx + 1,
  }));
}
