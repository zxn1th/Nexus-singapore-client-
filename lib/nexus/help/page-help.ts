/**
 * Two-line plain-English help for each NEXUS page, shown by the "?" Help button, plus where
 * people can message the NEXUS team.
 */

export const SUPPORT_TELEGRAM_URL = "https://t.me/Nexusaios";
export const SUPPORT_TELEGRAM_LABEL = "Message Karthik on Telegram";

export interface PageHelp {
  title: string;
  lines: [string, string];
}

const HOME: PageHelp = {
  title: "Your home screen",
  lines: [
    "Click a circle to open it: Today, Invoices, Shopping list, My files, Connect apps or Approvals.",
    "Click the big NEXUS circle, the green Chat button, or press Ctrl + Shift + Space to ask NEXUS anything.",
  ],
};

/** Keyed by the page's folder under /app/w/<workspace>/ ("" is the home screen). */
const PAGES: Record<string, PageHelp> = {
  "": HOME,
  setup: {
    title: "Getting started",
    lines: [
      "This page connects a free AI so NEXUS can think. Follow the steps one at a time.",
      "It takes about 2 minutes. If you get stuck, message Karthik with a screenshot.",
    ],
  },
  today: {
    title: "Today",
    lines: [
      "Your morning summary: weather, what's due, unpaid invoices and your shopping list.",
      "Tick 'Write my brief every morning' and pick a time. You can also get it on your phone through Telegram.",
    ],
  },
  ai: {
    title: "AI Setup",
    lines: [
      "This is the 'brain' NEXUS uses to understand you. Google Gemini is free and works well.",
      "Once it says Connected, you don't need to come back here.",
    ],
  },
  invoices: {
    title: "Invoices",
    lines: [
      "Make a bill for a customer. NEXUS adds a PayNow QR code so they can pay you straight away.",
      "Enter your PayNow number once at the top. NEXUS reminds you who hasn't paid.",
    ],
  },
  shopping: {
    title: "Shopping list",
    lines: [
      "Type what you need to buy, or just tell NEXUS 'add milk and eggs to my shopping list'.",
      "Tick things off as you buy them. The list also shows in your morning summary.",
    ],
  },
  "second-brain": {
    title: "My files",
    lines: [
      "Add your PDFs, Word files, notes or web pages here.",
      "Then ask NEXUS questions about them in plain words, like 'when does my insurance end?'.",
    ],
  },
  connections: {
    title: "Connect apps",
    lines: [
      "Link your email, calendar, Telegram and other apps so NEXUS can help with them.",
      "Press Connect on an app. Press Guide if you want step-by-step help.",
    ],
  },
  integrations: {
    title: "Connect apps",
    lines: [
      "Link your email, calendar, Telegram and other apps so NEXUS can help with them.",
      "Press Connect on an app. Press Guide if you want step-by-step help.",
    ],
  },
  approvals: {
    title: "Approvals",
    lines: [
      "NEXUS never sends, posts, deletes or pays without your OK. Anything waiting shows here.",
      "Press Approve to let it go ahead, or Reject to stop it.",
    ],
  },
  chat: {
    title: "Chat",
    lines: [
      "Ask NEXUS anything, the way you'd message a friend. Press Enter to send.",
      "NEXUS only sees what you type or paste here.",
    ],
  },
  safety: {
    title: "Site Safety",
    lines: [
      "Risk assessments, toolbox talks, permits, incidents and certificates for your site.",
      "Incident reports wait for your Approve before they are saved.",
    ],
  },
  workforce: {
    title: "AI Workforce",
    lines: [
      "The helpers NEXUS uses behind the scenes. You don't need to change anything here.",
      "Just ask NEXUS what you need and it picks the right helper.",
    ],
  },
  members: {
    title: "Members",
    lines: ["People who share this workspace with you.", "Most people using NEXUS alone can skip this page."],
  },
  settings: {
    title: "Settings",
    lines: ["Your workspace name, region and other details.", "Most people never need to change anything here."],
  },
};

/** The help for a path like /app, /app/w/<id> or /app/w/<id>/invoices/... */
export function helpForPath(pathname: string): PageHelp {
  const p = String(pathname || "");
  if (/^\/app\/?$/.test(p)) return HOME;
  const m = /^\/app\/w\/[^/]+\/?([^/?#]*)/.exec(p);
  if (!m) return HOME;
  return PAGES[m[1]] ?? HOME;
}

/** Every page's help, for the NEXUS Help agent's guide. The home screen comes first. */
export function allPageHelp(): PageHelp[] {
  const seen = new Set<string>();
  return [HOME, ...Object.values(PAGES)].filter((p) => (seen.has(p.title) ? false : (seen.add(p.title), true)));
}
