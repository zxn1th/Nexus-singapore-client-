/**
 * Plain-English content and pure helpers for the "Set up your AI" wizard
 * (app/app/w/[workspaceId]/setup). Written for small-business owners who have
 * never seen an API key. No React and no server imports, so it can be unit tested:
 *   npm run test:setup-guide
 */

export type SetupProviderType = "GEMINI" | "OPENROUTER" | "NVIDIA" | "ANTHROPIC";

export interface SetupProviderCard {
  type: SetupProviderType;
  /** Name shown on the card and used as the saved connection's name. */
  name: string;
  cost: string;
  goodFor: string;
  privacy: string;
  /** Extra plain-words caution shown under the card, if any. */
  note?: string;
  recommended?: boolean;
  /** Format hints only. The provider still verifies the supplied credentials. */
  keyPrefixes: string[];
  site: { label: string; url: string };
  /** Numbered steps on the "Get your key" screen. */
  steps: string[];
}

export const SETUP_PROVIDERS: SetupProviderCard[] = [
  {
    type: "GEMINI",
    name: "Google Gemini",
    cost: "Free with a Google account.",
    goodFor: "The best free start. Quick, capable everyday answers.",
    privacy:
      "On the free tier Google uses what you send to improve its products. Don't upload private business documents until you switch to a paid key.",
    recommended: true,
    keyPrefixes: ["AQ.", "AIza"],
    site: { label: "Google AI Studio", url: "https://aistudio.google.com/apikey" },
    steps: [
      "Press the green \"Open Google for me\" button above. It opens in your web browser.",
      "Sign in with your Google account (the one you use for Gmail is fine).",
      "If Google asks, accept its terms for AI Studio.",
      "Press \"Create API key\". If it asks for a project, pick the one it suggests.",
      "Press the copy button next to the new key. It starts with \"AQ.\" or \"AIza\".",
      "Come back to NEXUS and press \"I have my key\".",
    ],
  },
  {
    type: "OPENROUTER",
    name: "OpenRouter",
    cost:
      "Free models, about 50 requests a day (1,000 a day after you've ever bought US$10 of credits).",
    goodFor: "Trying many different AI models with one key.",
    privacy:
      "Depends on the model provider. Each model on OpenRouter has its own rules, so check the model's page before sending private documents.",
    keyPrefixes: ["sk-or-"],
    site: { label: "OpenRouter", url: "https://openrouter.ai/keys" },
    steps: [
      "Press the green \"Open OpenRouter for me\" button above. It opens in your web browser.",
      "Sign up or sign in (Google sign-in works).",
      "On the Keys page, press \"Create Key\". Give it any name, such as \"NEXUS\".",
      "Copy the key straight away. It starts with \"sk-or-\" and OpenRouter shows it only once.",
      "Come back to NEXUS and press \"I have my key\". NEXUS only picks free models for this key.",
    ],
  },
  {
    type: "NVIDIA",
    name: "NVIDIA",
    cost: "Free developer access.",
    goodFor: "Trying free open models.",
    privacy: "See NVIDIA's terms for its free developer service before sending private documents.",
    note: "NVIDIA's free tier is for trying things out, not for running a business on.",
    keyPrefixes: ["nvapi-"],
    site: { label: "NVIDIA Build", url: "https://build.nvidia.com" },
    steps: [
      "Press the green \"Open NVIDIA Build for me\" button above. It opens in your web browser.",
      "Sign in or create a free NVIDIA account.",
      "Open any model page, then press \"Get API Key\".",
      "Press \"Generate Key\" and copy it. It starts with \"nvapi-\".",
      "Come back to NEXUS and press \"I have my key\".",
    ],
  },
  {
    type: "ANTHROPIC",
    name: "Claude (Anthropic)",
    cost: "Paid. You buy prepaid credits by card.",
    goodFor: "The best results with agents and longer tasks.",
    privacy:
      "Covered by Anthropic's commercial terms; not used for training by default. See Anthropic's terms for the details.",
    keyPrefixes: ["sk-ant-"],
    site: { label: "Anthropic Console", url: "https://console.anthropic.com/settings/keys" },
    steps: [
      "Press the green \"Open Anthropic Console for me\" button above. It opens in your web browser.",
      "Sign up or sign in.",
      "Add credits first: open Billing, add a card and buy some credits. Without credits the key won't work.",
      "Go to API Keys and press \"Create Key\". Give it any name, such as \"NEXUS\".",
      "Copy the key straight away. It starts with \"sk-ant-\" and is shown only once.",
      "Come back to NEXUS and press \"I have my key\".",
    ],
  },
];

export function getSetupProvider(type: string | null | undefined): SetupProviderCard | undefined {
  if (!type) return undefined;
  const wanted = type.toUpperCase();
  return SETUP_PROVIDERS.find((p) => p.type === wanted);
}

export function isSetupProviderType(type: string | null | undefined): type is SetupProviderType {
  return Boolean(getSetupProvider(type));
}

