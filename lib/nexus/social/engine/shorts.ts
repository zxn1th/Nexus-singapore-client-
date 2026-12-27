export interface ShortIdeaPackage {
  day: number;
  title: string;
  niche: string;
  targetDurationSeconds: number;
  hooks: {
    curiosity: string;
    contrarian: string;
    urgency: string;
  };
  spokenScript: string;
  visualBeats: Array<{
    timestamp: string;
    visualAction: string;
    onScreenText: string;
  }>;
  captionText: string;
  hashtags: string[];
}

export function generateSevenDaysOfShorts(niche: string, topics?: string[]): ShortIdeaPackage[] {
  const defaultTopics = [
    `${niche} Tool Stack Mistakes`,
    `The Hidden Feature in ${niche} Nobody Uses`,
    `How Top Creators Automate ${niche}`,
    `Why Most ${niche} Advice is Outdated`,
    `A 60-Second Blueprint for ${niche}`,
    `Before vs After Implementing ${niche}`,
    `The #1 Rule for Scaling in ${niche}`,
  ];

  const actualTopics = topics && topics.length >= 7 ? topics : defaultTopics;

  return actualTopics.slice(0, 7).map((topic, idx) => {
    const day = idx + 1;
    return {
      day,
      title: `Day ${day}: ${topic}`,
      niche,
      targetDurationSeconds: 45,
      hooks: {
        curiosity: `If you are still doing ${topic} the traditional way, stop scrolling.`,
        contrarian: `The biggest lie about ${topic} is that you need expensive software to do it.`,
        urgency: `You have 60 seconds to fix this ${niche} mistake before it costs you audience retention.`,
      },
      spokenScript:
        `Stop making this mistake with ${topic}. Most creators waste hours tweaking superficial settings, thinking that's what drives results. But here is the reality: algorithms reward retention and clarity, not complexity. Here are the three exact rules you need to implement today: Rule one, cut your intro to under three seconds. Rule two, deliver your primary value before the fifteen-second mark. Rule three, end with an open question to drive community comments. Save this video right now so you don't lose the workflow.`,
      visualBeats: [
        {
          timestamp: "0:00 - 0:03",
          visualAction: "Fast zoom-in on face or screen with high-contrast warning banner.",
          onScreenText: `STOP MAKING THIS ${niche.toUpperCase()} MISTAKE`,
        },
        {
          timestamp: "0:03 - 0:15",
          visualAction: "Quick screen capture showing the common failure vs clean workflow.",
          onScreenText: "The Common Trap vs What Actually Works",
        },
        {
          timestamp: "0:15 - 0:35",
          visualAction: "Numbered cards appearing with dynamic sound effects for each rule.",
          onScreenText: "1. 3s Intro | 2. Immediate Value | 3. Open Loop",
        },
        {
          timestamp: "0:35 - 0:45",
          visualAction: "Direct to camera with bookmark/save icon animation.",
          onScreenText: "Save this for your next recording session 📌",
        },
      ],
      captionText: `The unvarnished truth about ${topic} in 2026. Bookmark this 60-second blueprint before your next recording session.\n\nWhich of these 3 rules are you going to implement first? Drop a comment below! 👇`,
      hashtags: [
        `#${niche.replace(/\s+/g, "").toLowerCase()}`,
        "#creatorgrowth",
        "#contentstrategy",
        "#shorts",
        "#reels",
      ],
    };
  });
}

export function formatShortsPackageMarkdown(packages: ShortIdeaPackage[]): string {
  let md = `# 7-DAY SHORTS & REELS PRODUCTION PACKAGE\n`;
  md += `**Target Formats:** YouTube Shorts · Instagram Reels · TikTok\n`;
  md += `**Standard Duration:** 30–50 Seconds per video\n`;
  md += `**Pacing Target:** ~150 Words/Minute with fast visual cut every 2.5–3 seconds\n\n---\n\n`;

  for (const p of packages) {
    md += `## 📅 DAY ${p.day}: ${p.title.toUpperCase()}\n`;
    md += `- **Niche Focus:** ${p.niche}\n`;
    md += `- **Target Duration:** ${p.targetDurationSeconds}s (~${p.spokenScript.split(" ").length} words)\n\n`;

    md += `### 🎣 3 Tested Hook Formulations:\n`;
    md += `1. **Curiosity / Pattern Interrupt:** "${p.hooks.curiosity}"\n`;
    md += `2. **Contrarian Angle:** "${p.hooks.contrarian}"\n`;
    md += `3. **High-Stakes Urgency:** "${p.hooks.urgency}"\n\n`;

    md += `### 🎙️ Spoken Teleprompter Script:\n> "${p.spokenScript}"\n\n`;

    md += `### 🎬 Visual Beat Sheet & On-Screen Captions:\n`;
    md += `| Timing | Visual Direction | On-Screen Text Overlay |\n`;
    md += `| :--- | :--- | :--- |\n`;
    for (const b of p.visualBeats) {
      md += `| \`${b.timestamp}\` | ${b.visualAction} | **${b.onScreenText}** |\n`;
    }
    md += `\n`;

    md += `### 📝 Publishing Caption & Tags:\n`;
    md += `\`\`\`text\n${p.captionText}\n\n${p.hashtags.join(" ")}\n\`\`\`\n\n---\n\n`;
  }

  return md;
}
