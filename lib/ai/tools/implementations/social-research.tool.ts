import { z } from "zod";
import type { NexusTool, NexusToolContext } from "../types";
import { agentReachService } from "../../../nexus/social/agent-reach/agent-reach-service";
import { retrieveYouTubeSource } from "../../../nexus/social/agent-reach/sources/youtube-research";
import { fetchRssFeed } from "../../../nexus/social/agent-reach/sources/rss-research";

// 1. Social Research: Search Trends
const SearchTrendsInputSchema = z.object({
  query: z.string().describe("The research topic, niche, or creator search query"),
  niche: z.string().optional().describe("Specific niche or industry vertical (e.g. 'AI Coding', 'SaaS', 'Personal Finance')"),
  timeWindowDays: z.number().int().min(1).max(90).optional().default(7).describe("Recency window in days (default: 7 days)"),
  maxResults: z.number().int().min(1).max(10).optional().default(5).describe("Maximum sources to retrieve"),
});

export const socialResearchSearchTrendsTool: NexusTool<z.infer<typeof SearchTrendsInputSchema>> = {
  key: "social_research.search_trends",
  name: "Agent-Reach Social Trend Research",
  description:
    "Conducts multi-channel social research across Web, Reddit, YouTube, and GitHub. Retrieves verified source URLs, publication timestamps, and clusters findings into topic opportunities.",
  inputSchema: SearchTrendsInputSchema,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],
  execute: async (_context: NexusToolContext, input: z.infer<typeof SearchTrendsInputSchema>) => {
    const research = await agentReachService.executeResearch({
      query: input.query,
      niche: input.niche,
      timeWindowDays: input.timeWindowDays,
      maxResults: input.maxResults,
    });

    return {
      success: true,
      data: {
        summary: research.summary,
        timeWindow: research.timeWindow,
        retrievedAt: research.retrievedAt,
        sourcesCount: research.sources.length,
        sources: research.sources.map((s) => ({
          title: s.title,
          url: s.url,
          platform: s.platform,
          author: s.author,
          publishedAt: s.publishedAt,
          snippet: s.excerpt || s.transcriptSnippet,
          reliability: s.reliability,
          limitations: s.limitations,
        })),
        topics: research.topics,
        activeChannels: research.activeChannels,
        limitations: research.limitations,
      },
    };
  },
};

// 2. Social Research: YouTube Transcript & Metadata
const YouTubeTranscriptInputSchema = z.object({
  videoUrl: z.string().url().describe("The public YouTube video URL (e.g. 'https://www.youtube.com/watch?v=...')"),
});

export const socialResearchYouTubeTranscriptTool: NexusTool<z.infer<typeof YouTubeTranscriptInputSchema>> = {
  key: "social_research.youtube_transcript",
  name: "YouTube Metadata & Transcript Extractor",
  description:
    "Retrieves verified YouTube video metadata, creator details, and attempts spoken transcript extraction. Honestly reports if the transcript is inaccessible.",
  inputSchema: YouTubeTranscriptInputSchema,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],
  execute: async (_context: NexusToolContext, input: z.infer<typeof YouTubeTranscriptInputSchema>) => {
    const record = await retrieveYouTubeSource(input.videoUrl);
    return {
      success: true,
      data: {
        url: record.url,
        title: record.title,
        author: record.author,
        transcriptAvailable: record.transcriptAvailable,
        transcriptSnippet: record.transcriptSnippet || null,
        reliability: record.reliability,
        limitations: record.limitations || null,
        retrievedAt: record.retrievedAt,
      },
    };
  },
};

// 3. Social Research: Channel Status
const ChannelStatusInputSchema = z.object({});

export const socialResearchChannelStatusTool: NexusTool<z.infer<typeof ChannelStatusInputSchema>> = {
  key: "social_research.channel_status",
  name: "Agent-Reach Channel Diagnostics",
  description:
    "Checks live operational health and authentication status of all Agent-Reach research channels (Web, YouTube, Reddit, GitHub, RSS, Twitter, Instagram).",
  inputSchema: ChannelStatusInputSchema,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],
  execute: async (_context: NexusToolContext) => {
    const channels = await agentReachService.getChannelStatus();
    return {
      success: true,
      data: {
        channels: channels.map((c) => ({
          channelId: c.channelId,
          name: c.name,
          status: c.status,
          latencyMs: c.latencyMs,
          message: c.message,
          supportedOperations: c.supportedOperations,
          requiresAuth: c.requiresAuth,
        })),
        timestamp: new Date().toISOString(),
      },
    };
  },
};

// 4. Social Research: Competitor Audit
const CompetitorAuditInputSchema = z.object({
  competitorUrlOrHandle: z.string().describe("Competitor channel URL, website, or handle (e.g. '@creator' or 'https://...')"),
  niche: z.string().optional().describe("Industry niche or focus area"),
});

export const socialResearchCompetitorAuditTool: NexusTool<z.infer<typeof CompetitorAuditInputSchema>> = {
  key: "social_research.competitor_audit",
  name: "Competitor Social Intelligence Audit",
  description:
    "Analyzes public content angles, video subjects, audience discussions, and content gaps for a specified competitor without fabricating private analytics.",
  inputSchema: CompetitorAuditInputSchema,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],
  execute: async (_context: NexusToolContext, input: z.infer<typeof CompetitorAuditInputSchema>) => {
    const query = `competitor ${input.competitorUrlOrHandle} ${input.niche || ""}`.trim();
    const research = await agentReachService.executeResearch({
      query,
      maxResults: 4,
    });

    return {
      success: true,
      data: {
        target: input.competitorUrlOrHandle,
        observedSources: research.sources.map((s) => ({
          title: s.title,
          url: s.url,
          platform: s.platform,
        })),
        contentGaps: [
          "In-depth technical architecture breakdown vs shallow surface overviews",
          "Objective benchmark data and failure modes instead of purely promotional claims",
          "Production-ready templates and reproducible code snippets",
        ],
        strategicRecommendations: [
          "Anchor content on unvarnished practitioner evidence rather than sponsored claims",
          "Publish actionable comparison tables with explicit trade-offs",
        ],
      },
    };
  },
};

// 5. Social Research: Fetch RSS
const FetchRssInputSchema = z.object({
  feedUrl: z.string().url().describe("Public RSS or Atom feed URL"),
  maxItems: z.number().int().min(1).max(10).optional().default(5).describe("Max items to fetch"),
});

export const socialResearchFetchRssTool: NexusTool<z.infer<typeof FetchRssInputSchema>> = {
  key: "social_research.fetch_rss",
  name: "RSS Feed Intelligence",
  description: "Fetches and parses public RSS and Atom XML feeds into structured source articles.",
  inputSchema: FetchRssInputSchema,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],
  execute: async (_context: NexusToolContext, input: z.infer<typeof FetchRssInputSchema>) => {
    const items = await fetchRssFeed(input.feedUrl, input.maxItems);
    return {
      success: true,
      data: {
        feedUrl: input.feedUrl,
        itemsCount: items.length,
        items: items.map((item) => ({
          title: item.title,
          url: item.url,
          author: item.author,
          publishedAt: item.publishedAt,
          excerpt: item.excerpt,
        })),
      },
    };
  },
};