// Quote marks people pick up when copying a key out of a document or chat message.
const WRAPPING_QUOTES = /^["'`‘’“”]+|["'`‘’“”]+$/g;
// Zero-width spaces and byte-order marks that sneak in with copy and paste.
const INVISIBLE_CHARS = /[​-‍⁠﻿]/g;

/**
 * Cleans a pasted key: drops surrounding spaces, line breaks, quote marks and
 * invisible characters. Keys never contain spaces, so any whitespace is removed.
 */
export function normaliseKey(raw: string | null | undefined): string {
  if (!raw) return "";
  let key = raw.replace(INVISIBLE_CHARS, "").trim();
  let previous = "";
  while (key !== previous) {
    previous = key;
    key = key.replace(WRAPPING_QUOTES, "").trim();
  }
  return key.replace(/\s+/g, "");
}

/** True when the key has the shape this provider's keys have (after cleaning). */
export function keyLooksLike(providerType: string, key: string | null | undefined): boolean {
  const cleaned = normaliseKey(key);
  if (!cleaned) return false;
  const card = getSetupProvider(providerType);
  if (!card) return true; // No known shape for this provider, so nothing to warn about.
  return card.keyPrefixes.some((prefix) => cleaned.startsWith(prefix));
}

/** Never auto-fill unrelated clipboard text or a key for a different provider. */
export function keyFromClipboard(type: SetupProviderType, raw: string): string | null {
  const text = raw.trim();
  return text.length < 300 && !/\s/.test(text) && keyLooksLike(type, text) ? normaliseKey(text) : null;
}

/** Which wizard card a key appears to belong to, or null if it matches none. */
export function detectProviderFromKey(key: string | null | undefined): SetupProviderType | null {
  const cleaned = normaliseKey(key);
  if (!cleaned) return null;
  return SETUP_PROVIDERS.find((p) => keyLooksLike(p.type, cleaned))?.type ?? null;
}

/** The friendly model name for the success screen, without notes like "(free)". */
export function modelLabel(
  modelId: string,
  models: Array<{ id: string; displayName?: string }> = []
): string {
  const name = models.find((m) => m.id === modelId)?.displayName?.trim() || modelId;
  const withoutNote = name.replace(/\s*\([^)]*\)\s*$/, "").trim();
  return withoutNote || modelId;
}

/** Used by the wizard when a key works but no suitable model came back with it. */
export const NO_STARTER_MODEL_ERROR = "No usable model is available on this key.";

export type FriendlyErrorKind =
  | "invalid_key"
  | "no_credits"
  | "rate_limit"
  | "network"
  | "model_unavailable"
  | "no_permission"
  | "unknown";

export interface FriendlyError {
  kind: FriendlyErrorKind;
  title: string;
  nextStep: string;
}

const PATTERNS: Array<{ kind: FriendlyErrorKind; test: RegExp }> = [
  { kind: "no_permission", test: /do not have permission to perform|insufficient_permissions/i },
  {
    kind: "no_credits",
    test: /credit balance|insufficient.{0,20}(credit|fund|balance)|billing|payment required|\b402\b|out of credits|no credits|add credits|purchase credits/i,
  },
  {
    kind: "model_unavailable",
    test: /model.{0,40}(not found|not available|unavailable|does not exist|not supported|deprecated|retired)|no endpoints found|unknown model|invalid model|no usable model|\b404\b/i,
  },
  {
    kind: "rate_limit",
    test: /\b429\b|rate.?limit|quota|too many requests|daily limit|resource.?exhausted|limit (has been )?reached/i,
  },
  {
    kind: "invalid_key",
    test: /invalid.{0,20}key|api key not valid|key.{0,20}(invalid|not valid|revoked|expired|missing)|unauthori[sz]ed|authentication|incorrect api key|\b40[13]\b|permission denied|forbidden/i,
  },
  {
    kind: "network",
    test: /timed out|timeout|failed to fetch|fetch failed|network|enotfound|econnrefused|econnreset|eai_again|getaddrinfo|offline|unreachable|failed to reach|socket/i,
  },
];

const STATUS_KINDS: Record<string, FriendlyErrorKind> = {
  INVALID_KEY: "invalid_key",
  RATE_LIMITED: "rate_limit",
  UNREACHABLE: "network",
};

function rawText(rawError: unknown): { text: string; status?: string; code?: string } {
  if (!rawError) return { text: "" };
  if (typeof rawError === "string") return { text: rawError };
  if (typeof rawError === "object") {
    const r = rawError as Record<string, unknown>;
    const parts = [r.error, r.message].filter((v): v is string => typeof v === "string");
    return {
      text: parts.join(" "),
      status: typeof r.status === "string" ? r.status : undefined,
      code: typeof r.code === "string" ? r.code : undefined,
    };
  }
  return { text: String(rawError) };
}

function classify(rawError: unknown): FriendlyErrorKind {
  const { text, status, code } = rawText(rawError);
  const haystack = [text, code].filter(Boolean).join(" ");
  if (PATTERNS[0].test.test(haystack)) return "no_permission";
  if (status && STATUS_KINDS[status]) return STATUS_KINDS[status];
  return PATTERNS.find((p) => p.test.test(haystack))?.kind ?? "unknown";
}

