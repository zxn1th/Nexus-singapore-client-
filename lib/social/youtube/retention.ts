import type { RetentionAnalysisResult, RetentionDropPoint } from "../types";
import { formatSecondsToTimestamp } from "./chapters";
import { parseTranscriptCues, type TranscriptCue } from "./deadair";

export interface RetentionDataPoint {
  positionSeconds: number;
  positionPercent?: number;
  retentionPercent: number;
}

export function parseRetentionCsv(csvContent: string, videoDurationSeconds?: number): RetentionDataPoint[] {
  const lines = csvContent.trim().split("\n");
  const data: RetentionDataPoint[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || /position|retention|time|percent/i.test(line)) continue;

    const parts = line.split(",").map(p => p.trim().replace(/%/g, "").replace(/"/g, ""));
    if (parts.length >= 2) {
      const pos = parseFloat(parts[0]);
      const ret = parseFloat(parts[1]);
      if (!isNaN(pos) && !isNaN(ret)) {
        data.push({
          positionSeconds: pos,
          retentionPercent: ret,
        });
      }
    }
  }

  // Detect whether pos was in percentages (<= 100) or actual seconds
  const maxPos = Math.max(...data.map(d => d.positionSeconds), 0);
  const isPercentAxis = maxPos <= 100.5 && !videoDurationSeconds;

  if (isPercentAxis) {
    const assumedDuration = videoDurationSeconds || 600; // default 10m if duration unstated
    return data.map(d => ({
      positionSeconds: (d.positionSeconds / 100) * assumedDuration,
      positionPercent: d.positionSeconds,
      retentionPercent: d.retentionPercent,
    })).sort((a, b) => a.positionSeconds - b.positionSeconds);
  }

  return data.sort((a, b) => a.positionSeconds - b.positionSeconds);
}

export function analyzeYouTubeRetention(
  csvData: string | RetentionDataPoint[],
  transcriptContent?: string,
  videoDurationSeconds?: number
): RetentionAnalysisResult {
  const points = typeof csvData === "string" ? parseRetentionCsv(csvData, videoDurationSeconds) : csvData;

  if (points.length < 5) {
    return {
      hookRetentionAt30s: 100,
      hookLeakPercent: 0,
      totalDropPoints: 0,
      cliffs: [],
      slideBleedRatePerMinute: 0,
      keyDiagnoses: ["Insufficient data points in CSV export. Ensure at least 5-10 timestamped retention rows are included."],
      actionableRecommendations: ["Download standard CSV export directly from YouTube Studio -> Analytics -> Engagement -> Audience retention."],
    };
  }

  const cues: TranscriptCue[] = transcriptContent ? parseTranscriptCues(transcriptContent) : [];

  function findTranscriptAt(sec: number): string | undefined {
    if (!cues.length) return undefined;
    const match = cues.find(c => sec >= c.start && sec <= c.end + 2);
    return match ? match.text : undefined;
  }

  // 1. Hook leak analysis (at 30 seconds mark or position ~ 30s)
  const initialRetention = points[0].retentionPercent;
  const pointAt30s = points.find(p => p.positionSeconds >= 30) || points[Math.min(points.length - 1, 3)];
  const hookRetentionAt30s = Math.round(pointAt30s.retentionPercent * 10) / 10;
  const hookLeakPercent = Math.max(0, Math.round((initialRetention - hookRetentionAt30s) * 10) / 10);

  // 2. Identify cliffs (steep sudden drops >= 3.5%)
  const cliffs: RetentionDropPoint[] = [];
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const delta = prev.retentionPercent - curr.retentionPercent;

    if (delta >= 3.5) {
      cliffs.push({
        positionSeconds: curr.positionSeconds,
        positionPercent: curr.positionPercent || 0,
        retentionPercent: curr.retentionPercent,
        dropAmount: Math.round(delta * 10) / 10,
        transcriptSnippet: findTranscriptAt(curr.positionSeconds),
        category: curr.positionSeconds <= 30 ? "HOOK_LEAK" : "CLIFF",
      });
    }
  }

  // 3. Middle slide bleed rate (between 30s and 80% mark)
  const totalDuration = points[points.length - 1].positionSeconds;
  const middlePoints = points.filter(p => p.positionSeconds >= 30 && p.positionSeconds <= totalDuration * 0.85);

  let slideBleedRatePerMinute = 0;
  if (middlePoints.length >= 2) {
    const startMiddle = middlePoints[0];
    const endMiddle = middlePoints[middlePoints.length - 1];
    const drop = startMiddle.retentionPercent - endMiddle.retentionPercent;
    const minutes = Math.max(1, (endMiddle.positionSeconds - startMiddle.positionSeconds) / 60);
    slideBleedRatePerMinute = Math.max(0, Math.round((drop / minutes) * 10) / 10);
  }

  // Build key diagnoses
  const keyDiagnoses: string[] = [];
  const actionableRecommendations: string[] = [];

  if (hookLeakPercent > 30) {
    keyDiagnoses.push(`Critical Hook Leak: Lost ${hookLeakPercent}% of viewers in the first 30 seconds.`);
    actionableRecommendations.push("Eliminate introductory chatter. Deliver the core hook and value promise in the first 5 seconds.");
  } else if (hookLeakPercent > 18) {
    keyDiagnoses.push(`Moderate Hook Leak: Lost ${hookLeakPercent}% in the first 30 seconds.`);
    actionableRecommendations.push("Shorten the premise setup and add visual pattern interrupts (b-roll, on-screen text) earlier.");
  } else {
    keyDiagnoses.push(`Healthy Hook Retention: Held ${hookRetentionAt30s}% of viewers past the 30-second mark.`);
  }

  if (cliffs.length > 0) {
    keyDiagnoses.push(`Detected ${cliffs.length} steep retention cliff(s) where viewer drop-off accelerated.`);
    for (const c of cliffs.slice(0, 3)) {
      const ts = formatSecondsToTimestamp(c.positionSeconds);
      const detail = c.transcriptSnippet ? ` while saying: "${c.transcriptSnippet}"` : "";
      actionableRecommendations.push(`Address cliff at ${ts} (-${c.dropAmount}%)${detail}. Review editing pacing or topic transitions here.`);
    }
  }

  if (slideBleedRatePerMinute > 6.0) {
    keyDiagnoses.push(`High Middle Slide: Bleeding ${slideBleedRatePerMinute}% retention per minute during the body.`);
    actionableRecommendations.push("Inject open loops, secondary questions, or chapter-based milestone payoffs throughout the mid-section.");
  } else {
    keyDiagnoses.push(`Controlled Middle Slide: Bleed rate is steady at ${slideBleedRatePerMinute}%/min.`);
  }

  return {
    hookRetentionAt30s,
    hookLeakPercent,
    totalDropPoints: points.length,
    cliffs,
    slideBleedRatePerMinute,
    keyDiagnoses,
    actionableRecommendations,
  };
}
