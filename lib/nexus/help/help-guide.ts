import { CONNECTOR_DOCS } from "../connectors/docs/connector-docs";
import { APP_TOPICS } from "./how-to";
import { allPageHelp, SUPPORT_TELEGRAM_URL } from "./page-help";

/**
 * NEXUS's own help, as one short plain-text guide for the NEXUS Help agent. Built from the same
 * sources as the "?" Help button and the instant how-to answers, so the agent never describes a
 * feature the app does not have.
 */

function firstSentence(text: string): string {
  const m = /^(.+?[.!?])(\s|$)/.exec(String(text || "").trim());
  const sentence = m ? m[1] : String(text || "");
  return sentence.length <= 200 ? sentence : `${sentence.slice(0, 200).replace(/\s+\S*$/, "")}...`;
}

function connectNote(authType: string): string {
  if (authType === "NO_AUTH") return "works straight away, no login needed";
  if (authType === "OAUTH2") return "sign in once; press Guide on its card for the steps";
  return "paste a key from the service; press Guide on its card for the steps";
}

export function buildNexusHelpGuide(): string {
  const features = APP_TOPICS.map((t) => `- ${t.title}: ${t.steps.join(" ")}`).join("\n");
  const pages = allPageHelp()
    .map((p) => `- ${p.title}: ${p.lines.join(" ")}`)
    .join("\n");
  const apps = Object.values(CONNECTOR_DOCS)
    .map((d) => `- ${d.name}: ${firstSentence(d.overview)} (${connectNote(d.authType)})`)
    .join("\n");
  return `NEXUS FEATURES
${features}

NEXUS PAGES (open them from the menu)
${pages}

APPS NEXUS CAN CONNECT (open Connect apps, find the app, press Connect)
${apps}

MORE HELP
- Every page has a "?" Help button with two lines about that page.
- People can message Karthik, who makes NEXUS, on Telegram: ${SUPPORT_TELEGRAM_URL}`;
}

export const NEXUS_HELP_GUIDE = buildNexusHelpGuide();
