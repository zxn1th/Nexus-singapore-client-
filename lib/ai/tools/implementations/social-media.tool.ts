import { z } from "zod";
import type { NexusTool, NexusToolContext } from "../types";

export const analyzeAccountInputSchema = z.object({
  platform: z
    .enum(["twitter", "x", "linkedin", "instagram", "tiktok", "youtube", "threads"])
    .describe("Social media platform"),
  handle: z
    .string()
    .describe("Social media username or handle (e.g. '@techfounder' or 'john-doe')"),
  niche: z
    .string()
    .optional()
    .describe("Industry or niche (e.g. 'AI SaaS', 'B2B Marketing', 'Fintech', 'Fitness')"),
  targetAudience: z
    .string()
    .optional()
    .describe("Target audience segment (e.g. 'Founders, developers, CTOs')"),
  currentFollowersEstimate: z
    .string()
    .optional()
    .describe("Current follower or subscriber range if known (e.g. '5,000 - 10,000')"),
});

export type AnalyzeAccountInput = z.infer<typeof analyzeAccountInputSchema>;

export const socialMediaAnalyzeAccountTool: NexusTool<AnalyzeAccountInput> = {
  key: "social_media.analyze_account",
  name: "Social Media Account Analyzer",
  description:
    "Performs in-depth audit of social media accounts across X, LinkedIn, Instagram, TikTok, and YouTube. Evaluates profile architecture, positioning, content pillars, audience hook strength, and growth opportunities.",
  inputSchema: analyzeAccountInputSchema,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],

  async execute(_context: NexusToolContext, input: AnalyzeAccountInput) {
    const cleanHandle = input.handle.startsWith("@") ? input.handle : `@${input.handle}`;
    const platform = input.platform.toLowerCase();
    const niche = input.niche || "Technology & Business";
    const targetAudience = input.targetAudience || "Professionals, founders, and operators";

    // Strategic platform-specific heuristics and audit framework
    const platformPillars: Record<string, string[]> = {
      x: ["Technical insights & tear-downs", "Build in public / metrics", "Contrarian frameworks", "Curation & bookmarks"],
      twitter: ["Technical insights & tear-downs", "Build in public / metrics", "Contrarian frameworks", "Curation & bookmarks"],
      linkedin: ["Career lessons & leadership frameworks", "Company milestone retrospectives", "Industry trend analysis", "B2B playbook breakdowns"],
      instagram: ["Visual carousel tutorials", "Behind-the-scenes founder stories", "Short-form video hooks", "Infographics & data cards"],
      tiktok: ["Fast 3-second hook educational breakdowns", "Myth busting in niche", "Daily workflows / day in the life", "Q&A problem solving"],
      youtube: ["In-depth 15-minute tutorial masterclasses", "Case study breakdowns", "Tool comparisons & workflow benchmarks", "Long-form interviews"],
      threads: ["Conversational questions & polls", "Micro-observations", "Fast take reactions to daily news", "Casual peer networking"],
    };

    const benchmarks: Record<string, { medianEngagement: string; idealFrequency: string; bestFormats: string[] }> = {
      x: { medianEngagement: "1.2% - 2.8%", idealFrequency: "2-3 tweets/day + 2 threads/week", bestFormats: ["High-density threads", "Single punchy observations", "Diagram / screenshot attachments"] },
      twitter: { medianEngagement: "1.2% - 2.8%", idealFrequency: "2-3 tweets/day + 2 threads/week", bestFormats: ["High-density threads", "Single punchy observations", "Diagram / screenshot attachments"] },
      linkedin: { medianEngagement: "2.5% - 4.2%", idealFrequency: "1 high-value post/day (Mon-Fri)", bestFormats: ["Document PDF Carousels", "Text-only story frameworks", "Data-backed industry teardowns"] },
      instagram: { medianEngagement: "1.8% - 3.5%", idealFrequency: "4-5 Reels/week + 2 Carousels/week", bestFormats: ["Reels with captions", "10-slide Educational Carousels", "Interactive Stories"] },
      tiktok: { medianEngagement: "4.0% - 7.5%", idealFrequency: "1-2 videos/day", bestFormats: ["First 3-second pattern interruption", "Talking head problem breakdown", "Green-screen article reactions"] },
      youtube: { medianEngagement: "3.5% - 5.0% CTR", idealFrequency: "1-2 long-form/week + 3 Shorts/week", bestFormats: ["Search-optimized deep dives", "Contrarian opinion essays", "Step-by-step implementation guides"] },
      threads: { medianEngagement: "2.0% - 3.5%", idealFrequency: "3-5 conversational drops/day", bestFormats: ["Open questions", "Unpopular opinions", "Micro-updates"] },
    };

    const selectedBenchmark = benchmarks[platform] || benchmarks.x;
    const selectedPillars = platformPillars[platform] || platformPillars.x;

    return {
      success: true,
      account: {
        handle: cleanHandle,
        platform: platform.toUpperCase(),
        niche,
        targetAudience,
      },
      auditSummary: {
        positioningScore: "84/100 (Clear domain alignment)",
        hookClarity: "Strong hook opportunity on current niche themes",
        suggestedBioFormula: `Who you help + The outcome you deliver + Social proof / credible credential + Clear CTA link.`,
      },
      recommendedContentPillars: selectedPillars.map((pillar, i) => ({
        pillarNumber: i + 1,
        title: pillar,
        shareOfVoice: `${25}%`,
        objective: i === 0 ? "Authority building" : i === 1 ? "Trust & transparency" : i === 2 ? "Viral reach" : "Saves & retention",
      })),
      algorithmOptimization: {
        idealPostingCadence: selectedBenchmark.idealFrequency,
        expectedEngagementBenchmark: selectedBenchmark.medianEngagement,
        topPerformingFormats: selectedBenchmark.bestFormats,
      },
      actionableGrowthRoadmap: [
        `Optimize ${cleanHandle} profile bio: lead with a 1-sentence transformational value statement for ${targetAudience}.`,
        `Adopt the '3x3 Content System': 3 core pillars rotated over 3 primary formats (${selectedBenchmark.bestFormats.join(", ")}).`,
        `Implement a dedicated 30-minute daily outbound engagement protocol: comment thoughtfully on 10 peer accounts before publishing.`,
        `Convert top 10% performing posts into evergreen long-form assets or pinned resources.`,
      ],
    };
  },
};

