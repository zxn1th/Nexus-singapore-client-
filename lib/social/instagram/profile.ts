import type { ProfileAuditItem, ProfileAuditResult } from "../types";

export interface ProfileInputData {
  handle: string;
  displayName: string;
  bio: string;
  hasCategoryLabel?: boolean;
  linkTextOrUrl?: string;
  highlightsCount?: number;
  pinnedPostsCount?: number;
}

export function auditInstagramProfile(profile: ProfileInputData): ProfileAuditResult {
  const items: ProfileAuditItem[] = [];

  // 1. Searchable Name & Handle
  const handleClean = profile.handle.replace(/^@/, "").toLowerCase();
  const nameClean = profile.displayName.toLowerCase();
  const repeatsHandle = nameClean === handleClean;
  const hasKeyword = /\b(ai|saas|founder|engineer|growth|coach|agency|fitness|design|marketing|b2b|creator)\b/i.test(profile.displayName);
  const namePoints = (!repeatsHandle && hasKeyword) ? 10 : (!repeatsHandle || hasKeyword) ? 6 : 2;
  items.push({
    id: "item_name",
    category: "SEARCH_SEO",
    label: "Display Name Searchability",
    maxPoints: 10,
    awardedPoints: namePoints,
    finding: repeatsHandle
      ? "Display name duplicates username exactly. Wastes primary search query indexation."
      : hasKeyword
      ? "Display name contains target domain keywords for Instagram search."
      : "Display name is distinct from handle, but lacks a search category keyword.",
    recommendation: `Set display name to "${profile.displayName} | Niche Keyword" (e.g. "${profile.displayName} | AI Systems").`,
    priority: "HIGH",
  });

  // 2. Line 1: Who you help + Outcome
  const bioLines = profile.bio.split("\n").map(l => l.trim()).filter(Boolean);
  const line1 = bioLines[0] || "";
  const hasTransformation = /\b(help|build|scale|turning|for|teach|design|automate|grow)\b/i.test(line1);
  const line1Points = hasTransformation ? 15 : line1.length > 5 ? 8 : 0;
  items.push({
    id: "item_line1",
    category: "VALUE_PROMISE",
    label: "Line 1: Transformational Value Statement",
    maxPoints: 15,
    awardedPoints: line1Points,
    finding: hasTransformation
      ? `Clear transformation hook in line 1: "${line1}".`
      : line1
      ? `Line 1 ("${line1}") describes you rather than what outcome you deliver for the follower.`
      : "Bio is missing an immediate value hook.",
    recommendation: "Open with who you help and the exact outcome: e.g. 'Helping B2B teams automate repetitive operations with AI'.",
    priority: "HIGH",
  });

  // 3. Line 2: Hard Credibility / Proof
  const line2 = bioLines[1] || "";
  const hasConcreteProof = /\b(\$\d|\d+k|\d+m|\d+%\b|\d+\+?\s?(founders|clients|students|companies)|ex-|author|featured in)\b/i.test(line2);
  const line2Points = hasConcreteProof ? 15 : line2.length > 5 ? 6 : 0;
  items.push({
    id: "item_line2",
    category: "CREDIBILITY",
    label: "Line 2: Hard Social Proof & Credentials",
    maxPoints: 15,
    awardedPoints: line2Points,
    finding: hasConcreteProof
      ? `Strong proof metric present: "${line2}".`
      : line2
      ? `Line 2 ("${line2}") contains abstract claims rather than verifiable proof.`
      : "Bio lacks verifiable social proof or credibility anchor.",
    recommendation: "Add one concrete metric: e.g. '$1.2M generated for clients', 'Ex-Stripe', or 'Trusted by 500+ operators'.",
    priority: "HIGH",
  });

  // 4. Line 3: Direct Call To Action
  const line3 = bioLines.slice(2).join(" ");
  const hasCta = /\b(👇|below|free|link|download|book|dm|start|get)\b/i.test(line3);
  const line3Points = hasCta ? 10 : line3.length > 3 ? 5 : 0;
  items.push({
    id: "item_line3",
    category: "CONVERSION",
    label: "Line 3: Clear Single CTA",
    maxPoints: 10,
    awardedPoints: line3Points,
    finding: hasCta
      ? `CTA clearly directs attention toward the link: "${line3}".`
      : "Bio lacks a direct call to action above the bio link.",
    recommendation: "Provide a singular invitation: e.g. 'Get the free 4-step automation blueprint 👇'.",
    priority: "MEDIUM",
  });

  // 5. Bio Link Asset Focus
  const link = profile.linkTextOrUrl || "";
  const hasLink = Boolean(link);
  const isLinkTree = /linktr\.ee|campsite|beacons/i.test(link);
  const linkPoints = hasLink ? (isLinkTree ? 7 : 10) : 0;
  items.push({
    id: "item_link",
    category: "CONVERSION",
    label: "Bio Link Destination",
    maxPoints: 10,
    awardedPoints: linkPoints,
    finding: !hasLink
      ? "No link in bio. Traffic cannot convert into leads."
      : isLinkTree
      ? "Link points to a multi-link aggregator. Overwhelming options lower conversion by 30-40%."
      : `Clean direct link destination: "${link}".`,
    recommendation: isLinkTree
      ? "Replace multi-button aggregator with a dedicated one-page lead asset or company landing page."
      : !hasLink
      ? "Add a direct link to your primary lead capture asset."
      : "Maintain single-destination conversion path.",
    priority: isLinkTree ? "MEDIUM" : hasLink ? "LOW" : "HIGH",
  });

  // 6. Category Tag
  const hasCat = Boolean(profile.hasCategoryLabel);
  items.push({
    id: "item_category",
    category: "PROFILE_SETUP",
    label: "Public Category Label",
    maxPoints: 10,
    awardedPoints: hasCat ? 10 : 3,
    finding: hasCat ? "Professional category label enabled." : "Category label disabled or hidden.",
    recommendation: "Enable category label in profile settings to clarify industry indexing.",
    priority: "LOW",
  });

  // 7. Story Highlights Architecture
  const hlCount = profile.highlightsCount ?? 0;
  const hlPoints = hlCount >= 4 ? 15 : hlCount >= 2 ? 10 : hlCount === 1 ? 5 : 0;
  items.push({
    id: "item_highlights",
    category: "PROFILE_SETUP",
    label: "Story Highlights Organization",
    maxPoints: 15,
    awardedPoints: hlPoints,
    finding: hlCount >= 4
      ? `Healthy highlight structure (${hlCount} highlights present).`
      : `Found ${hlCount} story highlights (ideal is 3-5 core pillars: About, Case Studies, Blueprint, FAQ).`,
    recommendation: "Build 4 essential highlights: [1] Start Here, [2] Client Results, [3] Free System, [4] FAQ.",
    priority: "MEDIUM",
  });

  // 8. Pinned Posts Strategy
  const pinned = profile.pinnedPostsCount ?? 0;
  const pinnedPoints = pinned === 3 ? 15 : pinned >= 1 ? 8 : 0;
  items.push({
    id: "item_pinned",
    category: "CONVERSION",
    label: "Pinned Posts Triad",
    maxPoints: 15,
    awardedPoints: pinnedPoints,
    finding: pinned === 3
      ? "All 3 pinned post slots utilized."
      : `${pinned} pinned post(s) found. Top of feed grid is your landing page.`,
    recommendation: "Pin exactly 3 posts: Post 1 (Origin story & who you are), Post 2 (Top viral educational breakdown), Post 3 (Flagship case study & CTA).",
    priority: pinned === 0 ? "HIGH" : "MEDIUM",
  });

  // Calculate total score
  const totalScore = items.reduce((acc, i) => acc + i.awardedPoints, 0);
  const passedChecks = items.filter(i => i.awardedPoints >= i.maxPoints * 0.75).length;
  const failedChecks = items.length - passedChecks;

  // Fix-first order (sorted by priority and potential point deficit)
  const fixFirstOrder = [...items]
    .filter(i => i.awardedPoints < i.maxPoints)
    .sort((a, b) => {
      const priorityOrder = { HIGH: 3, MEDIUM: 2, LOW: 1 };
      const pDiff = priorityOrder[b.priority] - priorityOrder[a.priority];
      if (pDiff !== 0) return pDiff;
      return (b.maxPoints - b.awardedPoints) - (a.maxPoints - a.awardedPoints);
    });

  const optimizedBioProposal = `${profile.displayName} | AI Systems Architect\n` +
    `⚡ Helping B2B teams automate 40% of repetitive workflows\n` +
    `📈 Scaled 50+ enterprise operations with autonomous AI agents\n` +
    `Steal the complete implementation blueprint 👇`;

  return {
    score: totalScore,
    passedChecks,
    failedChecks,
    items,
    fixFirstOrder,
    optimizedBioProposal,
  };
}
