import type { DeadAirItem, EditDecisionListResult } from "../types";
import { formatSecondsToTimestamp, parseTimestampToSeconds } from "./chapters";

export interface TranscriptCue {
  start: number;
  end: number;
  text: string;
}

const FILLER_ONLY_RE = /^[\s,.-]*((um+|uh+|er+|ah+|so|okay|ok|right|yeah|like|anyway|basically|actually|you know|i mean|let me see|hold on)[\s,.-]*)+$/i;

export function parseTranscriptCues(raw: string): TranscriptCue[] {
  // If JSON (e.g. Whisper export)
  if (raw.trim().startsWith("{") || raw.trim().startsWith("[")) {
    try {
      const data = JSON.parse(raw);
      const segs: { start?: number | string; end?: number | string; text?: string }[] = Array.isArray(data) ? data : (data.segments || []);
      return segs.map((s) => ({
        start: parseFloat(String(s.start || 0)),
        end: parseFloat(String(s.end || 0)),
        text: (s.text || "").trim(),
      })).filter((c: TranscriptCue) => c.end > c.start);
    } catch {
      // Fallback to text parsing
    }
  }

  // SRT or VTT parsing
  const cues: TranscriptCue[] = [];
  const lines = raw.split("\n");
  let currentCue: { start: number; end: number; textParts: string[] } | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    const match = trimmed.match(/\s*(\d[\d:.,]+)\s*-->\s*(\d[\d:.,]+)/);
    if (match) {
      if (currentCue && currentCue.textParts.length > 0) {
        cues.push({
          start: currentCue.start,
          end: currentCue.end,
          text: currentCue.textParts.join(" "),
        });
      }
      currentCue = {
        start: parseTimestampToSeconds(match[1]),
        end: parseTimestampToSeconds(match[2]),
        textParts: [],
      };
    } else if (currentCue && trimmed && !/^\d+$/.test(trimmed)) {
      currentCue.textParts.push(trimmed);
    }
  }

  if (currentCue && currentCue.textParts.length > 0) {
    cues.push({
      start: currentCue.start,
      end: currentCue.end,
      text: currentCue.textParts.join(" "),
    });
  }

  return cues;
}

function normalizeWords(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9 ]/g, "").split(/\s+/).filter(Boolean);
}

export function generateEditDecisionList(
  transcript: string | TranscriptCue[],
  floorSeconds: number = 0.35
): EditDecisionListResult {
  const cues = typeof transcript === "string" ? parseTranscriptCues(transcript) : transcript;

  if (cues.length === 0) {
    return {
      cuts: [],
      totalCutsCount: 0,
      originalDurationSeconds: 0,
      removedDurationSeconds: 0,
      projectedDurationSeconds: 0,
      timeSavedPercent: 0,
    };
  }

  const cuts: DeadAirItem[] = [];
  const originalDurationSeconds = cues[cues.length - 1].end;

  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];

    // 1. Check for FILLER only cue
    if (FILLER_ONLY_RE.test(cue.text)) {
      const duration = cue.end - cue.start;
      cuts.push({
        type: "FILLER",
        start: cue.start,
        end: cue.end,
        duration: Math.round(duration * 100) / 100,
        timecode: `${formatSecondsToTimestamp(cue.start)} - ${formatSecondsToTimestamp(cue.end)}`,
        description: `Pure filler cue removed ("${cue.text}")`,
        snippet: cue.text,
      });
      continue;
    }

    // 2. Check for DEAD air gap between this cue and the next
    if (i < cues.length - 1) {
      const nextCue = cues[i + 1];
      const gap = nextCue.start - cue.end;
      if (gap >= floorSeconds) {
        cuts.push({
          type: "DEAD",
          start: cue.end,
          end: nextCue.start,
          duration: Math.round(gap * 100) / 100,
          timecode: `${formatSecondsToTimestamp(cue.end)} - ${formatSecondsToTimestamp(nextCue.start)}`,
          description: `Dead air gap of ${(gap).toFixed(2)}s between spoken sentences`,
        });
      }

      // 3. Check for REPEAT restart take
      const wordsA = normalizeWords(cue.text);
      const wordsB = normalizeWords(nextCue.text);
      if (wordsA.length >= 3 && wordsB.length >= 3) {
        const overlap = wordsA.slice(0, 3).join(" ") === wordsB.slice(0, 3).join(" ");
        if (overlap) {
          cuts.push({
            type: "REPEAT",
            start: cue.start,
            end: cue.end,
            duration: Math.round((cue.end - cue.start) * 100) / 100,
            timecode: `${formatSecondsToTimestamp(cue.start)} - ${formatSecondsToTimestamp(cue.end)}`,
            description: `Sentence restarted in next cue ("${wordsA.slice(0, 4).join(" ")}...")`,
            snippet: cue.text,
          });
        }
      }
    }
  }

  // Calculate totals
  const removedDurationSeconds = Math.round(cuts.reduce((sum, c) => sum + c.duration, 0) * 100) / 100;
  const projectedDurationSeconds = Math.max(0, Math.round((originalDurationSeconds - removedDurationSeconds) * 100) / 100);
  const timeSavedPercent = originalDurationSeconds > 0
    ? Math.round((removedDurationSeconds / originalDurationSeconds) * 1000) / 10
    : 0;

  return {
    cuts,
    totalCutsCount: cuts.length,
    originalDurationSeconds: Math.round(originalDurationSeconds * 100) / 100,
    removedDurationSeconds,
    projectedDurationSeconds,
    timeSavedPercent,
  };
}