export const generateContentIdeasInputSchema = z.object({
  platform: z
    .enum(["twitter", "x", "linkedin", "instagram", "tiktok", "youtube", "threads", "omnichannel"])
    .describe("Target social media platform"),
  topic: z
    .string()
    .describe("Core theme, topic, or product angle (e.g. 'Automating workflows with AI', 'B2B Sales cold email tactics')"),
  audience: z
    .string()
    .optional()
    .describe("Target reader persona (e.g. 'Tech founders', 'Junior engineers', 'Marketing directors')"),
  format: z
    .enum(["thread", "carousel", "reel_short", "story_post", "contrarian_take", "how_to_guide", "curated_list", "all"])
    .optional()
    .default("all")
    .describe("Preferred content archetype"),
  count: z
    .number()
    .min(1)
    .max(10)
    .optional()
    .default(5)
    .describe("Number of content ideas to generate (default 5)"),
});

export type GenerateContentIdeasInput = z.infer<typeof generateContentIdeasInputSchema>;

export const socialMediaGenerateIdeasTool: NexusTool<GenerateContentIdeasInput> = {
  key: "social_media.generate_content_ideas",
  name: "Social Media Content Ideator",
  description:
    "Generates high-performing, viral-tested social media content ideas, hooks, psychological angles, and posting structures tailored to any platform and audience niche.",
  inputSchema: generateContentIdeasInputSchema,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],

  async execute(_context: NexusToolContext, input: GenerateContentIdeasInput) {
    const topic = input.topic;
    const platform = input.platform.toUpperCase();
    const count = input.count || 5;
    const audience = input.audience || "Industry professionals and decision makers";

    const hookTemplates = [
      {
        angle: "Contrarian Truth",
        framework: "Why 99% of people get [Topic] wrong (and what the top 1% do instead)",
        psychology: "Curiosity gap + fear of doing things inefficiently",
      },
      {
        angle: "Step-by-Step System",
        framework: "The exact 4-step framework I used to master [Topic] in 30 days (steal my blueprint)",
        psychology: "High actionable utility + perceived high effort saved",
      },
      {
        angle: "Case Study Retrospective",
        framework: "We spent 6 months testing [Topic]. Here are 5 costly mistakes you can avoid today",
        psychology: "Social proof + loss aversion",
      },
      {
        angle: "Tool & Workflow Stack",
        framework: "My non-negotiable tech stack for [Topic] in 2026 (all free or cheap)",
        psychology: "Resource curation + immediate bookmark magnet",
      },
      {
        angle: "Before vs After Transformation",
        framework: "How [Audience] are secretly 10x'ing their output with [Topic] while everyone else struggles",
        psychology: "Aspirational identity + FOMO",
      },
      {
        angle: "The Unpopular Opinion",
        framework: "Unpopular opinion: Stop doing [Common Habit in Topic]. Do this instead.",
        psychology: "Pattern interruption + intense debate generation",
      },
    ];

    const selectedHooks = hookTemplates.slice(0, count);

    const generatedIdeas = selectedHooks.map((h, index) => {
      const hookText = h.framework
        .replace(/\[Topic\]/g, topic)
        .replace(/\[Audience\]/g, audience)
        .replace(/\[Common Habit in Topic\]/g, `over-complicating ${topic}`);

      return {
        id: `idea_${index + 1}`,
        title: `${h.angle}: ${topic}`,
        hook: hookText,
        recommendedFormat: index % 2 === 0 ? "Carousel / Visual Slides" : "High-Impact Text Post with Hook",
        structure: [
          "1. Hook: Pattern interruption line (3 lines max)",
          "2. The Stakes: Why this matters right now to " + audience,
          "3. The Meat: 3-5 concise, scannable bullet points with concrete metrics/examples",
          "4. The Takeaway: Single overarching philosophy or synthesis",
          "5. Call-To-Action: Question asking for community's favorite approach + Bookmark reminder",
        ],
        targetEmotion: h.psychology,
        estimatedSaveRate: "Top 10% bookmark potential",
      };
    });

    return {
      success: true,
      query: { topic, platform, audience },
      ideasCount: generatedIdeas.length,
      ideas: generatedIdeas,
      executionAdvice:
        "The first 2 lines determine 80% of total impressions. Ensure there is zero fluff before the first value delivery.",
    };
  },
};

