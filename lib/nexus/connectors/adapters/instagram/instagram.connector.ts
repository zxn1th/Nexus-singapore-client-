import { z } from "zod";
import {
  NexusConnector,
  ConnectorToolDefinition,
  ConnectorExecutionContext,
  ConnectorToolResult,
  ConnectorConnectionTestResult,
  OAuthTokenResult,
} from "../../core/types";
import { connectorFetch, ConnectorHttpError } from "../../core/http-client";
import fs from "node:fs/promises";
import { uploadLocalMedia, deleteTempUploads, inspectLocalMedia, INSTAGRAM_REEL_MAX_BYTES } from "../../../media/temp-upload";
import { errorMessage } from "@/lib/error-message";
import { errorNumber, errorString } from "@/lib/error-details";

/**
 * Instagram professional (Business or Creator) accounts: profile, posts,
 * publishing, comments and DMs. Supports both token kinds Meta issues:
 * - Unified login (new apps): Business Integration System User token ("EAA..."),
 *   graph.facebook.com, accounts from /me/assigned_instagram_accounts; never expires.
 * - Instagram login (older apps): Instagram User token, graph.instagram.com, /me.
 * Publishing, replies and DMs are SEND_EXTERNAL, so they always wait for the
 * user's approval in NEXUS before they run.
 */

const GRAPH = "https://graph.instagram.com";
const UNIFIED_GRAPH = "https://graph.facebook.com/v26.0";
/** "Connect Instagram" goes through nexusaios.space, which holds the Meta app secret and the https redirect Instagram requires. */
const NEXUS_SERVER = (process.env.NEXUS_LICENSE_SERVER || "https://nexusaios.space").replace(/\/+$/, "");
const UNIFIED_RECHECK_SECONDS = 30 * 24 * 60 * 60;
const REFRESH_EVERY_SECONDS = 7 * 24 * 60 * 60;
const RETRY_REFRESH_SECONDS = 24 * 60 * 60;
const VIDEO_POLL_MS = 5000;
const VIDEO_POLL_LIMIT_MS = 180000;
const MAX_CAROUSEL_ITEMS = 10;
const MAX_CAPTION_LENGTH = 2200;
const MAX_TEXT_LENGTH = 1000;

const accountField = z
  .string()
  .optional()
  .describe("Instagram username to use (e.g. 'nexus.ai.os'). Required when more than one Instagram account is connected.");
const httpsUrl = z.string().url().refine((u) => u.startsWith("https://"), "Media must be a public https:// link");

const profileInput = z.object({ account: accountField });

const postsInput = z.object({ account: accountField, limit: z.number().int().min(1).max(25).default(10) });

const commentsInput = z.object({
  account: accountField,
  postId: z.string().optional().describe("Instagram media id; omit for the latest posts"),
  recentPosts: z.number().int().min(1).max(10).default(3),
});

const replyInput = z.object({
  account: accountField,
  commentId: z.string().describe("Comment id from instagram.list_comments"),
  commentText: z.string().optional().describe("The comment being answered, shown to the user when approving"),
  message: z.string().min(1).max(MAX_TEXT_LENGTH).describe("Reply text"),
});

const hideInput = z.object({
  account: accountField,
  commentId: z.string(),
  commentText: z.string().optional().describe("The comment, shown to the user when approving"),
  hide: z.boolean().default(true),
});

const conversationsInput = z.object({
  account: accountField,
  conversations: z.number().int().min(1).max(10).default(5),
  messagesPerConversation: z.number().int().min(1).max(10).default(3),
});

const messageInput = z.object({
  account: accountField,
  recipientId: z.string().describe("The person's Instagram-scoped id (the 'from.id' of their message)"),
  recipientUsername: z.string().optional().describe("Their username, shown to the user when approving"),
  message: z.string().min(1).max(MAX_TEXT_LENGTH),
});

const uploadInput = z.object({
  account: accountField,
  filePath: z.string().describe("Full path of the file on this computer, e.g. C:\\Users\\me\\Pictures\\launch.jpg"),
});

const publishInput = z.object({
  account: accountField,
  type: z.enum(["IMAGE", "CAROUSEL", "REEL", "STORY"]).describe("What to publish"),
  caption: z.string().max(MAX_CAPTION_LENGTH).optional().describe("Caption with hashtags (not used for stories)"),
  imageUrl: httpsUrl.optional().describe("Public JPEG link for IMAGE, or an image STORY"),
  videoUrl: httpsUrl.optional().describe("Public MP4 link for REEL, or a video STORY"),
  carouselItems: z
    .array(z.object({ imageUrl: httpsUrl.optional(), videoUrl: httpsUrl.optional() }))
    .max(MAX_CAROUSEL_ITEMS)
    .optional()
    .describe("2-10 items for CAROUSEL"),
  shareReelToFeed: z.boolean().default(true),
  imageFilePath: z.string().optional().describe("Local JPEG on this computer, uploaded when the post is published"),
  videoFilePath: z.string().optional().describe("Local MP4/MOV on this computer, uploaded when the post is published"),
  trial: z.boolean().optional().describe("REEL only: publish as a trial reel, shown to non-followers first"),
  trialGraduation: z
    .enum(["SS_PERFORMANCE", "MANUAL"])
    .optional()
    .describe("Trial reels: SS_PERFORMANCE shares to followers automatically if it performs well; MANUAL waits for you in the Instagram app"),
});

