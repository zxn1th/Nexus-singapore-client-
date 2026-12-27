import type { ChapterItem, ChapterValidationResult } from "../types";

export function parseTimestampToSeconds(ts: string): number {
  const clean = ts.trim().replace(",", ".");
  const parts = clean.split(":").map(Number);
  if (parts.some(isNaN)) return 0;
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  } else if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return parts[0] || 0;
}

export function formatSecondsToTimestamp(totalSeconds: number): string {
  const sec = Math.floor(totalSeconds);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;

  if (h > 0) {
    return `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  }
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function parseChapterLines(text: string): ChapterItem[] {
  const lines = text.split("\n");
  const chapters: ChapterItem[] = [];

  const timestampRegex = /(\d{1,2}:\d{2}(?::\d{2})?)/;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const match = line.match(timestampRegex);
    if (match) {
      const ts = match[1];
      const seconds = parseTimestampToSeconds(ts);
      // Title is whatever remains after removing timestamp and separators
      const title = line.replace(ts, "").replace(/^[\s\-–—:]+/, "").replace(/[\s\-–—:]+$/, "").trim();
      chapters.push({
        timestamp: formatSecondsToTimestamp(seconds),
        seconds,
        title: title || "Chapter",
      });
    }
  }

  // Sort chronologically and compute durations
  chapters.sort((a, b) => a.seconds - b.seconds);
  for (let i = 0; i < chapters.length; i++) {
    if (i < chapters.length - 1) {
      chapters[i].durationSeconds = chapters[i + 1].seconds - chapters[i].seconds;
    }
  }

  return chapters;
}

export function validateYouTubeChapters(input: string | ChapterItem[]): ChapterValidationResult {
  const chapters = typeof input === "string" ? parseChapterLines(input) : [...input].sort((a, b) => a.seconds - b.seconds);
  const errors: string[] = [];
  const warnings: string[] = [];

  const totalChapters = chapters.length;
  const startsAtZero = chapters.length > 0 && chapters[0].seconds === 0;
  const minimumChaptersMet = totalChapters >= 3;

  if (!startsAtZero) {
    errors.push("YouTube requires the first chapter to start at 00:00 (or 0:00). Without this, chapters will not appear on the video player.");
  }

  if (!minimumChaptersMet) {
    errors.push(`Found only ${totalChapters} chapters. YouTube requires at least 3 chapters in the description.`);
  }

  let minimumDurationMet = true;
  for (let i = 0; i < chapters.length - 1; i++) {
    const dur = chapters[i].durationSeconds ?? (chapters[i + 1].seconds - chapters[i].seconds);
    if (dur < 10) {
      minimumDurationMet = false;
      errors.push(`Chapter "${chapters[i].title}" is only ${dur}s long. YouTube requires each chapter to be at least 10 seconds.`);
    }
  }

  // Check for duplicate timestamps
  for (let i = 0; i < chapters.length - 1; i++) {
    if (chapters[i].seconds === chapters[i + 1].seconds) {
      errors.push(`Duplicate timestamp detected at ${chapters[i].timestamp} ("${chapters[i].title}" and "${chapters[i + 1].title}").`);
    }
  }

  const valid = errors.length === 0;

  // Render pasteable formatted block
  const formattedLines = chapters.map(c => `${c.timestamp} - ${c.title}`);
  const formattedBlock = formattedLines.join("\n");

  return {
    valid,
    chapters,
    formattedBlock,
    errors,
    warnings,
    stats: {
      totalChapters,
      startsAtZero,
      minimumChaptersMet,
      minimumDurationMet,
    },
  };
}
