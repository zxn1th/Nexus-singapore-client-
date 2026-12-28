import { z } from "zod";
import type { NexusTool } from "../types";
import {
  rankYouTubeHooks,
  lintYouTubePackage,
  validateYouTubeChapters,
  parseTimestampToSeconds,
  generateEditDecisionList,
  analyzeYouTubeRetention,
  rankResearchByChannelBaseline,
  rankInstagramHooks,
  buildReelBeatSheet,
  lintInstagramCaption,
  humanizeDraft,
  detectStyleAndFingerprint,
  auditInstagramProfile,
  rankInstagramResearchByBaseline,
} from "../../../social";

// ─────────────────────────────────────────────────────────────
// YOUTUBE NATIVE TOOLS (Adapted from Jake Schincariol's skill)
// ─────────────────────────────────────────────────────────────

const youtubeScoreHooksInput = z.object({
  hooks: z.array(z.string()).min(1).describe("List of YouTube hook lines to score"),
});

export const youtubeScoreHooksTool: NexusTool<z.infer<typeof youtubeScoreHooksInput>> = {
  key: "youtube.score_hooks",
  name: "YouTube Hook Scorer",
  description: "Evaluates YouTube hook formulations using a 5-dimension rubric with weakest-link weighting.",
  inputSchema: youtubeScoreHooksInput,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],
  async execute(_ctx, input) {
    const results = rankYouTubeHooks(input.hooks);
    return { success: true, results };
  },
};

const youtubeValidatePackageInput = z.object({
  title: z.string().describe("YouTube title to validate"),
  thumbnailText: z.string().optional().describe("Text appearing on the thumbnail"),
  topic: z.string().optional().describe("Video topic or angle"),
});

export const youtubeValidatePackageTool: NexusTool<z.infer<typeof youtubeValidatePackageInput>> = {
  key: "youtube.validate_package",
  name: "YouTube Title & Thumbnail Linter",
  description: "Lints YouTube title and thumbnail text against character limits and duplication rules.",
  inputSchema: youtubeValidatePackageInput,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],
  async execute(_ctx, input) {
    const report = lintYouTubePackage(input.title, input.thumbnailText);
    return { success: true, report };
  },
};

const youtubeValidateChaptersInput = z.object({
  chapters: z.array(z.object({
    timestamp: z.string().describe("Timestamp (e.g. '01:25')"),
    title: z.string().describe("Chapter title"),
  })).describe("List of chapters"),
  videoDurationSeconds: z.number().optional().describe("Total video length in seconds"),
});

export const youtubeValidateChaptersTool: NexusTool<z.infer<typeof youtubeValidateChaptersInput>> = {
  key: "youtube.validate_chapters",
  name: "YouTube Chapter Validator",
  description: "Validates YouTube timestamp chapters against YouTube rules (00:00 start, min 3 chapters, min 10s length).",
  inputSchema: youtubeValidateChaptersInput,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],
  async execute(_ctx, input) {
    const chapters = input.chapters.map((chapter) => ({ ...chapter, seconds: parseTimestampToSeconds(chapter.timestamp) }));
    const report = validateYouTubeChapters(chapters);
    return { success: true, report };
  },
};

const youtubeAnalyseTranscriptInput = z.object({
  cues: z.array(z.object({
    id: z.string().optional(),
    startMs: z.number(),
    endMs: z.number(),
    text: z.string(),
    speaker: z.string().optional(),
  })).describe("Transcript cues with timestamps"),
  deadAirThresholdMs: z.number().optional().default(1200),
});

export const youtubeAnalyseTranscriptTool: NexusTool<z.infer<typeof youtubeAnalyseTranscriptInput>> = {
  key: "youtube.analyse_transcript",
  name: "YouTube Transcript EDL Generator",
  description: "Analyzes spoken transcript cues to generate an Edit Decision List (EDL) removing dead air and filler loops.",
  inputSchema: youtubeAnalyseTranscriptInput,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],
  async execute(_ctx, input) {
    const cues = (input.cues || []).map((c) => ({
      start: (c.startMs || 0) / 1000,
      end: (c.endMs || 0) / 1000,
      text: c.text || "",
    }));
    const thresholdSec = (input.deadAirThresholdMs || 1200) / 1000;
    const edl = generateEditDecisionList(cues, thresholdSec);
    return { success: true, edl };
  },
};

