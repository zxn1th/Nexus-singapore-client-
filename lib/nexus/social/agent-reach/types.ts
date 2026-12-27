export type SocialChannelId =
  | "web"
  | "youtube"
  | "reddit"
  | "github"
  | "rss"
  | "twitter"
  | "instagram"
  | "bilibili"
  | "linkedin"
  | "v2ex"
  | "xueqiu";

export type ChannelStatus = "ONLINE" | "LIMITED" | "NEEDS_AUTH" | "OFFLINE";

export interface ChannelHealth {
  channelId: SocialChannelId;
  name: string;
  status: ChannelStatus;
  latencyMs: number;
  message: string;
  supportedOperations: string[];
  requiresAuth: boolean;
  authGuideUrl?: string;
  lastChecked: string;
}

export interface SourceEngagement {
  views?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  provenance?: string;
}

export interface SourceRecord {
  url: string;
  title: string;
  platform: SocialChannelId | string;
  author?: string;
  publishedAt?: string;
  retrievedAt: string;
  excerpt?: string;
  transcriptSnippet?: string;
  transcriptAvailable?: boolean;
  engagement?: SourceEngagement;
  reliability: "VERIFIED_PRIMARY" | "QUALITATIVE_EVIDENCE" | "INFERRED_CANDIDATE";
  limitations?: string;
}

export interface ResearchQuery {
  query: string;
  niche?: string;
  platforms?: SocialChannelId[];
  market?: string;
  language?: string;
  timeWindowDays?: number;
  maxResults?: number;
}

export interface TrendTopicCandidate {
  topic: string;
  whyCoverIt: string;
  audienceAngle: string;
  evidenceCount: number;
  supportingSourceUrls: string[];
  confidence: "HIGH" | "MEDIUM" | "EMERGING_CANDIDATE";
  recommendedFormat: "YOUTUBE_LONGFORM" | "SHORTS_REELS" | "CAROUSEL" | "THREAD" | "NEWSLETTER";
}

export interface ResearchSynthesisResult {
  query: ResearchQuery;
  retrievedAt: string;
  timeWindow: string;
  activeChannels: SocialChannelId[];
  limitedChannels: SocialChannelId[];
  sources: SourceRecord[];
  topics: TrendTopicCandidate[];
  summary: string;
  limitations: string[];
}
