import type { TitleThumbnailCheckResult } from "../types";

const DESKTOP_CUT = 60;
const MOBILE_CUT = 40;
const HARD_LIMIT = 100;

const VAGUE = new Set([
  "amazing", "incredible", "insane", "crazy", "huge", "massive", "ultimate", "best", "powerful",
  "secret", "revolutionary", "mindblowing", "epic", "perfect", "complete", "everything"
]);

const STOP = new Set([
  "the", "a", "an", "of", "for", "to", "in", "on", "and", "or", "is", "are", "with", "your", "you",
  "my", "i", "this", "that", "it", "how", "what", "why"
]);

function extractWords(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9']+/g) || []);
}

export function lintYouTubePackage(title: string, thumbnailText?: string): TitleThumbnailCheckResult {
  const t = title.trim();
  const n = t.length;
  const issues: { type: string; message: string }[] = [];
  const positives: string[] = [];

  // 1. Length checks
  const hardLimit = n > HARD_LIMIT;
  const desktopCut = n > DESKTOP_CUT;
  const mobileCut = n > MOBILE_CUT;

  if (hardLimit) {
    issues.push({ type: "HARD_LIMIT", message: `${n} characters exceeds YouTube's 100-character hard cutoff.` });
  } else if (desktopCut) {
    issues.push({ type: "DESKTOP_CUT", message: `${n} characters exceeds desktop search cut (~60 chars). The tail may be hidden.` });
  } else {
    positives.push(`${n} characters fits completely inside the ~60 character desktop search cut.`);
  }

  // 2. Mobile feed preview window
  let mobileVisiblePreview = t;
  if (mobileCut) {
    const rawCut = t.slice(0, MOBILE_CUT);
    const lastSpace = rawCut.lastIndexOf(" ");
    mobileVisiblePreview = (lastSpace > 20 ? rawCut.slice(0, lastSpace) : rawCut) + "...";
    issues.push({
      type: "MOBILE_CUT",
      message: `On mobile home feed, title cuts near: "${mobileVisiblePreview}". Ensure the core subject survives this cut.`,
    });
  } else {
    positives.push("Entire title is visible on mobile home feed without truncation.");
  }

  // 3. Shouting check (ALL-CAPS words)
  const tokens = t.split(/\s+/);
  const capsWords = tokens.filter(w => w.length > 2 && w === w.toUpperCase() && /^[A-Z]+$/.test(w));
  const hasShouting = capsWords.length > 2;
  if (hasShouting) {
    issues.push({
      type: "SHOUTING",
      message: `${capsWords.length} all-caps words detected (${capsWords.join(", ")}). Max 1-2 recommended; excessive caps looks spammy.`,
    });
  } else if (capsWords.length > 0) {
    positives.push(`Controlled capitalization used (${capsWords.join(", ")}) without shouting.`);
  }

  // 4. Vague clickbait detection
  const words = extractWords(t);
  const vagueWordsFound = words.filter(w => VAGUE.has(w));
  if (vagueWordsFound.length > 0) {
    issues.push({
      type: "VAGUE_WORDS",
      message: `Contains vague hype terms: [${vagueWordsFound.join(", ")}]. Replace with specific nouns, numbers, or outcomes.`,
    });
  }

  // 5. Thumbnail pairing synergy vs duplication
  let repeatsThumbnail = false;
  const overlapWords: string[] = [];

  if (thumbnailText && thumbnailText.trim()) {
    const thumbWords = extractWords(thumbnailText).filter(w => !STOP.has(w) && w.length > 2);
    const titleContentWords = new Set(words.filter(w => !STOP.has(w) && w.length > 2));

    for (const tw of thumbWords) {
      if (titleContentWords.has(tw) && !overlapWords.includes(tw)) {
        overlapWords.push(tw);
      }
    }

    if (overlapWords.length >= 2) {
      repeatsThumbnail = true;
      issues.push({
        type: "THUMBNAIL_DUPLICATION",
        message: `Thumbnail repeats ${overlapWords.length} key words from title (${overlapWords.join(", ")}). The title and thumbnail form a single unit—use thumbnail for visual intrigue and title for context.`,
      });
    } else {
      positives.push("Thumbnail and title work symbiotically without echoing the same text.");
    }
  }

  // Determine overall verdict
  let verdict: "PASS" | "WARN" | "FAIL" = "PASS";
  if (hardLimit || (issues.filter(i => i.type === "DESKTOP_CUT" || i.type === "THUMBNAIL_DUPLICATION").length >= 2)) {
    verdict = "FAIL";
  } else if (issues.length > 0) {
    verdict = "WARN";
  }

  return {
    title: t,
    thumbnailText: thumbnailText?.trim(),
    characterCount: n,
    desktopCut,
    mobileCut,
    hardLimit,
    mobileVisiblePreview,
    hasShouting,
    repeatsThumbnail,
    overlapWords,
    vagueWordsFound,
    issues,
    positives,
    verdict,
  };
}