const youtubeAnalyseRetentionInput = z.object({
  csvOrRows: z.union([
    z.string(),
    z.array(z.object({
      positionSeconds: z.number(),
      positionPercent: z.number().optional(),
      retentionPercent: z.number(),
    })),
  ]).describe("Raw CSV string or array of retention data rows"),
});

export const youtubeAnalyseRetentionTool: NexusTool<z.infer<typeof youtubeAnalyseRetentionInput>> = {
  key: "youtube.analyse_retention_export",
  name: "YouTube Retention Leak Analyzer",
  description: "Parses YouTube Studio CSV export data to identify hook drop-offs, cliffs, and slide rate.",
  inputSchema: youtubeAnalyseRetentionInput,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],
  async execute(_ctx, input) {
    const analysis = analyzeYouTubeRetention(input.csvOrRows);
    return { success: true, analysis };
  },
};

const youtubeRankResearchInput = z.object({
  videos: z.array(z.object({
    title: z.string(),
    views: z.number(),
    channelMedianViews: z.number().optional(),
    publishedDate: z.string().optional(),
    channelName: z.string().optional(),
  })),
  channelMedianViews: z.number().optional().describe("Default channel median if not provided per video"),
});

export const youtubeRankResearchTool: NexusTool<z.infer<typeof youtubeRankResearchInput>> = {
  key: "youtube.rank_research_data",
  name: "YouTube Baseline Outlier Ranker",
  description: "Calculates outlier multipliers (views / channel median) to surface genuinely viral reference videos.",
  inputSchema: youtubeRankResearchInput,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],
  async execute(_ctx, input) {
    const normalized = (input.videos || []).map((v) => ({
      title: v.title,
      views: v.views,
      channelMedianViews: v.channelMedianViews || input.channelMedianViews || 1000,
      channelName: v.channelName || "Channel",
      publishedDate: v.publishedDate,
    }));
    const ranked = rankResearchByChannelBaseline(normalized);
    return { success: true, ranked };
  },
};

// ─────────────────────────────────────────────────────────────
// INSTAGRAM NATIVE TOOLS (Adapted from Jake Schincariol's skill)
// ─────────────────────────────────────────────────────────────

const instagramScoreHooksInput = z.object({
  hooks: z.array(z.string()).min(1).describe("List of Reel hook lines to score"),
});

export const instagramScoreHooksTool: NexusTool<z.infer<typeof instagramScoreHooksInput>> = {
  key: "instagram.score_hooks",
  name: "Instagram Reel Hook Scorer",
  description: "Scores short-form Reel hooks with spoken numbers, visual curiosity, and dealbreaker penalty checks.",
  inputSchema: instagramScoreHooksInput,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],
  async execute(_ctx, input) {
    const results = rankInstagramHooks(input.hooks);
    return { success: true, results };
  },
};

const instagramBuildBeatSheetInput = z.object({
  topic: z.string().describe("Core topic or concept of the Reel"),
  targetDurationSeconds: z.number().min(5).max(90).optional().default(30),
  keyPoints: z.array(z.string()).optional(),
  voiceProfile: z.unknown().optional(),
});

export const instagramBuildBeatSheetTool: NexusTool<z.infer<typeof instagramBuildBeatSheetInput>> = {
  key: "instagram.build_beat_sheet",
  name: "Instagram Timed Reel Beat Sheet Builder",
  description: "Constructs a frame-accurate beat sheet at 165 WPM with 3s hook window and loop back.",
  inputSchema: instagramBuildBeatSheetInput,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],
  async execute(_ctx, input) {
    const script = input.topic + (input.keyPoints ? "\n" + input.keyPoints.join("\n") : "");
    const sheet = buildReelBeatSheet(script, input.targetDurationSeconds || 30);
    return { success: true, beatSheet: sheet };
  },
};

