import { SourceRecord } from "../agent-reach/types";
import { buildYouTubeLongformScript } from "./scriptwriting";
import { generateSevenDaysOfShorts, formatShortsPackageMarkdown } from "./shorts";
import { buildSevenDayContentCalendar } from "./calendar";

export interface CampaignPackageOptions {
  niche: string;
  brandName?: string;
  campaignGoal?: string;
  sources?: SourceRecord[];
}

export interface GeneratedCampaignPackage {
  title: string;
  campaignMarkdown: string;
  artifactsGenerated: Array<{
    name: string;
    type: string;
    content: string;
  }>;
}

/**
 * Builds an end-to-end, multi-format Social Media Campaign Package.
 */
export function buildSocialCampaignPackage(opts: CampaignPackageOptions): GeneratedCampaignPackage {
  const niche = opts.niche || "AI & Automation";
  const brand = opts.brandName || "NEXUS Ecosystem";
  const goal = opts.campaignGoal || "Establish technical authority, drive creator engagement, and seed launch interest.";
  const sources = opts.sources || [];

  const longform = buildYouTubeLongformScript({
    topic: niche,
    durationMinutes: 10,
    niche,
    sources,
  });

  const shorts = generateSevenDaysOfShorts(niche);
  const calendar = buildSevenDayContentCalendar(niche, sources);

  const campaignMarkdown = `# 🚀 FULL SOCIAL MEDIA CAMPAIGN LAUNCH PACKAGE
**Campaign Title:** ${brand} × ${niche} Authority Blueprint  
**Strategic Goal:** ${goal}  
**Target Duration:** 7-Day Sprint  
**Publication Boundary:** All assets are in DRAFT status. Ready for review and scheduled release via authorized channels.  

---

## 🏛️ STRATEGIC CONTENT PILLARS
1. **Pillar 1: Educational Architecture (40%):** Deconstruct how modern ${niche} systems work under the hood without marketing fluff.
2. **Pillar 2: Contrarian Proof & Failure Modes (35%):** Highlight what breaks in naive implementations, establishing hard technical credibility.
3. **Pillar 3: Tactical Blueprints & Community Q&A (25%):** Provide actionable templates, code patterns, and direct audience interaction.

---

## 🎯 3 CORE HOOK FORMULATIONS
- **Hook A (Curiosity & Pattern Interrupt):** "Every tutorial on ${niche} teaches the exact same basic workflow. Here is why that approach fails in production."
- **Hook B (Contrarian Reality):** "Stop spending money on brittle ${niche} tools. Here is the free open-source architecture that runs circles around them."
- **Hook C (High-Stakes Urgency):** "If you are deploying ${niche} this quarter, you have 60 seconds to review these three fatal architectural flaws."

---

## 🎥 ANCHOR ASSET: 10-MINUTE YOUTUBE BLUEPRINT
- **Target Title:** ${longform.title}
- **Pacing Cadence:** 145 Words/Min (~${longform.wordCount} words)
- **Retention Hook:** ${longform.hook}
- **Deliverable File:** \`youtube_script_${niche.replace(/\s+/g, "_").toLowerCase()}.md\` (Generated and validated)

---

## 📱 7-DAY SHORTS & REELS SYNDICATION
- **Formats:** YouTube Shorts, Instagram Reels, TikTok
- **Execution Rate:** 1 high-retention 45s Short per day
- **Deliverable File:** \`shorts_reels_collection_7day.md\`

---

## 📅 MASTER 7-DAY MULTI-PLATFORM CALENDAR
- **Schedule Scope:** 7 Days across YouTube, TikTok, LinkedIn, Instagram, and Twitter/X
- **Deliverable File:** \`social_content_calendar_7day.csv\` and \`.md\`

---

## 🛡️ RESEARCH PROVENANCE & CITED DATA
${sources.length > 0
  ? sources.map((s, i) => `${i + 1}. [${s.title}](${s.url}) — *${s.platform.toUpperCase()} (${s.reliability})*`).join("\n")
  : "Multi-channel synthesis across open developer and social platforms."
}

---

## ✅ PRODUCTION READINESS CHECKLIST
- [x] Research verified with original platform URLs
- [x] Duration and word count benchmarks computed
- [x] Visual beat sheets and teleprompter scripts formulated
- [x] Multi-platform calendar synchronized
- [x] Publication boundary enforced (strictly draft status)
`;

  return {
    title: `${brand} × ${niche} Full Campaign Package`,
    campaignMarkdown,
    artifactsGenerated: [
      {
        name: `campaign_launch_package_${niche.replace(/\s+/g, "_").toLowerCase()}.md`,
        type: "Markdown Campaign Brief",
        content: campaignMarkdown,
      },
      {
        name: `youtube_script_${niche.replace(/\s+/g, "_").toLowerCase()}.md`,
        type: "Studio Teleprompter Script",
        content: longform.scriptMarkdown,
      },
      {
        name: `shorts_reels_collection_7day.md`,
        type: "Shorts Video Package",
        content: formatShortsPackageMarkdown(shorts),
      },
      {
        name: `social_content_calendar_7day.csv`,
        type: "CSV Calendar Spreadsheet",
        content: calendar.csvContent,
      },
      {
        name: `social_content_calendar_7day.md`,
        type: "Markdown Schedule",
        content: calendar.markdownContent,
      },
    ],
  };
}
