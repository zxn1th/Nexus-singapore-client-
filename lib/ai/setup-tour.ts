/**
 * Pure logic for the Getting started tour (app/app/w/[workspaceId]/setup?step=tour):
 * the 4-step checklist and its saved progress, the three starter agents, and turning an
 * agent run into plain words. No React and no server imports, so it can be unit tested:
 *   npm run test:setup-guide
 */
import { friendlyError, type FriendlyErrorKind } from "./setup-guide";
import { DATA_BLOCK_RULE, wrapExtract } from "./prompt-safety";

export const TOUR_STEP_IDS = ["secondBrain", "agent", "approvals", "automation"] as const;
export type TourStepId = (typeof TOUR_STEP_IDS)[number];

export interface TourStepInfo {
  id: TourStepId;
  title: string;
  summary: string;
}

export const TOUR_STEPS: TourStepInfo[] = [
  { id: "secondBrain", title: "Build your Second Brain", summary: "Tell NEXUS about your business and ask it a question." },
  { id: "agent", title: "Run one agent for real", summary: "Give an AI helper a real job and see what it makes." },
  { id: "approvals", title: "See approvals", summary: "Learn how NEXUS asks before it acts." },
  { id: "automation", title: "Set one automation", summary: "Turn on your daily brief, or post reels on a schedule." },
];

export const MAX_BUSINESS_LINE = 200;

/** Window event the tour fires after saving progress, so the menu's "2/4" updates at once. */
export const SETUP_PROGRESS_EVENT = "nexus:setup-progress";

export interface SetupProgress {
  /** Step id -> when it was first finished (ISO time). */
  steps: Partial<Record<TourStepId, string>>;
  /** The one-line answer to "What does your business do?". */
  businessLine?: string;
  updatedAt?: string;
}

export interface ProgressPatch {
  complete?: string[];
  businessLine?: string;
}

export function emptyProgress(): SetupProgress {
  return { steps: {} };
}

export function isTourStepId(value: unknown): value is TourStepId {
  return typeof value === "string" && (TOUR_STEP_IDS as readonly string[]).includes(value);
}

/** One line, no line breaks, at most MAX_BUSINESS_LINE characters. */
export function cleanBusinessLine(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/\s+/g, " ").trim().slice(0, MAX_BUSINESS_LINE);
}

