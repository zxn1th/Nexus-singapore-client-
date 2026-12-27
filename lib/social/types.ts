export type SocialPlatform = "YOUTUBE" | "INSTAGRAM";

export type SocialContentType =
  | "YT_SCRIPT"
  | "YT_PACKAGE"
  | "YT_CHAPTERS"
  | "YT_SHORTS"
  | "YT_EDIT_EDL"
  | "YT_RETENTION"
  | "IG_REEL"
  | "IG_CAROUSEL"
  | "IG_CAPTION"
  | "IG_STORY"
  | "IG_PROFILE_AUDIT"
  | "CONTENT_PLAN";

export type ContentLifecycleStatus = "DRAFT" | "IN_REVIEW" | "APPROVED" | "FAILED" | "PUBLISHED";

export interface HookScoreBreakdown {
  score: number;
  verdict: "STRONG" | "OK" | "WEAK";
  weakestDimension: string;
  weakestScore: number;
  dealbreaker?: string;
  dimensions: {
    name: string;
    score: number;
    description: string;
  }[];
}

export interface TitleThumbnailCheckResult {
  title: string;
  thumbnailText?: string;
  characterCount: number;
  desktopCut: boolean;
  mobileCut: boolean;
  hardLimit: boolean;
  mobileVisiblePreview: string;
  hasShouting: boolean;
  repeatsThumbnail: boolean;
  overlapWords: string[];
  vagueWordsFound: string[];
  issues: { type: string; message: string }[];
  positives: string[];
  verdict: "PASS" | "WARN" | "FAIL";
}

export interface ChapterItem {
  timestamp: string; // e.g. "0:00" or "1:24"
  seconds: number;
  title: string;
  durationSeconds?: number;
}

export interface ChapterValidationResult {
  valid: boolean;
  chapters: ChapterItem[];
  formattedBlock: string;
  errors: string[];
  warnings: string[];
  stats: {
    totalChapters: number;
    startsAtZero: boolean;
    minimumChaptersMet: boolean;
    minimumDurationMet: boolean;
  };
}

export interface DeadAirItem {
  type: "DEAD" | "FILLER" | "REPEAT";
  start: number;
  end: number;
  duration: number;
  timecode: string;
  description: string;
  snippet?: string;
}

export interface EditDecisionListResult {
  cuts: DeadAirItem[];
  totalCutsCount: number;
  originalDurationSeconds: number;
  removedDurationSeconds: number;
  projectedDurationSeconds: number;
  timeSavedPercent: number;
}

export interface RetentionDropPoint {
  positionSeconds: number;
  positionPercent: number;
  retentionPercent: number;
  dropAmount: number;
  transcriptSnippet?: string;
  category: "HOOK_LEAK" | "CLIFF" | "SLIDE";
}

export interface RetentionAnalysisResult {
  hookRetentionAt30s: number;
  hookLeakPercent: number;
  totalDropPoints: number;
  cliffs: RetentionDropPoint[];
  slideBleedRatePerMinute: number;
  keyDiagnoses: string[];
  actionableRecommendations: string[];
}

export interface TimedBeat {
  index: number;
  type: "HOOK" | "MID" | "CTA";
  text: string;
  timecode: string;
  durationSeconds: number;
  wordCount: number;
  issues: string[];
}

export interface ReelBeatSheetResult {
  beats: TimedBeat[];
  totalWords: number;
  targetDurationSeconds: number;
  estimatedDurationSeconds: number;
  wordsPerMinute: number;
  hookDurationSeconds: number;
  hookPasses3Seconds: boolean;
  maxBeatDurationSeconds: number;
  beatExceeds4Seconds: boolean;
  hasAbstractRun: boolean;
  loopsToStart: boolean;
  warnings: string[];
  summary: string;
}

export interface CaptionValidationResult {
  caption: string;
  charCount: number;
  hardLimitPass: boolean;
  firstLineCutPass: boolean;
  visibleFeedWindow: string;
  visiblePreviewBox: string;
  hashtagCount: number;
  hashtagLimitPass: boolean; // <= 5
  hashtags: string[];
  fillerHashtagsFound: string[];
  concreteMarkersCount: number;
  callsToActionFound: string[];
  missingKeywords: string[];
  issues: { type: string; severity: "ERROR" | "WARN"; message: string }[];
  passes: string[];
  overallStatus: "PASS" | "WARN" | "FAIL";
}

export interface HumanizePassReport {
  invisibleRemovedCount: number;
  typographicConvertedCount: number;
  lexicalSlopReplacedCount: number;
  remainingFlags: string[];
  cleanedText: string;
  changesLog: { rule: string; before: string; after: string }[];
}

export interface AIDetectionMetrics {
  burstinessScore: number; // Sentence length variation CV
  burstinessDetail: string;
  specificityScore: number; // Numbers & concrete markers
  specificityDetail: string;
  slopScore: number; // Stock terms density
  slopDetail: string;
  typographyScore: number;
  typographyDetail: string;
  overallHumanConfidenceScore: number; // 0 - 100
  verdict: "HUMAN_LIKE" | "MIXED" | "MACHINE_FLAGGED";
  diagnosticExplanation: string;
}

export interface ProfileAuditItem {
  id: string;
  category: string;
  label: string;
  maxPoints: number;
  awardedPoints: number;
  finding: string;
  recommendation: string;
  priority: "HIGH" | "MEDIUM" | "LOW";
}

export interface ProfileAuditResult {
  score: number; // out of 100
  passedChecks: number;
  failedChecks: number;
  items: ProfileAuditItem[];
  fixFirstOrder: ProfileAuditItem[];
  optimizedBioProposal: string;
}

export interface SwipeResearchItem {
  title: string;
  url?: string;
  channelOrAccount: string;
  publishedDate?: string;
  viewsOrReach: number;
  accountMedianBaseline: number;
  outlierMultiple: number; // views / median
  identifiedHookFormula?: string;
  coreTakeaway: string;
}

export interface BrandVoiceProfile {
  brandName: string;
  platforms: string[];
  contentGoals: string;
  targetAudience: string;
  voiceTone: string;
  preferredLanguage: string;
  avoidPhrases: string[];
  approvedClaims: string[];
  contentPillars: { name: string; shareOfVoice: number; goal: string }[];
  callsToAction: { type: string; phrase: string }[];
  formattingNotes: string;
  youtubeChannelName?: string;
  instagramHandle?: string;
}
