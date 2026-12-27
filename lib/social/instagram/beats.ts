import type { ReelBeatSheetResult, TimedBeat } from "../types";

const HOOK_WINDOW = 3.0; // seconds. Past this, thumb has already decided.
const MAX_BEAT = 4.0;    // seconds on one idea with no change on screen.
const ABSTRACT_RUN = 3;  // beats in a row with nothing concrete.

const CONCRETE_RE = /\$\s?\d|\b\d[\d,.]*\b|(?<!^)\b[A-Z][a-z]{2,}\b/m;
const WORD_RE = /[A-Za-z0-9$%'’-]+/g;

function countWords(text: string): number {
  const clean = text.replace(/(?<=\d),(?=\d)/g, "");
  return (clean.match(WORD_RE) || []).length;
}

function formatTimecode(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
}

export function buildReelBeatSheet(
  scriptText: string,
  targetDurationSeconds: number = 30,
  wpm: number = 165
): ReelBeatSheetResult {
  const wps = wpm / 60.0;
  const rawLines = scriptText.split("\n").map(l => l.trim()).filter(Boolean);

  const rawBeats: string[] = [];
  for (const line of rawLines) {
    const wordCount = countWords(line);
    if (wordCount / wps <= MAX_BEAT * 1.5) {
      rawBeats.push(line);
    } else {
      // Split sentence into smaller beats so timings remain realistic
      const sentences = line.match(/[^.!?]+[.!?]*/g) || [line];
      let buf = "";
      for (const sent of sentences) {
        const candidate = (buf + " " + sent).trim();
        if (buf && countWords(candidate) / wps > MAX_BEAT) {
          rawBeats.push(buf);
          buf = sent.trim();
        } else {
          buf = candidate;
        }
      }
      if (buf) rawBeats.push(buf);
    }
  }

  const beats: TimedBeat[] = [];
  let clock = 0.0;
  const warnings: string[] = [];
  let abstractStreak = 0;
  let hasAbstractRun = false;

  for (let i = 0; i < rawBeats.length; i++) {
    const text = rawBeats[i];
    const n = countWords(text);
    const dur = Math.round((n / wps) * 10) / 10;
    const type: "HOOK" | "MID" | "CTA" = i === 0 ? "HOOK" : i === rawBeats.length - 1 ? "CTA" : "MID";
    const beatIssues: string[] = [];

    // Hook window check
    if (i === 0 && dur > HOOK_WINDOW) {
      beatIssues.push(`Hook runs ${dur}s (exceeds ${HOOK_WINDOW}s limit). Shorten opener.`);
      warnings.push(`Hook duration is ${dur}s (>3.0s threshold). Viewers swipe before the payoff.`);
    }

    // Single beat duration check
    if (dur > MAX_BEAT) {
      beatIssues.push(`Beat runs ${dur}s (>4.0s). Split or add camera angle/text change.`);
      warnings.push(`Beat ${i + 1} runs ${dur}s. Over 4.0s without visual change causes viewer drop-off.`);
    }

    // Concrete check
    const hasConcrete = CONCRETE_RE.test(text);
    if (!hasConcrete) {
      abstractStreak++;
      if (abstractStreak >= ABSTRACT_RUN) {
        hasAbstractRun = true;
        beatIssues.push(`${abstractStreak} abstract beats in a row.`);
      }
    } else {
      abstractStreak = 0;
    }

    beats.push({
      index: i + 1,
      type,
      text,
      timecode: formatTimecode(clock),
      durationSeconds: dur,
      wordCount: n,
      issues: beatIssues,
    });

    clock += dur;
  }

  const totalWords = beats.reduce((sum, b) => sum + b.wordCount, 0);
  const estimatedDurationSeconds = Math.round(clock * 10) / 10;
  const hookDurationSeconds = beats[0]?.durationSeconds || 0;
  const hookPasses3Seconds = hookDurationSeconds <= HOOK_WINDOW;
  const maxBeatDurationSeconds = Math.max(...beats.map(b => b.durationSeconds), 0);
  const beatExceeds4Seconds = maxBeatDurationSeconds > MAX_BEAT;

  // Loop back check (does CTA or final beat echo a key word/number from hook?)
  let loopsToStart = false;
  if (beats.length >= 2) {
    const hookWords = new Set((beats[0].text.toLowerCase().match(/\b\w{4,}\b/g) || []));
    const lastWords = (beats[beats.length - 1].text.toLowerCase().match(/\b\w{4,}\b/g) || []);
    loopsToStart = lastWords.some(w => hookWords.has(w));
    if (loopsToStart) {
      // Positive notice
    }
  }

  // Duration delta vs target
  const diff = estimatedDurationSeconds - targetDurationSeconds;
  if (Math.abs(diff) > 4.0) {
    if (diff < 0) {
      warnings.push(`Script is ${Math.abs(diff).toFixed(1)}s under ${targetDurationSeconds}s target. Add ~${Math.round(Math.abs(diff) * wps)} words or shoot concise.`);
    } else {
      warnings.push(`Script is ${diff.toFixed(1)}s over ${targetDurationSeconds}s target. Trim ~${Math.round(diff * wps)} words.`);
    }
  }

  const summary = `BEAT SHEET · ${totalWords} words · ~${estimatedDurationSeconds}s at ${wpm} wpm · target ${targetDurationSeconds}s`;

  return {
    beats,
    totalWords,
    targetDurationSeconds,
    estimatedDurationSeconds,
    wordsPerMinute: wpm,
    hookDurationSeconds,
    hookPasses3Seconds,
    maxBeatDurationSeconds,
    beatExceeds4Seconds,
    hasAbstractRun,
    loopsToStart,
    warnings,
    summary,
  };
}