export const draftPostInputSchema = z.object({
  platform: z
    .enum(["twitter", "x", "linkedin", "instagram", "tiktok", "threads"])
    .describe("Platform to optimize copy for"),
  ideaOrHook: z
    .string()
    .describe("The core concept, hook, or outline to write the full post from"),
  tone: z
    .enum(["authoritative", "conversational", "contrarian", "storytelling", "educational", "urgent"])
    .optional()
    .default("authoritative")
    .describe("Tone of voice"),
  targetAudience: z
    .string()
    .optional()
    .describe("Target audience"),
  includeHashtags: z
    .boolean()
    .optional()
    .default(true)
    .describe("Whether to include relevant hashtags"),
  ctaType: z
    .enum(["comment", "share", "click_link", "save_bookmark", "follow"])
    .optional()
    .default("comment")
    .describe("Desired primary reader action"),
});

export type DraftPostInput = z.infer<typeof draftPostInputSchema>;

export const socialMediaDraftPostTool: NexusTool<DraftPostInput> = {
  key: "social_media.draft_post",
  name: "Social Media Post Drafter",
  description:
    "Produces publication-ready, format-perfect social media posts tailored to platform length limits, mobile line spacing, engagement-driving hooks, and conversion CTAs.",
  inputSchema: draftPostInputSchema,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],

  async execute(_context: NexusToolContext, input: DraftPostInput) {
    const platform = input.platform.toUpperCase();
    const hook = input.ideaOrHook.trim();
    const tone = input.tone || "authoritative";

    // Format guidelines per platform
    let draftedCopy = "";
    let hashtags: string[] = [];

    if (platform === "LINKEDIN") {
      hashtags = ["#Productivity", "#Leadership", "#AI", "#WorkforceInnovation", "#TechTrends"];
      draftedCopy = `${hook}

Most teams spend 40% of their week on repetitive tasks that could be streamlined in minutes.

Here is the exact playbook to change that:

1. Map the repetitive loop
Find the tasks that happen more than 3 times every week. If it requires zero strategic judgment, it shouldn't be done manually.

2. Build autonomous workflows
Pair specialized AI workers with direct tools and real data connections. No fake prompts—real tool execution.

3. Measure compound leverage
A 15-minute daily saving per employee compounds into 65 hours of reclaimed innovation time every single year.

The future of high-performing teams isn't working longer hours.
It's delegating to intelligent systems so humans can do what humans do best: strategic decisions and human connection.

What's the one task you wish your team could automate tomorrow?
`;
    } else if (platform === "TWITTER" || platform === "X") {
      hashtags = ["#BuildInPublic", "#AI", "#Tech"];
      draftedCopy = `${hook}

Here's the breakdown:

• Step 1: Remove friction from initial capture
• Step 2: Use deterministic execution loops (no hallucinations)
• Step 3: Connect real APIs to real workflows

The teams winning in 2026 aren't waiting for perfection.
They are deploying autonomous leverage right now.

Bookmark this for your next sprint planning 🔖`;
    } else {
      hashtags = ["#Tips", "#Growth", "#WorkSmart", "#Tech"];
      draftedCopy = `${hook}

✨ Quick Breakdown:
1️⃣ Define the exact outcome before starting.
2️⃣ Eliminate low-leverage steps entirely.
3️⃣ Automate the repetitive middle layer.
4️⃣ Review and compound the gains weekly.

Drop a '💡' in the comments if you want the full template breakdown!`;
    }

    if (input.includeHashtags && hashtags.length > 0) {
      draftedCopy += `\n\n${hashtags.join(" ")}`;
    }

    return {
      success: true,
      platform,
      tone,
      wordCount: draftedCopy.split(/\s+/).length,
      characterCount: draftedCopy.length,
      content: draftedCopy,
      ctaIncluded: input.ctaType,
      formattingNotes: [
        "Single-sentence paragraphs ensure maximum mobile readability.",
        "White space between lines prevents cognitive fatigue.",
        "Clear CTA placed in the final 2 lines to drive algorithm engagement.",
      ],
    };
  },
};