function isValidTime(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

/** Reads saved progress defensively: unknown steps, bad dates and odd types are dropped. */
export function normaliseProgress(raw: unknown): SetupProgress {
  if (!raw || typeof raw !== "object") return emptyProgress();
  const r = raw as Record<string, unknown>;
  const steps: SetupProgress["steps"] = {};
  if (r.steps && typeof r.steps === "object") {
    for (const [id, at] of Object.entries(r.steps as Record<string, unknown>)) {
      if (isTourStepId(id) && isValidTime(at)) steps[id] = at;
    }
  }
  const progress: SetupProgress = { steps };
  const line = cleanBusinessLine(r.businessLine);
  if (line) progress.businessLine = line;
  if (isValidTime(r.updatedAt)) progress.updatedAt = r.updatedAt;
  return progress;
}

/** Returns new progress with the patch applied; a step keeps the time it was first finished. */
export function mergeProgress(current: SetupProgress, patch: ProgressPatch, now: Date = new Date()): SetupProgress {
  const base = normaliseProgress(current);
  const at = now.toISOString();
  const steps = { ...base.steps };
  for (const id of patch.complete || []) {
    if (isTourStepId(id) && !steps[id]) steps[id] = at;
  }
  const line = patch.businessLine === undefined ? base.businessLine : cleanBusinessLine(patch.businessLine);
  return { steps, ...(line ? { businessLine: line } : {}), updatedAt: at };
}

export function countDone(progress: SetupProgress | null | undefined): number {
  const steps = progress?.steps || {};
  return TOUR_STEP_IDS.filter((id) => Boolean(steps[id])).length;
}

/** "2/4" for the menu indicator. */
export function progressLabel(progress: SetupProgress | null | undefined): string {
  return `${countDone(progress)}/${TOUR_STEP_IDS.length}`;
}

/** The first step not finished yet, or null when all are done. */
export function nextTourStep(progress: SetupProgress | null | undefined): TourStepId | null {
  const steps = progress?.steps || {};
  return TOUR_STEP_IDS.find((id) => !steps[id]) ?? null;
}

// ---------------------------------------------------------------- uploads

export const TOUR_UPLOAD = {
  maxFiles: 3,
  maxBytes: 25 * 1024 * 1024,
  extensions: ["pdf", "docx", "xlsx", "csv", "pptx", "txt", "md", "html", "htm"],
};

/** A plain reason the file can't be added, or null if it's fine (mirrors the upload API's rules). */
export function checkTourUpload(file: { name: string; size: number }): string | null {
  const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "";
  if (!TOUR_UPLOAD.extensions.includes(ext)) {
    return `"${file.name}" can't be read. Use a PDF, Word, Excel, CSV, PowerPoint, text, Markdown or web page file.`;
  }
  if (file.size > TOUR_UPLOAD.maxBytes) {
    return `"${file.name}" is bigger than 25 MB. Pick a smaller file.`;
  }
  if (file.size === 0) return `"${file.name}" is empty.`;
  return null;
}

// ---------------------------------------------------------------- starter agents

export type StarterId = "business-qa" | "week-of-posts" | "business-writer";

export interface AgentStarter {
  id: StarterId;
  label: string;
  description: string;
  /** Catalogue agent keys that fit, best first (lib/workspaces/agent-catalog.data.ts). */
  agentKeys: string[];
  inputLabel: string;
  placeholder: string;
  /** Adds matching Second Brain snippets to the prompt. */
  usesSecondBrain: boolean;
}

export const AGENT_STARTERS: AgentStarter[] = [
  {
    id: "business-qa",
    label: "Ask questions about my business",
    description: "Answers from what you've put in your Second Brain.",
    agentKeys: ["files", "research", "general"],
    inputLabel: "Your question",
    placeholder: "e.g. What are our opening hours and delivery areas?",
    usesSecondBrain: true,
  },
  {
    id: "week-of-posts",
    label: "Turn one idea into a week of posts",
    description: "A 7-day plan of social posts from one idea.",
    agentKeys: ["social_media", "nexus-social-media", "marketing", "creative"],
    inputLabel: "Your idea",
    placeholder: "e.g. Our new kaya toast set for the school holidays",
    usesSecondBrain: false,
  },
  {
    id: "business-writer",
    label: "Quotes, proposals and replies in my voice",
    description: "A ready-to-edit draft of a quote, proposal or customer reply.",
    agentKeys: ["communication", "creative", "general"],
    inputLabel: "What do you need written?",
    placeholder: "e.g. A polite reply to a customer asking for a discount on 50 cupcakes",
    usesSecondBrain: false,
  },
];

export function getStarter(id: string | null | undefined): AgentStarter | undefined {
  return AGENT_STARTERS.find((s) => s.id === id);
}

/** The running deployment to use for a starter: the best-fitting agent key that is deployed. */
export function pickStarterDeployment<T extends { id: string; agentKey: string; status: string }>(
  deployments: T[] | null | undefined,
  starter: AgentStarter
): T | null {
  const running = (deployments || []).filter((d) => d.status === "DEPLOYED");
  for (const key of starter.agentKeys) {
    const match = running.find((d) => d.agentKey === key);
    if (match) return match;
  }
  return null;
}

export const MAX_STARTER_REQUEST = 1000;

export interface StarterPromptInput {
  businessLine?: string;
  request: string;
  /** Second Brain excerpts, for the business-qa starter. */
  snippets?: Array<{ documentTitle: string; excerpt: string }>;
}

/** The prompt sent to the agent: the user's words plus the business line, written plainly. */
export function buildStarterPrompt(starter: AgentStarter, input: StarterPromptInput): string {
  const request = input.request.replace(/\s+$/g, "").trim().slice(0, MAX_STARTER_REQUEST);
  const business = cleanBusinessLine(input.businessLine);
  const about = business ? `About my business: ${business}\n\n` : "";
  const plain = "Write in plain, friendly English for a small business in Singapore. Don't invent facts, prices or promises I haven't given you; leave a clear [blank] where I need to fill something in.";

  switch (starter.id) {
    case "week-of-posts":
      return `${about}Turn this one idea into a week of social media posts (7 posts, one per day, Monday to Sunday). For each day give the post text, a short image idea and 3 to 5 hashtags.\n\nMy idea: ${request}\n\n${plain}`;
    case "business-writer":
      return `${about}Write this for me in my business's voice, ready for me to check and send myself. Don't send anything.\n\nWhat I need: ${request}\n\n${plain}`;
    case "business-qa":
    default: {
      const snippets = (input.snippets || []).slice(0, 5);
      const notes = snippets.length
        ? `Notes from my Second Brain (use only these; name the note you used). ${DATA_BLOCK_RULE}\n${snippets
            .map((s, i) => `[${i + 1}] ${wrapExtract(s.documentTitle, s.excerpt.replace(/\s+/g, " ").trim().slice(0, 600))}`)
            .join("\n")}\n\n`
        : "My Second Brain has no notes that match this question.\n\n";
      return `${about}${notes}Answer my question using only the notes above. If they don't contain the answer, say so plainly and suggest what document I could add.\n\nMy question: ${request}\n\n${plain}`;
    }
  }
}

export interface AgentRunResponse {
  success?: boolean;
  status?: string;
  summary?: string;
  content?: string;
  error?: string;
  needsMoreInformation?: boolean;
  questions?: string[];
}

export type AgentOutcome =
  | { kind: "ok"; title: string; content: string }
  | { kind: "needs_info"; title: string; content: string; questions: string[] }
  | { kind: "no_ai"; title: string; nextStep: string }
  | { kind: "failed"; title: string; nextStep: string; reason: FriendlyErrorKind };

const NO_AI_PATTERN = /connect an ai first|has no ai connected|AI_NOT_CONFIGURED/i;

/** Turns the deployment test API's answer into what the tour shows. Raw errors are never shown. */
export function describeAgentOutcome(res: AgentRunResponse | null | undefined): AgentOutcome {
  const r = res || {};
  const text = [r.summary, r.content, r.error].filter(Boolean).join(" ");
  if (NO_AI_PATTERN.test(text)) {
    return { kind: "no_ai", title: "Connect an AI first", nextStep: "Go back to the setup guide and connect an AI, then try again." };
  }
  if (r.status === "FAILED" || r.success === false || !r.content) {
    const friendly = friendlyError(r.content || r.error || r.summary || "");
    const nextStep =
      friendly.kind === "rate_limit"
        ? `${friendly.nextStep} A paid key (for example Claude) gives you much higher limits.`
        : friendly.nextStep;
    return { kind: "failed", title: friendly.title, nextStep, reason: friendly.kind };
  }
  const questions = Array.isArray(r.questions) ? r.questions.filter((q) => typeof q === "string" && q.trim()) : [];
  if (r.needsMoreInformation && questions.length > 0) {
    return { kind: "needs_info", title: "The agent needs a little more detail", content: r.content, questions };
  }
  return { kind: "ok", title: r.summary?.trim() || "Here's what the agent made", content: r.content };
}

// ---------------------------------------------------------------- approvals and automation

/** Shown only when the workspace has nothing waiting. Never stored: it is an illustration. */
export const APPROVAL_EXAMPLE = {
  label: "Example — nothing will be sent",
  agent: "NEXUS Social Media",
  action: "Post to Instagram",
  summary: "Post the reel \"Kaya toast set, back for the school holidays\" to @yourbakery at 7:30 pm.",
};

export const APPROVALS_EXPLAINER =
  "NEXUS never sends, posts, deletes or pays without your tap. When an agent wants to act for you, the action waits in Approvals until you press Approve or Reject.";

/** Step 4 offers the daily brief first: it works with nothing connected. Reels stay as the Instagram option. */
export const AUTOMATION_INTRO =
  "An automation is a job NEXUS does for you on a schedule, without you asking each time. Start with your daily brief: it works even with nothing connected.";

export const BRIEF_TOUR_OPTION = {
  title: "Turn on your daily brief",
  summary:
    "Each morning NEXUS writes a short \"Today\" brief: what's waiting for your approval, what posts today and what's new in your Second Brain. Connect a calendar, Stripe or Instagram later and those show up too.",
  defaultTime: "08:00",
};

export type AutomationMode = "has-slots" | "can-add" | "no-instagram";

/** What step 4 shows: the reels posting schedule is the one real automation today. */
export function automationMode(input: { accounts?: string[] | null; slots?: unknown[] | null }): AutomationMode {
  if ((input.slots || []).length > 0) return "has-slots";
  return (input.accounts || []).length > 0 ? "can-add" : "no-instagram";
}

/** Same rule as the reels API: 24-hour HH:mm. */
export function isValidSlotTime(time: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
}
