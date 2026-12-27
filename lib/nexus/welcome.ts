/**
 * The first-open welcome: four plain questions, then a short plan of next steps built from the
 * answers. Pure functions, so the plan can be tested without a browser.
 */

export const WELCOME_EVENT = "nexus:open-welcome";

export type Need = "paid" | "shopping" | "emails" | "brief" | "files";
export type EmailKind = "gmail" | "outlook" | "none";

export interface WelcomeAnswers {
  name: string;
  needs: Need[];
  email: EmailKind;
  telegram: boolean;
}

export const NEED_OPTIONS: Array<{ id: Need; label: string; hint: string }> = [
  { id: "paid", label: "Getting paid", hint: "Make bills with a PayNow QR and see who hasn't paid" },
  { id: "shopping", label: "Shopping", hint: "Keep a shopping list you can add to by just asking" },
  { id: "emails", label: "Emails", hint: "Help reading and replying to emails" },
  { id: "brief", label: "A morning summary", hint: "Weather, what's due and reminders every morning" },
  { id: "files", label: "My files", hint: "Ask questions about your PDFs and documents" },
];

export interface PlanStep {
  id: string;
  title: string;
  detail: string;
  /** Page under /app/w/<workspace>/, or a full https link. */
  href: string;
  /** Done automatically when the welcome finishes. */
  automatic?: boolean;
}

/** What is already set up. A step that is already done is left out of the plan. */
export interface PlanOptions {
  aiConnected: boolean;
  supportUrl: string;
  /** The person's Telegram chat is linked ("Get NEXUS on your phone" is finished). */
  phoneLinked?: boolean;
  /** Gmail is connected on Connect apps. */
  gmailConnected?: boolean;
}

/** The next steps for these answers, most important first. Connecting the AI always comes first. */
export function planFor(a: WelcomeAnswers, opts: PlanOptions): PlanStep[] {
  const steps: PlanStep[] = [];
  if (!opts.aiConnected) {
    steps.push({ id: "ai", title: "Connect the free AI", detail: "About 2 minutes. NEXUS needs this to understand you.", href: "setup" });
  }
  if (a.needs.includes("brief")) {
    steps.push({ id: "brief", title: "Morning summary is on", detail: "NEXUS writes it every morning at 8am. Change the time on Today.", href: "today", automatic: true });
  }
  if (a.telegram && !opts.phoneLinked) {
    steps.push({ id: "telegram", title: "Get NEXUS on your phone", detail: "Scan a QR code and paste one code. About 3 minutes.", href: "today#phone" });
  }
  if (a.needs.includes("emails") || a.email !== "none") {
    if (a.email === "outlook") {
      steps.push({ id: "outlook", title: "Connect Outlook", detail: "Press Connect and sign in. That's it.", href: "connections" });
    } else if (a.email === "gmail" && !opts.gmailConnected) {
      steps.push({ id: "gmail", title: "Connect Gmail", detail: "Press Connect and sign in with Google. About 1 minute.", href: "connections" });
    }
  }
  if (a.needs.includes("paid")) {
    steps.push({ id: "paid", title: "Add your PayNow number", detail: "Once, on the Invoices page. Then make your first bill.", href: "invoices" });
  }
  if (a.needs.includes("shopping")) {
    steps.push({ id: "shopping", title: "Start your shopping list", detail: "Or just tell NEXUS: add milk and eggs to my shopping list.", href: "shopping" });
  }
  if (a.needs.includes("files")) {
    steps.push({ id: "files", title: "Add your files", detail: "Add a PDF or Word file, then ask NEXUS about it.", href: "second-brain" });
  }
  return steps;
}

/** The link for a plan step inside a workspace. */
export function stepHref(step: PlanStep, workspaceId: string): string {
  return /^https?:\/\//.test(step.href) ? step.href : `/app/w/${encodeURIComponent(workspaceId)}/${step.href}`;
}

/** Reads "is the phone linked" from the morning-summary settings answer (GET .../brief). Never throws. */
export function phoneLinkedFrom(data: unknown): boolean {
  const telegram = (data as { telegram?: { connected?: unknown; hasChat?: unknown } } | null)?.telegram;
  return telegram?.connected === true && telegram?.hasChat === true;
}

/** Reads "is Gmail connected" from the Connect apps list (GET .../connectors). Never throws. */
export function gmailConnectedFrom(data: unknown): boolean {
  const connections = (data as { connections?: unknown } | null)?.connections;
  if (!Array.isArray(connections)) return false;
  return connections.some((c) => {
    const item = c as { connectorKey?: unknown; status?: unknown } | null;
    return item?.connectorKey === "google_gmail" && item?.status === "CONNECTED";
  });
}

export function cleanName(raw: unknown): string {
  return String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
}

const STORE_PREFIX = "nexus.welcome.";

export function welcomeStorageKey(userId: string): string {
  return `${STORE_PREFIX}${userId}`;
}

/** Saved answers, or null when the welcome was never finished. Never throws. */
export function readSavedAnswers(raw: string | null): WelcomeAnswers | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<WelcomeAnswers>;
    const needs = Array.isArray(v.needs) ? v.needs.filter((n): n is Need => NEED_OPTIONS.some((o) => o.id === n)) : [];
    const email: EmailKind = v.email === "gmail" || v.email === "outlook" ? v.email : "none";
    return { name: cleanName(v.name), needs, email, telegram: v.telegram === true };
  } catch {
    return null;
  }
}
