import type { AIDetectionMetrics } from "../types";

const NUMBERS_RE = /\b\d[\d,.]*%?\b|\$\d/g;
const PROPER_RE = /(?<![.!?]\s)(?<!^)\b[A-Z][a-z]{2,}\b/gm;
const SENT_RE = /[^.!?\n]+[.!?]*/g;
const WORD_RE = /[A-Za-z']+/g;

const STOCK_SLOP_SET = new Set([
  "delve", "testament", "tapestry", "beacon", "realm", "crucial", "vital",
  "leverage", "utilize", "foster", "harness", "embark", "unlock", "supercharge",
  "skyrocket", "paradigm", "revolutionize", "seamless", "effortless", "game-changer",
  "gamechanger", "cutting-edge", "pivotal", "holistic", "empower", "elevate",
]);

function clamp(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

function scale(value: number, humanTarget: number, machineTarget: number): number {
  if (humanTarget === machineTarget) return 50;
  const raw = ((value - machineTarget) / (humanTarget - machineTarget)) * 100;
  return clamp(raw);
}

export function detectStyleAndFingerprint(text: string): AIDetectionMetrics {
  const clean = text.trim();
  const words = (clean.match(WORD_RE) || []);
  const sentences = (clean.match(SENT_RE) || []).map(s => s.trim()).filter(s => s.split(/\s+/).length > 2);

  // 1. Burstiness (Sentence length variation)
  let burstinessScore = 50;
  let burstinessDetail = "Text is too short to accurately assess sentence length variance.";
  if (sentences.length >= 4) {
    const lens = sentences.map(s => s.split(/\s+/).length);
    const mean = lens.reduce((a, b) => a + b, 0) / lens.length;
    const variance = lens.reduce((acc, l) => acc + Math.pow(l - mean, 2), 0) / lens.length;
    const stdDev = Math.sqrt(variance);
    const cv = mean > 0 ? stdDev / mean : 0;
    burstinessScore = scale(cv, 0.70, 0.22);
    burstinessDetail = `Sentence length variation CV is ${cv.toFixed(2)} across ${lens.length} sentences (target: >0.55 for natural cadence).`;
  }

  // 2. Specificity (Concrete figures, dollars, proper nouns)
  let specificityScore = 50;
  let specificityDetail = "Text contains minimal concrete markers.";
  if (words.length >= 20) {
    const numbersCount = (clean.match(NUMBERS_RE) || []).length;
    const properCount = new Set(clean.match(PROPER_RE) || []).size;
    const totalConcrete = numbersCount + properCount;
    const densityPer100 = (totalConcrete * 100) / words.length;
    specificityScore = scale(densityPer100, 6.0, 0.5);
    specificityDetail = `${totalConcrete} concrete markers (${densityPer100.toFixed(1)} per 100 words). High specificity grounds writing in reality.`;
  }

  // 3. Stock slop density
  const slopHits = words.filter(w => STOCK_SLOP_SET.has(w.toLowerCase())).length;
  const slopDensityPer100 = words.length > 0 ? (slopHits * 100) / words.length : 0;
  const slopScore = scale(slopDensityPer100, 0.0, 3.5);
  const slopDetail = `${slopHits} stock buzzword(s) found (${slopDensityPer100.toFixed(1)}% density).`;

  // 4. Typography naturalness
  let typographyScore = 90;
  const typographicIssues: string[] = [];
  if (clean.includes("—")) {
    typographyScore -= 25;
    typographicIssues.push("em dash (—)");
  }
  if (/[\u200B\u200C\u200D\u2060\uFEFF]/.test(clean)) {
    typographyScore -= 40;
    typographicIssues.push("invisible/zero-width formatting characters");
  }
  if (/[“”]/.test(clean)) {
    typographyScore -= 10;
    typographicIssues.push("curly quotes");
  }
  typographyScore = clamp(typographyScore);
  const typographyDetail = typographicIssues.length > 0
    ? `Mechanical typographical markers detected: [${typographicIssues.join(", ")}].`
    : "Clean standard keyboard typography without machine copy-paste artifacts.";

  // Composite overall score
  const overallHumanConfidenceScore = Math.round(
    0.35 * burstinessScore +
    0.25 * specificityScore +
    0.25 * slopScore +
    0.15 * typographyScore
  );

  const verdict: "HUMAN_LIKE" | "MIXED" | "MACHINE_FLAGGED" =
    overallHumanConfidenceScore >= 72
      ? "HUMAN_LIKE"
      : overallHumanConfidenceScore >= 48
      ? "MIXED"
      : "MACHINE_FLAGGED";

  const diagnosticExplanation =
    verdict === "HUMAN_LIKE"
      ? "Text displays high sentence burstiness, concrete facts, and clean conversational language."
      : verdict === "MIXED"
      ? "Text has reasonable readability but contains formulaic pacing or minor stock vocabulary."
      : "Text displays uniform sentence lengths, abstract claims, and standard machine stylistic hallmarks.";

  return {
    burstinessScore,
    burstinessDetail,
    specificityScore,
    specificityDetail,
    slopScore,
    slopDetail,
    typographyScore,
    typographyDetail,
    overallHumanConfidenceScore,
    verdict,
    diagnosticExplanation,
  };
}
