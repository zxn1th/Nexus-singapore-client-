import type { CaseSummary } from "./types";

export const prompts = {
  missing: ["Outstanding files", "Which clients have outstanding documents?"],
  follow: ["Follow up today", "Who needs a follow-up today?"],
  ready: ["Ready for review", "Which applications are ready for submission?"],
  profile: ["Profile gaps", "What information is missing from this client's profile?"],
  progress: ["In progress", "How many applications are currently in progress?"],
  expired: ["Expired files", "Which documents have expired?"],
  review: ["Pending tasks", "Which cases need review?"],
} as const;
export type Intent = keyof typeof prompts | "unknown";

export function intentFor(question: string): Intent {
  const text = question.toLowerCase();
  if (/\b(eligible|eligibility|odds|predict|guarantee|chances)\b/.test(text)) return "unknown";
  if (/follow[ -]?up|remind|chase|nudge|contact today/.test(text)) return "follow";
  if (/expir|out of date/.test(text)) return "expired";
  if (/profile|questionnaire|onboarding|intake/.test(text)) return "profile";
  if (/missing|outstanding|\bowe(?:s|d)?\b|waiting for|still need|pending from (?:the )?(?:applicant|client)|(?:paperwork|documents?|files?) (?:is |are )?(?:still )?(?:pending|due)/.test(text)) return "missing";
  if (/not ready|in progress|ongoing|active|open cases|working on/.test(text)) return "progress";
  if (/ready|submission|complete applications/.test(text)) return "ready";
  if (/review|flag|discrepanc|attention|pending|check|tasks/.test(text)) return "review";
  return "unknown";
}

// All answers use current assigned rows, including after a refresh or permission change.
export function caseAnswer(intent: Intent, cases: CaseSummary[]) {
  const matches = cases.filter(c => {
    switch (intent) {
      case "missing": return c.confirmed && c.missing > 0;
      case "ready": return c.ready;
      case "follow": return !!c.followUp;
      case "review": return c.needsReview;
      case "progress": return !c.ready;
      case "expired": return !!c.expiredItems.length;
      case "profile": return !c.profileReceived || c.needsReview || c.missing > 0;
      default: return false;
    }
  });
  const title = {
    missing: "Waiting for required documents",
    ready: "Ready for consultant review · Submission needs your decision",
    follow: "Follow up today · Singapore time",
    progress: "In progress · Excludes cases ready for review",
    review: "Pending staff review",
    expired: "Expired documents requiring replacement",
    profile: "Profile and evidence gaps",
    unknown: "Choose a suggested question to check your assigned cases.",
  }[intent];
  return {title, rows: matches.map(c => {
    let reason = c.nextAction;
    if (intent === "missing") reason = c.missingItems.join(", ");
    if (intent === "expired") reason = c.expiredItems.join(", ");
    if (intent === "follow") reason = [c.followUp, c.missingItems.join(", ")].join(" · ");
    if (intent === "profile") reason = [
      !c.profileReceived && "Employer, job title and document history unconfirmed",
      c.confirmed && c.missingItems.join(", "), c.needsReview && c.nextAction,
    ].filter(Boolean).join(" · ");
    return { item: c, reason };
  })};
}
