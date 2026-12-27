import { CONNECTOR_DOCS } from "../connectors/docs/connector-docs";

/**
 * Quick answers to "how do I ..." questions about NEXUS itself ("how do I connect Gmail?",
 * "how do I turn on the morning brief?"), straight from NEXUS's own guides, with a link to the
 * right page. No AI call: instant and free. Questions about the outside world ("how do I get to
 * Tampines?") are not matched and go to the assistants as usual.
 */

export interface HowToAnswer {
  topic: string;
  /** Markdown, shown in the result window (and shortened on Telegram). */
  text: string;
}

/** The question has to be phrased as asking how to use something. */
const HOW_TO = /^\s*(how\s+much\b|how\s+(do|can|should|would)\s+(i|we|you)\b|how\s+to\b|how\s+does\b|where\s+(do|can|is|are)\b|what\s+(is|are)\s+(the\s+)?(nexus|my)\b|help\s+me\s+(set\s*up|connect|turn|use|link|find)\b|can\s+(i|you)\s+(connect|link|set\s*up|turn\s+on|use)\b)/i;

/** Words that show the question is about using NEXUS, not about the world. */
const NEXUS_VERBS = /\b(connect|link|set\s*up|setup|sign\s*in|log\s*in|turn\s+(on|off)|switch\s+(on|off)|enable|disable|add|remove|disconnect|reconnect|use|find|change|buy|pay\s+for|subscribe|cancel|renew|install|update|approve|reject|upload|download|make|create|get|start|stop|see|open|reply|chat|talk|message|cost|costs)\b/i;

/** For integrations: words about setting something up or using a NEXUS feature. */
const SETUP_VERBS = /\b(connect|link|set\s*up|setup|sign\s*in|log\s*in|turn\s+(on|off)|switch\s+(on|off)|enable|disable|add\s+(my|a|an)\b|remove|disconnect|reconnect|use|install|make|create|open)\b/i;

export interface Topic {
  key: string;
  /** Words that point at this topic. */
  match: RegExp;
  title: string;
  steps: string[];
  /** Page under /app/w/<workspace>/, or a full https link. */
  page?: string;
  pageLabel?: string;
}

/** App features (not integrations). Checked before the integration guides. */
export const APP_TOPICS: Topic[] = [
  {
    key: "trial",
    match: /\b(trial|buy|pay\s+for\s+nexus|subscri\w*|licen[cs]e|price|pricing|cost|upgrade|plan)\b/i,
    title: "Buying NEXUS",
    steps: [
      "Every computer gets a 7-day free trial.",
      "After that NEXUS is S$29 a month (GST included) for 2 computers.",
      "Buy at nexusaios.space. You get a license key by email: paste it into NEXUS when it asks.",
      "To cancel, use Manage subscription in the license window. Your data stays on your computer.",
    ],
    page: "https://nexusaios.space/download",
    pageLabel: "Open nexusaios.space",
  },
  {
    key: "ai",
    match: /\b(ai\s*(key|setup|provider|model)?|api\s*key|gemini|openrouter|claude|chatgpt|openai|nvidia)\b/i,
    title: "Connecting an AI",
    steps: ["Open AI Setup from the menu.", "Pick a provider (Google Gemini has a free key) and paste your key.", "Press Test. When it says connected, NEXUS uses it for everything."],
    page: "ai",
    pageLabel: "Open AI Setup",
  },
  {
    key: "brief",
    match: /\b(morning\s+)?brief\b|\bdaily\s+(brief|summary)\b/i,
    title: "The morning brief",
    steps: [
      "Open Today from the menu.",
      "Tick Write my brief every morning and pick a time.",
      "To get it on your phone, connect your Telegram bot and tick Also send it to my Telegram.",
    ],
    page: "today",
    pageLabel: "Open Today",
  },
  {
    key: "telegram_chat",
    match: /\b(chat|talk|message)\b.*\btelegram\b|\btelegram\b.*\b(chat|talk|phone)\b/i,
    title: "Chatting with NEXUS on Telegram",
    steps: [
      "Connect your Telegram bot in Integrations (Telegram, Guide shows how to make one with @BotFather).",
      "Open Today and switch on Chat with NEXUS on Telegram.",
      "Message your bot from your phone. NEXUS on your PC answers in a few short lines.",
    ],
    page: "today",
    pageLabel: "Open Today",
  },
  {
    key: "approvals",
    match: /\bapprov\w*|\breject\w*/i,
    title: "Approvals",
    steps: [
      "NEXUS never sends, posts, deletes or pays without your OK.",
      "Anything waiting shows under Approvals, Waiting for you. Press Approve & run or Reject.",
      "If you chat on Telegram, the same Approve and Reject buttons come to your phone.",
    ],
    page: "approvals",
    pageLabel: "Open Approvals",
  },
  {
    key: "second_brain",
    match: /\bsecond\s+brain\b|\b(upload|add)\b.*\b(file|document|pdf|notes?)\b/i,
    title: "Second Brain",
    steps: ["Open Second Brain from the menu.", "Add files (PDF, Word, Excel, text) or a web page.", "Ask NEXUS questions about them in plain words."],
    page: "second-brain",
    pageLabel: "Open Second Brain",
  },
  {
    key: "reply",
    match: /\breply\b|\banswer\s+(nexus|back)\b|\bfollow[\s-]?up\b/i,
    title: "Replying to NEXUS",
    steps: ["Under every answer there is a Reply box.", "Type your answer or a follow-up and press Reply. NEXUS remembers the conversation."],
  },
];