type PublishInput = z.infer<typeof publishInput>;

const socialId = z.union([z.string(), z.number()]).transform(String);
const graphEntry = z.looseObject({ id: socialId, username: z.string().optional(), updated_time: z.string().optional() });
const graphMessage = z.looseObject({ message: z.string().optional() });
const graphError = graphMessage.extend({ code: z.union([z.string(), z.number()]).optional() });
const graphResponse = z.looseObject({
  id: socialId.optional(),
  user_id: socialId.optional(),
  username: z.string().optional(),
  account_type: z.string().optional(),
  error: graphError.optional(),
  data: z.array(graphEntry).optional(),
  messages: z.looseObject({ data: z.array(graphEntry).optional() }).optional(),
  message_id: socialId.optional(),
  status_code: z.string().optional(),
  status: z.string().optional(),
  uri: z.string().optional(),
  permalink: z.string().optional(),
  timestamp: z.string().optional(),
});
const oauthExchange = z.object({
  ok: z.boolean().optional(),
  accessToken: z.string().optional(),
  accounts: z.array(z.unknown()).optional(),
  username: z.string().optional(),
  userId: socialId.optional(),
  permissions: z.array(z.unknown()).optional(),
  expiresIn: z.union([z.string(), z.number()]).nullish(),
  message: z.string().optional(),
});
const refreshToken = z.object({
  access_token: z.string().optional(),
  expires_in: z.union([z.string(), z.number()]).optional(),
});
const uploadReceipt = z.object({ success: z.boolean().optional(), debug_info: graphMessage.optional(), error: graphMessage.optional() });

function requiredId(id: string | undefined, object: string): string {
  if (!id) throw new Error(`Instagram did not return the ID for ${object}.`);
  return id;
}


/**
 * The pasted credential is the token, optionally followed by Instagram account
 * ids ("EAA...|17841480241549850"). System-user tokens from Business Settings
 * cannot list their own Instagram accounts, so the ids travel with the token.
 * A unified token may also be followed by Instagram-login tokens ("IGAA..."),
 * one per account, used only for DMs: Meta serves Instagram DMs to those tokens
 * (or to a linked Facebook Page), not to a system user.
 */
function parseCredential(credentials: Record<string, unknown>): { token: string; accountIds: string[]; messagingTokens: string[] } {
  const raw = String(credentials.apiKey || credentials.token || "").trim();
  const [pasted, ...rest] = raw.split(/[|\s,]+/).filter(Boolean);
  // "Connect Instagram" stores the accounts Meta shared next to the token; a pasted token carries them inline.
  const connected = Array.isArray(credentials.accountIds) ? credentials.accountIds.map(String) : [];
  const accountIds = (connected.length > 0 ? connected : rest).filter((id) => /^\d{6,25}$/.test(id));
  const pastedMessaging = rest.filter((part) => /^IG\w{8,}$/.test(part));
  // Refreshed Instagram-login tokens are stored separately and replace the pasted ones.
  const messagingTokens =
    Array.isArray(credentials.messagingTokens) && credentials.messagingTokens.length > 0
      ? credentials.messagingTokens.map(String)
      : pastedMessaging;
  const value = credentials.accessToken || pasted;
  if (!value) throw new Error("Instagram access token is required.");
  return { token: String(value), accountIds, messagingTokens };
}

function token(credentials: Record<string, unknown>): string {
  return parseCredential(credentials).token;
}

function isUnifiedToken(credentials: Record<string, unknown>): boolean {
  return token(credentials).startsWith("EAA");
}