const instagramValidateCaptionInput = z.object({
  caption: z.string().describe("Feed caption text"),
});

export const instagramValidateCaptionTool: NexusTool<z.infer<typeof instagramValidateCaptionInput>> = {
  key: "instagram.validate_caption",
  name: "Instagram Feed Caption Linter",
  description: "Lints Instagram feed caption for 125-char preview box, hashtag hygiene, and call-to-action.",
  inputSchema: instagramValidateCaptionInput,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],
  async execute(_ctx, input) {
    const report = lintInstagramCaption(input.caption);
    return { success: true, report };
  },
};

const instagramHumanizeTextInput = z.object({
  text: z.string().describe("Text copy to humanize"),
});

export const instagramHumanizeTextTool: NexusTool<z.infer<typeof instagramHumanizeTextInput>> = {
  key: "instagram.humanize_text",
  name: "Instagram AI Slop Humanizer",
  description: "Applies 3-pass cleaner to strip zero-width characters, typographic fluff, and robotic stock phrases.",
  inputSchema: instagramHumanizeTextInput,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],
  async execute(_ctx, input) {
    const result = humanizeDraft(input.text);
    return { success: true, result };
  },
};

const instagramDetectStyleFlagsInput = z.object({
  text: z.string().describe("Social media text to diagnose"),
});

export const instagramDetectStyleFlagsTool: NexusTool<z.infer<typeof instagramDetectStyleFlagsInput>> = {
  key: "instagram.detect_style_flags",
  name: "Instagram Style & Authenticity Diagnostic",
  description: "Runs a 5-check diagnostic panel inspecting burstiness CV, specificity density, and stock slop.",
  inputSchema: instagramDetectStyleFlagsInput,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],
  async execute(_ctx, input) {
    const report = detectStyleAndFingerprint(input.text);
    return { success: true, report };
  },
};

const instagramAuditProfileInput = z.object({
  bio: z.string().describe("Current bio text"),
  nameField: z.string().optional().describe("Instagram name field"),
  hasTargetKeywordInName: z.boolean().optional(),
  hasClearValueProp: z.boolean().optional(),
  hasSocialProof: z.boolean().optional(),
  hasCtaLink: z.boolean().optional(),
  highlightCount: z.number().optional(),
});

export const instagramAuditProfileTool: NexusTool<z.infer<typeof instagramAuditProfileInput>> = {
  key: "instagram.audit_profile",
  name: "Instagram Profile 12-Point Auditor",
  description: "Audits Instagram bio, name field, link, and highlights using the 12-point conversion rubric.",
  inputSchema: instagramAuditProfileInput,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],
  async execute(_ctx, input) {
    const audit = auditInstagramProfile({
      handle: input.nameField ? `@${input.nameField.replace(/\s+/g, "").toLowerCase()}` : "@creator",
      displayName: input.nameField || "Creator",
      bio: input.bio || "",
      highlightsCount: input.highlightCount,
    });
    return { success: true, audit };
  },
};

const instagramRankResearchInput = z.object({
  posts: z.array(z.object({
    id: z.string().optional(),
    viewsOrLikes: z.number(),
    postType: z.string().optional(),
    captionSnippet: z.string().optional(),
    creatorMedian: z.number().optional(),
  })),
  creatorMedian: z.number().optional(),
});

export const instagramRankResearchTool: NexusTool<z.infer<typeof instagramRankResearchInput>> = {
  key: "instagram.rank_research_data",
  name: "Instagram Baseline Outlier Ranker",
  description: "Calculates outlier engagement multiples to identify top-performing viral Instagram formats.",
  inputSchema: instagramRankResearchInput,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],
  async execute(_ctx, input) {
    const posts = (input.posts || []).map((p) => ({
      captionOrTitle: p.captionSnippet || p.id || "Reel",
      reachOrViews: p.viewsOrLikes || 0,
      accountMedianReach: p.creatorMedian || input.creatorMedian || 1000,
      accountHandle: "@creator",
      format: p.postType,
    }));
    const ranked = rankInstagramResearchByBaseline(posts);
    return { success: true, ranked };
  },
};