/** Extra words people use for an integration, beyond its name. */
const ALIASES: Record<string, RegExp> = {
  google_gmail: /\b(gmail|google\s+mail|email|inbox)\b/i,
  google_calendar: /\b(google\s+calendar|calendar)\b/i,
  google_drive: /\b(google\s+drive|drive)\b/i,
  microsoft_365: /\b(microsoft|outlook|onedrive|office\s*365|m365|hotmail)\b/i,
  telegram: /\btelegram\b/i,
  whatsapp_business: /\bwhats\s*app\b/i,
  instagram: /\b(instagram|insta|ig)\b/i,
  paynow_invoices: /\b(invoices?|paynow|pay\s*now|qr)\b/i,
  site_safety: /\b(site\s+safety|risk\s+assessment|toolbox|permit|incident)\b/i,
  lifestyle_shopping: /\b(shopping\s+list|fairprice|groceries|grocery)\b/i,
  hdb_flat: /\b(hdb|flat)\b/i,
  transit_rail_maps: /\b(mrt|bus|transit|train)\b/i,
  grab_ride: /\b(grab|taxi|ride|gojek)\b/i,
  grab_food: /\b(food\s+delivery|foodpanda|grabfood|deliveroo)\b/i,
  public_weather: /\bweather\b/i,
  stripe: /\bstripe\b/i,
  xero: /\bxero\b/i,
  notion: /\bnotion\b/i,
  slack: /\bslack\b/i,
  github: /\bgithub\b/i,
  shopify: /\bshopify\b/i,
  hubspot: /\bhubspot\b/i,
  twilio: /\b(twilio|sms)\b/i,
};

/** Integrations that connect with one tap (NEXUS ships the sign-in app). */
const ONE_TAP = new Set(["microsoft_365"]);

/** Pages for no-login integrations that have their own page. */
const OPEN_PAGES: Record<string, string> = { site_safety: "safety", paynow_invoices: "invoices", lifestyle_shopping: "shopping" };

function link(workspaceId: string, page: string | undefined, label: string): string {
  if (!page) return "";
  const href = page.startsWith("https://") ? page : `/app/w/${workspaceId}/${page}`;
  return `\n\n[${label}](${href})`;
}

function steps(lines: string[]): string {
  return lines.map((l, i) => `${i + 1}. ${l}`).join("\n");
}

function firstSentence(text: string): string {
  const m = /^(.+?[.!?])(\s|$)/.exec(text.trim());
  return (m ? m[1] : text).slice(0, 300);
}

/** True when the message reads like a question about using NEXUS. */
export function isHowToQuestion(text: string): boolean {
  const t = String(text || "").trim();
  if (t.length < 6 || t.length > 300) return false;
  return HOW_TO.test(t) && NEXUS_VERBS.test(t);
}

/** An answer from NEXUS's own guides, or null when the question is not about using NEXUS. */
export function answerHowTo(text: string, workspaceId: string): HowToAnswer | null {
  if (!isHowToQuestion(text)) return null;
  const t = String(text);

  const app = APP_TOPICS.find((topic) => topic.match.test(t));
  if (app) {
    return { topic: app.key, text: `**${app.title}**\n\n${steps(app.steps)}${link(workspaceId, app.page, app.pageLabel || "Open")}` };
  }

  // Integrations need set-up wording, so "how do I get from Jurong East to Raffles Place" stays with the assistants.
  if (!SETUP_VERBS.test(t)) return null;
  const key = Object.keys(ALIASES).find((k) => ALIASES[k].test(t)) ?? Object.keys(CONNECTOR_DOCS).find((k) => new RegExp(`\\b${CONNECTOR_DOCS[k].name.split(/[ (]/)[0]}\\b`, "i").test(t));
  const doc = key ? CONNECTOR_DOCS[key] : undefined;
  if (!doc) return null;

  const ownPage = OPEN_PAGES[doc.key];
  const pageLink = ownPage ? link(workspaceId, ownPage, `Open ${doc.name}`) : link(workspaceId, "connections", "Open Integrations");
  const intro = firstSentence(doc.overview);

  // One-tap sign-in: the user only presses Connect and signs in.
  if (ONE_TAP.has(doc.key)) {
    return {
      topic: doc.key,
      text: `**${doc.name}**\n\n${intro}\n\n${steps([`Open Integrations and find ${doc.name}.`, "Press Connect and sign in with your account.", "Allow access. That's it."])}${pageLink}`,
    };
  }

  // Short step titles only; the full detail is behind the Guide button on the card.
  const titles = doc.quickSteps.map((s) => s.title.replace(/^\s*\d+[.)]\s*/, "").trim()).filter(Boolean).slice(0, 5);
  const note =
    doc.authType === "NO_AUTH"
      ? "Works straight away, no login needed."
      : doc.authType === "OAUTH2"
        ? "This one needs a one-time developer setup (about 15 minutes). In short:"
        : "Copy a key from the service and paste it into NEXUS:";
  const guide = doc.authType === "NO_AUTH" ? "" : `\n\nFor the full steps, press **Guide** on its card in Integrations.`;
  return {
    topic: doc.key,
    text: `**${doc.name}**\n\n${intro}\n\n${note}\n${steps(titles)}${guide}${pageLink}`,
  };
}