/**
 * Turns whatever a provider or the NEXUS API said into a plain title and one next
 * step. Accepts a string, an Error, an API body ({ error }) or a test result
 * ({ status, error, message }). Never repeats the raw text, which can contain a key.
 */
export function friendlyError(rawError: unknown, providerType?: string): FriendlyError {
  const card = getSetupProvider(providerType);
  const site = card ? card.site.label : "the provider's website";
  const kind = classify(rawError);

  switch (kind) {
    case "invalid_key":
      return {
        kind,
        title: "That key didn't work",
        nextStep: `Go back to ${site}, copy the whole key again with its copy button, and paste it here. Check it's from the same service as the card you picked.`,
      };
    case "no_credits":
      return {
        kind,
        title: "Your account has no credit yet",
        nextStep:
          card?.type === "ANTHROPIC"
            ? "Open the Anthropic Console, go to Billing and add credits by card, wait a minute, then press Test again."
            : `Add credit under Billing on ${site}, or pick a free option such as Google Gemini, then press Test again.`,
      };
    case "rate_limit":
      return {
        kind,
        title: "The limit for now has been reached",
        nextStep:
          "Free plans allow only so many requests a day. Wait a few minutes and press Test again, or try it tomorrow when the daily limit resets.",
      };
    case "network":
      return {
        kind,
        title: "NEXUS couldn't reach the AI service",
        nextStep: "Check this computer is online (try opening any website), then press Test again.",
      };
    case "model_unavailable":
      return {
        kind,
        title: "That AI model isn't available on your key",
        nextStep:
          "The service may have changed its models. Try again in a few minutes, or go back and pick a different AI.",
      };
    case "no_permission":
      return {
        kind,
        title: "Only the workspace owner or an admin can connect an AI",
        nextStep: "Ask the owner of this workspace to sign in on this computer and run this guide.",
      };
    default:
      return {
        kind: "unknown",
        title: "Something went wrong while testing your key",
        nextStep: "Press Test again. If it keeps failing, go back and try a different AI.",
      };
  }
}

/** Only these workspace roles may save an AI key (the providers API enforces the same). */
export function canConnectAi(role: string | null | undefined): boolean {
  return role === "OWNER" || role === "ADMIN";
}

export const NO_PERMISSION_MESSAGE =
  "Only the workspace owner or an admin can connect an AI. Ask them to open Getting started.";

/**
 * The connection the wizard should update instead of adding another of the same
 * kind: the workspace default of that type if there is one, else the first of it.
 */
export function pickExistingConnection<T extends { id: string; providerType: string; isDefault?: boolean }>(
  connections: T[] | null | undefined,
  providerType: string
): T | null {
  const sameType = (connections || []).filter((c) => c.providerType === providerType.toUpperCase());
  return sameType.find((c) => c.isDefault) || sameType[0] || null;
}

/** The wizard's address for a workspace. */
export function setupGuideHref(workspaceId: string, step?: string): string {
  const base = `/app/w/${encodeURIComponent(workspaceId)}/setup`;
  return step ? `${base}?step=${encodeURIComponent(step)}` : base;
}

/**
 * The wizard's address for a command that came back AI_NOT_CONFIGURED. The command
 * points at AI Setup (/app/w/<id>/ai); the wizard lives next to it. Falls back to
 * the given workspace id, and to null when neither names a workspace.
 */
export function setupHrefFromAiRoute(
  navigationRoute: string | null | undefined,
  fallbackWorkspaceId?: string | null
): string | null {
  const match = navigationRoute?.match(/^\/app\/w\/([^/?#]+)\/ai\/?$/);
  if (match) return `/app/w/${match[1]}/setup`;
  return fallbackWorkspaceId ? setupGuideHref(fallbackWorkspaceId) : null;
}

interface CommandStreamEvent {
  type?: string;
  /** command.failed carries the status in payload and the AI Setup route in actionRoute. */
  payload?: { status?: unknown } | null;
  actionRoute?: string | null;
  /** command.result carries the orchestration result: result.result.{status, navigationRoute}. */
  result?: { result?: { status?: unknown; navigationRoute?: string | null } | null } | null;
}

/**
 * The guide link for a command-stream event that says no AI is connected, else null.
 * The stream sends command.failed and then command.result for this case; reading it
 * from either event means the "Set up AI" button survives whichever arrives last.
 */
export function aiSetupHrefFromEvent(
  event: CommandStreamEvent | null | undefined,
  fallbackWorkspaceId?: string | null
): string | null {
  if (!event) return null;
  const outcome = event.result?.result;
  if (outcome?.status === "AI_NOT_CONFIGURED") {
    return setupHrefFromAiRoute(outcome.navigationRoute, fallbackWorkspaceId);
  }
  if (event.payload?.status === "AI_NOT_CONFIGURED") {
    return setupHrefFromAiRoute(event.actionRoute, fallbackWorkspaceId);
  }
  return null;
}
