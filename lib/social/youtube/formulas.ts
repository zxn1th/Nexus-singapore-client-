export interface YouTubeHookFormula {
  id: string;
  name: string;
  structure: string;
  example: string;
  psychology: string;
}

export const YOUTUBE_HOOK_FORMULAS: YouTubeHookFormula[] = [
  {
    id: "yt_01",
    name: "The Quantified Cost",
    structure: "I spent [X time/money] so you don't have to.",
    example: "I spent $12,000 testing 40 AI productivity tools so you don't waste your weekend.",
    psychology: "Leverage and effort-saving. Immediate ROI on viewer's time.",
  },
  {
    id: "yt_02",
    name: "The Contrarian Warning",
    structure: "Stop doing [Common Practice]. Here is what actually works.",
    example: "Stop sending cold outreach on LinkedIn. The top 1% shifted to this exact signal instead.",
    psychology: "Pattern interruption and loss aversion.",
  },
  {
    id: "yt_03",
    name: "The Hidden Truth",
    structure: "Nobody tells you that [uncomfortable reality of topic].",
    example: "Nobody tells you that scaling past $50k/mo breaks almost every tool you currently use.",
    psychology: "Insider access and curiosity gap.",
  },
  {
    id: "yt_04",
    name: "The Extreme Experiment",
    structure: "I replaced my [essential resource/team] with [new system] for 30 days.",
    example: "I replaced my entire engineering sprint planning with an autonomous AI worker for 30 days.",
    psychology: "Extreme stakes and curiosity about outcome.",
  },
  {
    id: "yt_05",
    name: "The Reverse Engineering",
    structure: "How [Recognizable Entity] secretly dominates [Niche] using one simple rule.",
    example: "How Stripe quietly processes billions without a traditional customer support queue.",
    psychology: "High-status social proof and blueprint extraction.",
  },
  {
    id: "yt_06",
    name: "The Timeline Crunch",
    structure: "Everything I learned about [Complex Skill] in [X Years], distilled into [Y Minutes].",
    example: "Everything I learned scaling B2B SaaS over 7 years, condensed into 18 minutes.",
    psychology: "Maximum compression and high information density.",
  },
  {
    id: "yt_07",
    name: "The Immediate Disqualification",
    structure: "If you're still [outdated habit], this video is going to sting.",
    example: "If you're still writing SQL queries by hand in 2026, this breakdown will make you rethink your stack.",
    psychology: "Ego challenge and curiosity about the replacement.",
  },
  {
    id: "yt_08",
    name: "The Costly Mistake",
    structure: "The $10,000 mistake almost every [Persona] makes when starting [Action].",
    example: "The $25,000 mistake founders make when choosing their first cloud database.",
    psychology: "Fear of missing out and avoiding catastrophic errors.",
  },
  {
    id: "yt_09",
    name: "The Before & After Reality",
    structure: "This is what happens when you switch from [Old Way] to [New Way].",
    example: "This is what happened to our retention rate when we deleted 80% of our onboarding emails.",
    psychology: "Visual transformation and metric curiosity.",
  },
  {
    id: "yt_10",
    name: "The Single Variable",
    structure: "The only reason [Group A] beats [Group B] comes down to this one setting.",
    example: "The only difference between a 3% and a 28% email open rate comes down to these two words.",
    psychology: "Desire for high-leverage simplicity.",
  },
  {
    id: "yt_11",
    name: "The Open Loop Question",
    structure: "Why does everyone know about [A], but almost nobody understands [B]?",
    example: "Why does every developer talk about LLMs, but almost nobody builds with deterministic tools?",
    psychology: "Cognitive dissonance seeking resolution.",
  },
  {
    id: "yt_12",
    name: "The Blueprint Leak",
    structure: "Here is the exact [Template/Document] I use to [High Value Result].",
    example: "Here is the exact operational checklist we use before deploying to 100,000 users.",
    psychology: "High tactical utility and bookmark magnet.",
  },
  {
    id: "yt_13",
    name: "The Unfair Advantage",
    structure: "This [tool/habit] feels illegal because of how fast it [Solves Problem].",
    example: "This local memory architecture feels unfair because of how quickly agents retain context.",
    psychology: "Desire for competitive edge.",
  },
  {
    id: "yt_14",
    name: "The Urgent Deadline",
    structure: "In [Timeframe], [Major Change] happens. Are you prepared?",
    example: "In less than 6 months, traditional search traffic changes forever. Here is the survival playbook.",
    psychology: "Urgency and defensive preparation.",
  },
  {
    id: "yt_15",
    name: "The Zero to One Breakdown",
    structure: "How to go from 0 to [Milestone] with zero [Common Barrier].",
    example: "How to automate customer onboarding from scratch with zero third-party subscriptions.",
    psychology: "Overcoming friction and self-efficacy.",
  },
  {
    id: "yt_16",
    name: "The Trap Disclose",
    structure: "[Trend] is a trap. Do this instead.",
    example: "Chasing 100 different AI agent frameworks is a trap. Here is the architecture that actually scales.",
    psychology: "Validation of viewer fatigue + clear path forward.",
  },
  {
    id: "yt_17",
    name: "The Benchmark Teardown",
    structure: "We tested the top 5 [Competitors/Options]. The winner wasn't even close.",
    example: "We stress-tested the top 5 enterprise LLM providers. The winner wasn't who you think.",
    psychology: "Objectivity and decisive answers.",
  },
  {
    id: "yt_18",
    name: "The Confession",
    structure: "I was completely wrong about [Topic]. Here's the data that changed my mind.",
    example: "I was completely wrong about local-first databases. Here are the benchmarks that humbled me.",
    psychology: "Humility, honesty, and trustworthy authority.",
  },
  {
    id: "yt_19",
    name: "The Math Breakdown",
    structure: "The simple math behind how [Entity] generated [Result] with only [Small Input].",
    example: "The simple math behind how a 2-person team handles 5,000 support tickets a week.",
    psychology: "Clarity over hype.",
  },
  {
    id: "yt_20",
    name: "The Rule of 3",
    structure: "3 rules for [Goal] that save you [Resource].",
    example: "3 rules for system architecture that save you 20 hours of debugging every sprint.",
    psychology: "Digestible mental framework.",
  },
  {
    id: "yt_21",
    name: "The Final Warning",
    structure: "Do not touch [Topic] until you watch this.",
    example: "Do not set up an autonomous AI workflow until you hear these three security guardrails.",
    psychology: "Curiosity and risk prevention.",
  },
];
