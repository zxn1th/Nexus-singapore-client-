import type { CaptionValidationResult } from "../types";

const CAPTION_HARD_LIMIT = 2200;
const FEED_TRUNCATE_CHARS = 125;
const HASHTAG_CAP = 5;

const HASHTAG_RE = /(?:^|\s)(#[A-Za-z0-9_]+)/g;
const CONCRETE_RE = /\$\s?\d|\b\d[\d,.]*\b|(?<!^)\b[A-Z][a-z]{2,}\b/m;

const ASKS: [RegExp, string][] = [
  [/\bcomment (?:the word |")?[A-Z0-9]{2,}\b/i, "comment a keyword"],
  [/\b(?:dm|message) me\b/i, "DM me"],
  [/\bsave (?:this|it)\b/i, "save this"],
  [/\bshare (?:this|it)\b/i, "share this"],
  [/\bfollow (?:me|for)\b/i, "follow"],
  [/\blink in (?:my )?bio\b/i, "link in bio"],
  [/\b(?:swipe|tap) (?:through|left|right|for|to)\b/i, "swipe or tap"],
  [/\btell me\b|\bwhat would you\b|\bwhich one\b/i, "answer a question"],
];

const FILLER_TAGS = new Set([
  "#viral", "#fyp", "#explore", "#explorepage", "#foryou", "#foryoupage",
  "#trending", "#instagood", "#love", "#follow", "#like4like", "#reels",
  "#reelsinstagram", "#viralreels", "#instadaily"
]);

function renderAsciiBox(text: string, width: number = 48): string {
  const border = "+" + "-".repeat(width + 2) + "+";
  const words = text.split(" ");
  const lines: string[] = [];
  let cur = "";

  for (const w of words) {
    if ((cur + " " + w).trim().length <= width) {
      cur = (cur + " " + w).trim();
    } else {
      if (cur) lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);

  const boxedLines = lines.slice(0, 4).map(l => `| ${l.padEnd(width, " ")} |`);
  return `${border}\n${boxedLines.join("\n")}\n+${"-".repeat(width - 10)} ... more +`;
}

export function lintInstagramCaption(
  captionText: string,
  targetKeywords: string[] = []
): CaptionValidationResult {
  const text = captionText.trim();
  const charCount = text.length;
  const issues: { type: string; severity: "ERROR" | "WARN"; message: string }[] = [];
  const passes: string[] = [];

  // 1. Length limit (2200)
  const hardLimitPass = charCount <= CAPTION_HARD_LIMIT;
  if (!hardLimitPass) {
    issues.push({
      type: "LENGTH",
      severity: "ERROR",
      message: `${charCount} / ${CAPTION_HARD_LIMIT} characters. Exceeds Instagram platform limit.`,
    });
  } else {
    passes.push(`Length: ${charCount} / ${CAPTION_HARD_LIMIT} characters (PASS).`);
  }

  // 2. Visible feed window (first 125 characters)
  const visibleFeedWindow = text.length <= FEED_TRUNCATE_CHARS ? text : text.slice(0, FEED_TRUNCATE_CHARS);
  const firstLine = text.split("\n")[0] || "";
  const firstLineCutPass = firstLine.length <= FEED_TRUNCATE_CHARS;

  if (!firstLineCutPass) {
    issues.push({
      type: "FIRST_LINE",
      severity: "WARN",
      message: `First line is ${firstLine.length} chars (cuts mid-thought before 125 chars). Keep the initial hook complete under 125 characters.`,
    });
  } else {
    passes.push("First line is complete before the feed truncates.");
  }

  // 3. Concrete markers in visible window
  const visibleConcrete = (visibleFeedWindow.match(CONCRETE_RE) || []).length;
  if (visibleConcrete === 0) {
    issues.push({
      type: "HOOK_VAGUE",
      severity: "WARN",
      message: "No concrete numbers or specific names found in the visible 125-char window.",
    });
  } else {
    passes.push(`Hook contains concrete markers in the visible window.`);
  }

  // 4. Hashtags (cap of 5)
  const allHashtags = (text.match(HASHTAG_RE) || []).map(t => t.trim().toLowerCase());
  const hashtagCount = allHashtags.length;
  const hashtagLimitPass = hashtagCount <= HASHTAG_CAP;

  if (!hashtagLimitPass) {
    issues.push({
      type: "HASHTAG_LIMIT",
      severity: "ERROR",
      message: `Found ${hashtagCount} hashtags. Instagram caps recommendations at 5 hashtags since Dec 2025. Excessive tags dilute topic clustering.`,
    });
  } else if (hashtagCount === 0) {
    issues.push({
      type: "NO_HASHTAGS",
      severity: "WARN",
      message: "0 hashtags. Recommend 3-5 niche-specific hashtags for search indexing.",
    });
  } else {
    passes.push(`Hashtags: ${hashtagCount} / ${HASHTAG_CAP} tags (compliant with algorithm cap).`);
  }

  // 5. Filler tags (#fyp, #viral, etc.)
  const fillerHashtagsFound = allHashtags.filter(tag => FILLER_TAGS.has(tag));
  if (fillerHashtagsFound.length > 0) {
    issues.push({
      type: "FILLER_HASHTAGS",
      severity: "WARN",
      message: `Generic tags detected: [${fillerHashtagsFound.join(", ")}]. Replace with niche categorization tags.`,
    });
  }

  // 6. Call to action checks
  const callsToActionFound: string[] = [];
  for (const [re, name] of ASKS) {
    if (re.test(text)) callsToActionFound.push(name);
  }

  if (callsToActionFound.length === 0) {
    issues.push({
      type: "MISSING_CTA",
      severity: "WARN",
      message: "No clear Call to Action detected (e.g. comment a keyword, DM, or bookmark).",
    });
  } else if (callsToActionFound.length > 2) {
    issues.push({
      type: "MULTIPLE_CTAS",
      severity: "WARN",
      message: `Multiple conflicting CTAs detected (${callsToActionFound.join(", ")}). Stick to ONE primary ask.`,
    });
  } else {
    passes.push(`Clear singular Call to Action: ${callsToActionFound.join(", ")}.`);
  }

  // 7. Keywords presence
  const lowerText = text.toLowerCase();
  const missingKeywords = targetKeywords.filter(kw => !lowerText.includes(kw.toLowerCase()));
  if (missingKeywords.length > 0) {
    issues.push({
      type: "MISSING_KEYWORDS",
      severity: "WARN",
      message: `Missing target search keywords: [${missingKeywords.join(", ")}].`,
    });
  }

  const visiblePreviewBox = renderAsciiBox(visibleFeedWindow);

  let overallStatus: "PASS" | "WARN" | "FAIL" = "PASS";
  if (issues.some(i => i.severity === "ERROR")) {
    overallStatus = "FAIL";
  } else if (issues.length > 0) {
    overallStatus = "WARN";
  }

  return {
    caption: text,
    charCount,
    hardLimitPass,
    firstLineCutPass,
    visibleFeedWindow,
    visiblePreviewBox,
    hashtagCount,
    hashtagLimitPass,
    hashtags: allHashtags,
    fillerHashtagsFound,
    concreteMarkersCount: visibleConcrete,
    callsToActionFound,
    missingKeywords,
    issues,
    passes,
    overallStatus,
  };
}