async function igRequest(
  credentials: Record<string, unknown>,
  path: string,
  options: { method?: "GET" | "POST" | "DELETE"; params?: Record<string, string | number | boolean | undefined>; body?: unknown } = {}
): Promise<z.infer<typeof graphResponse>> {
  const url = new URL(`${isUnifiedToken(credentials) ? UNIFIED_GRAPH : GRAPH}/${path.replace(/^\//, "")}`);
  for (const [k, v] of Object.entries(options.params || {})) {
    if (v !== undefined) url.searchParams.set(k, String(v));
  }
  const res = await connectorFetch(url.toString(), {
    method: options.method || "GET",
    headers: {
      Authorization: `Bearer ${token(credentials)}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    timeoutMs: 30000,
  });
  const data = graphResponse.safeParse(await res.json().catch(() => null)).data;
  if (!res.ok || data?.error) {
    const message = data?.error?.message || `Instagram returned HTTP ${res.status}`;
    throw new ConnectorHttpError(res.status, data?.error?.code ? `INSTAGRAM_${data.error.code}` : "INSTAGRAM_ERROR", message);
  }
  if (!data && options.method === "POST") {
    throw new ConnectorHttpError(502, "OUTCOME_UNKNOWN", "Instagram did not confirm the request. Check the account before retrying.");
  }
  if (!data) throw new Error("Instagram returned an invalid response.");
  return data;
}

interface IgAccount {
  id: string;
  username: string;
  /** Path segment for "my" edges: the account id (unified login) or "me" (Instagram login). */
  base: string;
}

const normaliseUsername = (value: string) => value.trim().replace(/^@/, "").toLowerCase();

async function listAccounts(credentials: Record<string, unknown>): Promise<Array<{ id: string; username: string }>> {
  if (isUnifiedToken(credentials)) {
    const { accountIds } = parseCredential(credentials);
    if (accountIds.length > 0) {
      const accounts = [];
      const failures: string[] = [];
      for (const id of accountIds) {
        try {
          const account = await igRequest(credentials, id, { params: { fields: "id,username" } });
          const accountId = requiredId(account.id, "the connected account");
          accounts.push({ id: accountId, username: account.username || accountId });
        } catch (err) {
          // One account the token can no longer read (access removed in Business Settings) must not block the others.
          failures.push(`${id}: ${errorMessage(err, "could not be loaded")}`);
        }
      }
      if (accounts.length > 0) return accounts;
      throw new Error(`Instagram could not load the connected account(s). ${failures.join("; ")}`);
    }
    const res = await igRequest(credentials, "me/assigned_instagram_accounts", { params: { fields: "id,username" } });
    return (res.data || []).map((a) => ({ id: a.id, username: a.username || a.id }));
  }
  const me = await igRequest(credentials, "me", { params: { fields: "user_id,username" } });
  if (!me?.user_id) throw new Error("Instagram did not return the account id.");
  return [{ id: String(me.user_id), username: String(me.username) }];
}

/** The Instagram account a call acts on; a unified token can cover several accounts. */
async function resolveAccount(credentials: Record<string, unknown>, requested?: unknown): Promise<IgAccount> {
  const accounts = await listAccounts(credentials);
  if (accounts.length === 0) {
    throw new Error("No Instagram account is assigned to this token. Add the account in the Meta app and generate the token again.");
  }
  const wanted = typeof requested === "string" && requested.trim() ? normaliseUsername(requested) : "";
  let account = accounts[0];
  if (wanted) {
    const matches = accounts.filter((a) => normaliseUsername(a.username) === wanted);
    const partial = matches.length ? matches : accounts.filter((a) => normaliseUsername(a.username).includes(wanted));
    if (partial.length !== 1) {
      throw new Error(`No single Instagram account matches "${requested}". This connection has: ${accounts.map((a) => "@" + a.username).join(", ")}.`);
    }
    account = partial[0];
  } else if (accounts.length > 1) {
    throw new Error(`This connection covers several Instagram accounts (${accounts.map((a) => "@" + a.username).join(", ")}). Ask the user which one and pass it as "account".`);
  }
  return { ...account, base: isUnifiedToken(credentials) ? account.id : "me" };
}

/** The Instagram-login token (and its account) behind each DM token of a unified credential. */
async function messagingAccounts(credentials: Record<string, unknown>): Promise<Array<{ token: string; id: string; username: string } | { token: string; error: string }>> {
  const result = [];
  for (const igToken of parseCredential(credentials).messagingTokens) {
    try {
      const me = await igRequest({ apiKey: igToken }, "me", { params: { fields: "user_id,username" } });
      const id = requiredId(me.user_id, "the messaging account");
      result.push({ token: igToken, id, username: me.username || id });
    } catch (err) {
      result.push({ token: igToken, error: errorMessage(err, "Instagram did not accept the token.") });
    }
  }
  return result;
}

/**
 * Credentials and account for DM tools. Instagram-login connections use their own
 * token; unified ones need the matching Instagram-login token for that account.
 */
async function messagingCredentials(credentials: Record<string, unknown>, account: IgAccount): Promise<{ creds: Record<string, unknown>; account: IgAccount }> {
  if (!isUnifiedToken(credentials)) return { creds: credentials, account };
  const tokens = await messagingAccounts(credentials);
  for (const t of tokens) {
    if ("id" in t && (t.id === account.id || normaliseUsername(t.username) === normaliseUsername(account.username))) {
      return { creds: { apiKey: t.token }, account: { id: t.id, username: t.username, base: "me" } };
    }
  }
  const broken = tokens.some((t) => "error" in t) ? " One saved Instagram-login token no longer works, so generate a new one." : "";
  throw Object.assign(
    new Error(
      `DMs for @${account.username} need that account's Instagram-login token (it starts with IG).${broken} In NEXUS → Integrations → Instagram, reconnect with the current token followed by | and the Instagram-login token for each account.`
    ),
    { code: "INSTAGRAM_DM_TOKEN_MISSING" }
  );
}

async function waitUntilReady(credentials: Record<string, unknown>, containerId: string): Promise<void> {
  const deadline = Date.now() + VIDEO_POLL_LIMIT_MS;
  while (Date.now() < deadline) {
    const status = await igRequest(credentials, containerId, { params: { fields: "status_code,status" } });
    if (status.status_code === "FINISHED") return;
    if (status.status_code === "ERROR" || status.status_code === "EXPIRED") {
      throw new Error(`Instagram could not process the media: ${status.status || status.status_code}`);
    }
    await new Promise((r) => setTimeout(r, VIDEO_POLL_MS));
  }
  throw new Error("Instagram is still processing the video after 3 minutes. Nothing was published; try approving again later.");
}

function ok(data: unknown): ConnectorToolResult {
  return { success: true, status: "SUCCESS", data, fetchedAt: new Date().toISOString(), isLive: true };
}

export class InstagramConnector implements NexusConnector {
  readonly key = "instagram";
  readonly name = "Instagram";
  readonly category = "MARKETING" as const;
  readonly authType = "OAUTH2" as const;
  readonly status = "ACTIVE" as const;
  readonly description =
    "Your Instagram Business or Creator account: see posts, publish photos, carousels and reels, read and reply to comments, and read and answer DMs. Posting and replies always wait for your approval.";
  readonly docsUrl = "https://nexusaios.space/docs.html#connect-instagram";
  readonly iconKey = "instagram";
  readonly supportsWebhooks = false;

  /**
   * "Connect Instagram": the browser goes to nexusaios.space, which sends it on to Instagram's
   * login and, after "Allow", back to this PC (redirectUri) with a one-time code. The state is
   * this app's own encrypted state, checked when the browser returns.
   */
  async getAuthorizationUrl(params: { state: string; redirectUri: string }): Promise<string> {
    const url = new URL(`${NEXUS_SERVER}/api/oauth/start`);
    url.searchParams.set("provider", "instagram");
    url.searchParams.set("state", params.state);
    url.searchParams.set("return", params.redirectUri);
    return url.toString();
  }

  /**
   * Trades the one-time code for the token. With Unified login that is a Business Integration
   * System User token (EAA..., does not expire) plus the Instagram accounts Meta shared; NEXUS
   * re-checks it monthly. An older app's Instagram-login token (IGAA..., 60 days) is refreshed weekly.
   */
  async handleOAuthCallback(params: { code: string; redirectUri: string; state?: string }): Promise<OAuthTokenResult> {
    const res = await connectorFetch(`${NEXUS_SERVER}/api/oauth/exchange`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: params.code }),
      timeoutMs: 20000,
      maxRetries: 0,
    });
    const data = oauthExchange.safeParse(await res.json().catch(() => null)).data;
    if (!res.ok || !data?.ok || typeof data.accessToken !== "string" || !data.accessToken) {
      throw new Error(data?.message || "Instagram sign-in could not be completed. Try Connect again.");
    }
    const accounts = (data.accounts ?? []).flatMap((entry) => {
      const account = graphEntry.safeParse(entry).data;
      return account && /^\d{6,25}$/.test(account.id)
        ? [{ id: account.id, username: account.username || account.id }]
        : [];
    });
    const unified = String(data.accessToken).startsWith("EAA");
    const names = accounts.length > 0 ? accounts.map((a) => `@${a.username}`) : [`@${String(data.username || data.userId || "")}`];
    return {
      accessToken: data.accessToken,
      expiresIn: unified ? UNIFIED_RECHECK_SECONDS : Math.min(Number(data.expiresIn) || REFRESH_EVERY_SECONDS, REFRESH_EVERY_SECONDS),
      scopes: Array.isArray(data.permissions) && data.permissions.length > 0 ? data.permissions.map(String) : undefined,
      accountIdentifier: names.join(", "),
      metadata: { igUserId: String(data.userId || accounts[0]?.id || ""), accounts, login: unified ? "unified" : "instagram" },
      extraCredentials: accounts.length > 0 ? { accountIds: accounts.map((a) => a.id) } : undefined,
    };
  }

  async testConnection(credentials: Record<string, unknown>): Promise<ConnectorConnectionTestResult> {
    const start = Date.now();
    try {
      if (isUnifiedToken(credentials)) {
        const accounts = await listAccounts(credentials);
        if (accounts.length === 0) {
          return {
            success: false,
            status: "ERROR",
            latencyMs: Date.now() - start,
            error: "This token does not list any Instagram account. Paste the token followed by | and the Instagram account ID (e.g. EAA...|17841400000000000), or generate it from the Meta app (Instagram API > Generate access tokens).",
          };
        }
        const names = accounts.map((a) => `@${a.username}`).join(", ");
        const dm = await messagingAccounts(credentials);
        const dmReady = dm.filter((t): t is { token: string; id: string; username: string } => "id" in t).map((t) => `@${t.username}`);
        const dmNote = dm.length === 0 ? "" : ` DMs ready for ${dmReady.join(", ") || "no account"}${dm.length > dmReady.length ? `; ${dm.length - dmReady.length} Instagram-login token(s) did not work` : ""}.`;
        return { success: true, status: "CONNECTED", accountIdentifier: names, latencyMs: Date.now() - start, message: `Connected to Instagram ${names}.${dmNote}` };
      }
      const me = await igRequest(credentials, "me", { params: { fields: "user_id,username,account_type" } });
      if (me.account_type && !["BUSINESS", "MEDIA_CREATOR", "CREATOR"].includes(String(me.account_type).toUpperCase())) {
        return {
          success: false,
          status: "ERROR",
          latencyMs: Date.now() - start,
          error: "This Instagram account is not a Business or Creator account. Switch it in Instagram settings, then reconnect.",
        };
      }
      return {
        success: true,
        status: "CONNECTED",
        accountIdentifier: `@${me.username}`,
        latencyMs: Date.now() - start,
        message: `Connected to Instagram @${me.username}.`,
      };
    } catch (err) {
      return {
        success: false,
        status: errorNumber(err, "status") === 401 || errorNumber(err, "status") === 400 ? "EXPIRED" : "ERROR",
        latencyMs: Date.now() - start,
        error: errorMessage(err, ""),
      };
    }
  }

  /**
   * Long-lived Instagram tokens last 60 days and can be refreshed once they are
   * 24 hours old. NEXUS refreshes about weekly; if Instagram declines because the
   * token is too new, the current token is kept while it still works.
   */
  async refreshCredentials(credentials: Record<string, unknown>): Promise<OAuthTokenResult> {
    if (isUnifiedToken(credentials)) {
      // System-user tokens from unified login do not expire; just confirm it still works.
      await listAccounts(credentials);
      const { messagingTokens } = parseCredential(credentials);
      if (messagingTokens.length === 0) return { accessToken: token(credentials), expiresIn: UNIFIED_RECHECK_SECONDS };
      // DM tokens are Instagram-login tokens (60 days). A dead one must not take posting down
      // with it; the DM tools report it instead.
      const refreshed: string[] = [];
      let expiresIn = REFRESH_EVERY_SECONDS;
      for (const igToken of messagingTokens) {
        const next = await this.refreshInstagramLoginToken({ apiKey: igToken }).catch(() => ({ accessToken: igToken, expiresIn: RETRY_REFRESH_SECONDS }));
        refreshed.push(next.accessToken);
        expiresIn = Math.min(expiresIn, next.expiresIn ?? RETRY_REFRESH_SECONDS);
      }
      return { accessToken: token(credentials), expiresIn, extraCredentials: { messagingTokens: refreshed } };
    }
    return this.refreshInstagramLoginToken(credentials);
  }

  private async refreshInstagramLoginToken(credentials: Record<string, unknown>): Promise<OAuthTokenResult> {
    try {
      const url = `${GRAPH}/refresh_access_token?grant_type=ig_refresh_token`;
      const res = await connectorFetch(url, { headers: { Authorization: `Bearer ${token(credentials)}` }, timeoutMs: 20000 });
      const data = refreshToken.safeParse(await res.json().catch(() => null)).data;
      if (res.ok && data?.access_token) {
        return { accessToken: data.access_token, expiresIn: Math.min(Number(data.expires_in) || REFRESH_EVERY_SECONDS, REFRESH_EVERY_SECONDS) };
      }
    } catch {
      // fall through to checking the current token
    }
    await igRequest(credentials, "me", { params: { fields: "user_id" } }); // throws if the token no longer works
    return { accessToken: token(credentials), expiresIn: RETRY_REFRESH_SECONDS };
  }

  listTools(): ConnectorToolDefinition[] {
    return [
      {
        key: "instagram.get_profile",
        name: "Get Instagram Profile",
        description: "Username, name, bio, follower and post counts of a connected Instagram account.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["instagram_business_basic"],
        inputSchema: profileInput,
      },
      {
        key: "instagram.list_posts",
        name: "List Instagram Posts",
        description: "Recent posts with caption, type, link, time, likes and comment counts.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["instagram_business_basic"],
        inputSchema: postsInput,
      },
      {
        key: "instagram.list_comments",
        name: "List Instagram Comments",
        description:
          "Comments (with replies) on one post, or on the most recent posts when no postId is given. Use to find comments that need a reply.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["instagram_business_manage_comments"],
        inputSchema: commentsInput,
      },
      {
        key: "instagram.reply_comment",
        name: "Reply to Instagram Comment",
        description: "Reply publicly to a comment. Waits for the user's approval before it is posted.",
        actionClass: "SEND_EXTERNAL",
        riskLevel: "HIGH",
        requiredScopes: ["instagram_business_manage_comments"],
        inputSchema: replyInput,
      },
      {
        key: "instagram.hide_comment",
        name: "Hide or Unhide Instagram Comment",
        description: "Hide (or unhide) a comment on your post, e.g. spam. Waits for the user's approval.",
        actionClass: "WRITE_EXTERNAL",
        riskLevel: "HIGH",
        requiredScopes: ["instagram_business_manage_comments"],
        inputSchema: hideInput,
      },
      {
        key: "instagram.list_conversations",
        name: "List Instagram DMs",
        description:
          "Recent direct-message conversations with their latest messages (Instagram only returns details of the 20 newest messages per chat). Use to find DMs that need an answer.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["instagram_business_manage_messages"],
        inputSchema: conversationsInput,
      },
      {
        key: "instagram.send_message",
        name: "Send Instagram DM",
        description:
          "Answer a DM. Instagram only allows replies within 24 hours of the person's last message to you. Waits for the user's approval before it is sent.",
        actionClass: "SEND_EXTERNAL",
        riskLevel: "HIGH",
        requiredScopes: ["instagram_business_manage_messages"],
        inputSchema: messageInput,
      },
      {
        key: "instagram.upload_media",
        name: "Upload Photo or Video for Instagram",
        description:
          "Upload a JPEG photo or MP4/MOV video from the user's computer (Pictures, Videos, Desktop, Downloads or Documents) and get the public https link that instagram.publish_post needs. The file is deleted after the post is published (or within a day).",
        actionClass: "WRITE_EXTERNAL",
        riskLevel: "MEDIUM",
        requiredScopes: [],
        inputSchema: uploadInput,
      },
      {
        key: "instagram.publish_post",
        name: "Publish Instagram Post",
        description:
          "Publish a photo (JPEG), carousel (2-10 photos/videos), reel or story with a caption. Give public https links, or a local file (imageFilePath / videoFilePath) that NEXUS uploads when it posts. A REEL can be a trial reel (shown to non-followers first). Waits for the user's approval before it is posted.",
        actionClass: "SEND_EXTERNAL",
        riskLevel: "HIGH",
        requiredScopes: ["instagram_business_content_publish"],
        inputSchema: publishInput,
      },
    ];
  }

  async executeTool(toolKey: string, context: ConnectorExecutionContext, input: Record<string, unknown>): Promise<ConnectorToolResult> {
    const credentials = context.credentials;
    try {
      // Brand rule (Owner, 1 Dec 2026): Shiok Gadgets SG videos post to TikTok only, never Instagram.
      // Checked first, before any call to Instagram, on the step every Instagram post passes.
      // upload_media is checked too: its public link would otherwise hide the file's Shiok path.
      if (toolKey === "instagram.publish_post" || toolKey === "instagram.upload_media") {
        const { channelBlockReason } = await import("../../../reels/brand-guard");
        const checkedPaths = [
          input.filePath,
          input.videoFilePath,
          input.imageFilePath,
          input.videoUrl,
          input.imageUrl,
          ...(Array.isArray(input.carouselItems)
            ? (input.carouselItems as Array<Record<string, string | undefined> | null>).flatMap((i) => [i?.imageUrl, i?.videoUrl, i?.imageFilePath, i?.videoFilePath])
            : []),
        ].filter((value): value is string => typeof value === "string");
        const blocked = await channelBlockReason("instagram", checkedPaths);
        if (blocked) {
          return { success: false, status: "FAILED", error: { code: "BRAND_NOT_ALLOWED", message: blocked }, fetchedAt: new Date().toISOString(), isLive: true };
        }
      }
      // Every tool except the local upload acts on one Instagram account.
      const accountInput = profileInput.parse(input);
      const account = toolKey === "instagram.upload_media" ? null : await resolveAccount(credentials, accountInput.account);
      switch (toolKey) {
        case "instagram.get_profile": {
          const fields = isUnifiedToken(credentials)
            ? "id,username,name,biography,followers_count,follows_count,media_count"
            : "user_id,username,name,account_type,biography,followers_count,follows_count,media_count";
          const profile = await igRequest(credentials, account!.base, { params: { fields } });
          return ok({ ...profile, isUntrustedExternalData: true });
        }

        case "instagram.list_posts": {
          const args = postsInput.parse(input);
          const media = await igRequest(credentials, `${account!.base}/media`, {
            params: {
              fields: "id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count",
              limit: args.limit || 10,
            },
          });
          return ok({ posts: media.data || [], isUntrustedExternalData: true });
        }

        case "instagram.list_comments": {
          const args = commentsInput.parse(input);
          const postIds: string[] = args.postId
            ? [String(args.postId)]
            : ((await igRequest(credentials, `${account!.base}/media`, { params: { fields: "id", limit: args.recentPosts || 3 } })).data || []).map((m) => m.id);
          const posts = [];
          for (const postId of postIds) {
            const comments = await igRequest(credentials, `${postId}/comments`, {
              params: { fields: "id,text,username,timestamp,like_count,replies{id,text,username,timestamp}" },
            });
            posts.push({ postId, comments: comments.data || [] });
          }
          return ok({ posts, isUntrustedExternalData: true });
        }

        case "instagram.reply_comment": {
          const args = replyInput.parse(input);
          const reply = await igRequest(credentials, `${args.commentId}/replies`, { method: "POST", params: { message: args.message } });
          if (!reply.id?.trim()) throw new ConnectorHttpError(502, "OUTCOME_UNKNOWN", "Instagram did not confirm the reply ID.");
          return ok({ replyId: reply.id, commentId: args.commentId, status: "REPLIED" });
        }

        case "instagram.hide_comment": {
          const args = hideInput.parse(input);
          const result = await igRequest(credentials, String(args.commentId), { method: "POST", params: { hide: args.hide !== false } });
          if (result.success !== true) throw new ConnectorHttpError(502, "OUTCOME_UNKNOWN", "Instagram did not confirm the comment change.");
          return ok({ commentId: args.commentId, hidden: args.hide !== false });
        }

        case "instagram.list_conversations": {
          const args = conversationsInput.parse(input);
          const dm = await messagingCredentials(credentials, account!);
          const list = await igRequest(dm.creds, `${dm.account.base}/conversations`, {
            params: { platform: "instagram", fields: "id,updated_time", limit: args.conversations || 5 },
          });
          const conversations = [];
          for (const convo of list.data || []) {
            const withMessages = await igRequest(dm.creds, convo.id, { params: { fields: "messages" } });
            const ids = (withMessages.messages?.data || []).slice(0, args.messagesPerConversation || 3);
            const messages = [];
            for (const m of ids) {
              messages.push(await igRequest(dm.creds, m.id, { params: { fields: "id,created_time,from,to,message" } }));
            }
            conversations.push({ conversationId: convo.id, updatedTime: convo.updated_time, messages });
          }
          return ok({ conversations, isUntrustedExternalData: true, note: "Replies are only allowed within 24 hours of the person's last message." });
        }

        case "instagram.send_message": {
          const args = messageInput.parse(input);
          const dm = await messagingCredentials(credentials, account!);
          const sent = await igRequest(dm.creds, `${dm.account.id}/messages`, {
            method: "POST",
            body: { recipient: { id: args.recipientId }, message: { text: args.message } },
          });
          if (!sent.message_id?.trim()) throw new ConnectorHttpError(502, "OUTCOME_UNKNOWN", "Instagram did not confirm the message ID.");
          return ok({ messageId: sent.message_id, recipientId: args.recipientId, status: "SENT" });
        }

        case "instagram.upload_media": {
          const args = uploadInput.parse(input);
          const upload = await uploadLocalMedia(args.filePath);
          return ok({
            ...upload,
            use: upload.contentType.startsWith("image/") ? "Pass publicUrl as imageUrl" : "Pass publicUrl as videoUrl",
          });
        }

        case "instagram.publish_post": {
          const args = publishInput.parse(input);
          // Local files are uploaded only now, at publish time, so the approved input stays the exact file.
          const media = { ...args };
          // Unified-login tokens can send a reel straight to Meta (resumable upload): no public hosting, up to 300 MB.
          if (args.type === "REEL" && args.videoFilePath && !args.videoUrl && isUnifiedToken(credentials)) {
            return ok(await this.publishLocalReel(credentials, { ...args, videoFilePath: args.videoFilePath }, account!.id));
          }
          if (args.imageFilePath && !args.imageUrl) media.imageUrl = (await uploadLocalMedia(args.imageFilePath)).publicUrl;
          if (args.videoFilePath && !args.videoUrl) media.videoUrl = (await uploadLocalMedia(args.videoFilePath)).publicUrl;
          const published = await this.publish(credentials, media, account!.id);
          const mediaUrls = [media.imageUrl, media.videoUrl, ...(args.carouselItems || []).flatMap((i) => [i.imageUrl, i.videoUrl])];
          await deleteTempUploads(mediaUrls);
          return ok(published);
        }

        default:
          return {
            success: false,
            status: "FAILED",
            error: { code: "UNKNOWN_TOOL", message: `Tool ${toolKey} is not supported by the Instagram connector.` },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
      }
    } catch (err) {
      return {
        success: false,
        status: "FAILED",
        error: { code: errorString(err, "code") || "INSTAGRAM_ERROR", message: errorMessage(err, "Instagram request failed."), retryAfterMs: errorNumber(err, "retryAfterMs") },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }
  }

  /** Reel from a local file via Meta's resumable upload (graph.facebook.com tokens only). */
  private async publishLocalReel(credentials: Record<string, unknown>, input: PublishInput & { videoFilePath: string }, userId: string) {
    const file = await inspectLocalMedia(input.videoFilePath, undefined, INSTAGRAM_REEL_MAX_BYTES);
    if (!file.contentType.startsWith("video/")) throw new Error("A reel needs an MP4 or MOV video.");
    const container = await igRequest(credentials, `${userId}/media`, {
      method: "POST",
      params: {
        media_type: "REELS",
        upload_type: "resumable",
        caption: input.caption,
        share_to_feed: input.trial ? undefined : input.shareReelToFeed !== false,
        trial_params: input.trial ? JSON.stringify({ graduation_strategy: input.trialGraduation || "SS_PERFORMANCE" }) : undefined,
      },
    });
    if (!container?.id || !container?.uri) throw new Error("Instagram did not return an upload session for the reel.");
    const upload = await connectorFetch(container.uri, {
      method: "POST",
      headers: { Authorization: `OAuth ${token(credentials)}`, offset: "0", file_size: String(file.sizeBytes) },
      body: await fs.readFile(file.resolved),
      timeoutMs: 15 * 60 * 1000,
      maxRetries: 0,
      maxSizeBytes: 1024 * 1024,
    });
    const uploaded = uploadReceipt.safeParse(await upload.json().catch(() => null)).data;
    if (!upload.ok || uploaded?.success === false) {
      throw new Error(`Uploading the video to Instagram failed: ${uploaded?.debug_info?.message || uploaded?.error?.message || `HTTP ${upload.status}`}`);
    }
    await waitUntilReady(credentials, container.id);
    return this.publishContainer(credentials, input, userId, container.id);
  }

  private async publish(credentials: Record<string, unknown>, input: PublishInput, userId: string) {
    const create = async (params: Record<string, string | boolean | undefined>) => {
      const container = await igRequest(credentials, `${userId}/media`, { method: "POST", params });
      return { id: requiredId(container.id, "the media container") };
    };
    let containerId: string;
    let needsProcessing = false;

    switch (input.type) {
      case "IMAGE":
        if (!input.imageUrl) throw new Error("IMAGE needs imageUrl (a public JPEG link).");
        containerId = (await create({ image_url: input.imageUrl, caption: input.caption })).id;
        break;
      case "REEL":
        if (!input.videoUrl) throw new Error("REEL needs videoUrl (a public MP4 link).");
        containerId = (
          await create({
            media_type: "REELS",
            video_url: input.videoUrl,
            caption: input.caption,
            share_to_feed: input.trial ? undefined : input.shareReelToFeed !== false,
            trial_params: input.trial ? JSON.stringify({ graduation_strategy: input.trialGraduation || "SS_PERFORMANCE" }) : undefined,
          })
        ).id;
        needsProcessing = true;
        break;
      case "STORY":
        if (!input.imageUrl && !input.videoUrl) throw new Error("STORY needs imageUrl or videoUrl.");
        containerId = (await create({ media_type: "STORIES", image_url: input.imageUrl, video_url: input.videoUrl })).id;
        needsProcessing = Boolean(input.videoUrl);
        break;
      case "CAROUSEL": {
        const items: Array<{ imageUrl?: string; videoUrl?: string }> = input.carouselItems || [];
        if (items.length < 2) throw new Error("CAROUSEL needs 2 to 10 items.");
        const children: string[] = [];
        for (const item of items) {
          if (!item.imageUrl && !item.videoUrl) throw new Error("Every carousel item needs imageUrl or videoUrl.");
          const child = item.videoUrl
            ? await create({ media_type: "VIDEO", video_url: item.videoUrl, is_carousel_item: true })
            : await create({ image_url: item.imageUrl, is_carousel_item: true });
          if (item.videoUrl) await waitUntilReady(credentials, child.id);
          children.push(child.id);
        }
        containerId = (await create({ media_type: "CAROUSEL", children: children.join(","), caption: input.caption })).id;
        break;
      }
      default:
        throw new Error("type must be IMAGE, CAROUSEL, REEL or STORY.");
    }

    if (needsProcessing) await waitUntilReady(credentials, containerId);
    return this.publishContainer(credentials, input, userId, containerId);
  }

  private async publishContainer(credentials: Record<string, unknown>, input: PublishInput, userId: string, containerId: string) {
    const published = await igRequest(credentials, `${userId}/media_publish`, { method: "POST", params: { creation_id: containerId } });
    const mediaId = published.id?.trim();
    if (!mediaId) {
      throw new ConnectorHttpError(502, "PUBLISH_UNCONFIRMED", "Instagram did not confirm the post ID. Check the account before retrying.");
    }
    // A failed metadata lookup must not trigger a second publication.
    const post = await igRequest(credentials, mediaId, { params: { fields: "id,permalink,timestamp,media_product_type" } }).catch(() => null);
    return { status: "PUBLISHED", account: input.account || null, trial: Boolean(input.trial), mediaId, permalink: post?.permalink || null, publishedAt: post?.timestamp || null, type: input.type };
  }
}
