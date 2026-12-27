import crypto from "node:crypto";
import fs from "node:fs/promises";
import { z } from "zod";
import type {
  ConnectorConnectionTestResult,
  ConnectorExecutionContext,
  ConnectorToolDefinition,
  ConnectorToolResult,
  NexusConnector,
  OAuthTokenResult,
} from "../../core/types";
import { connectorFetch } from "../../core/http-client";
import { pkceVerifier } from "../../core/oauth-clients";

/**
 * TikTok (Content Posting API), for the Shiok Gadgets SG brand only (Owner, 1 Dec 2026).
 *
 * - Sign-in is TikTok's own OAuth ("Login Kit"), done by the Owner. NEXUS never sees his password.
 *   The app key and secret are his own TikTok for Developers app, set as TIKTOK_CLIENT_KEY and
 *   TIKTOK_CLIENT_SECRET on his PC (never in code).
 * - Scopes: user.info.basic, video.upload (send to his TikTok inbox as a draft) and video.publish
 *   (direct post). An app TikTok has NOT audited can only direct-post as private (SELF_ONLY).
 * - Until his app passes TikTok's audit, NEXUS uses inbox mode: the video lands in his TikTok app's
 *   inbox and HE taps Post. Direct posting stays off until he marks the connection as audited, and
 *   even then every direct post waits for Approve in NEXUS.
 * - Only Shiok Gadgets SG videos may go to TikTok (lib/nexus/reels/brand-routing.ts).
 * - Video files must be inside NEXUS's reels folder; nothing else on the PC can be sent.
 *
 * Endpoints (TikTok docs, as of mid 2026; NOT VERIFIED live from this PC):
 *   authorize  https://www.tiktok.com/v2/auth/authorize/
 *   token      https://open.tiktokapis.com/v2/oauth/token/
 *   creator    POST /v2/post/publish/creator_info/query/
 *   inbox      POST /v2/post/publish/inbox/video/init/   (video.upload)
 *   direct     POST /v2/post/publish/video/init/         (video.publish)
 *   status     POST /v2/post/publish/status/fetch/
 */

const API = "https://open.tiktokapis.com";
const AUTH_URL = "https://www.tiktok.com/v2/auth/authorize/";
const TOKEN_URL = `${API}/v2/oauth/token/`;
export const TIKTOK_SCOPES = ["user.info.basic", "video.upload", "video.publish"];
const MAX_VIDEO_BYTES = 64 * 1024 * 1024; // one upload chunk; reels are under 50 MB
const PRIVACY = ["SELF_ONLY", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "PUBLIC_TO_EVERYONE"] as const;

/**
 * PKCE for TikTok. TikTok's desktop Login Kit wants the S256 challenge HEX encoded (not base64url
 * like Google). The verifier comes from the OAuth state and this PC's key, so it never travels.
 * NOT VERIFIED live: no TikTok app keys on this PC yet.
 */
export function tiktokPkceChallenge(state: string): string {
  return crypto.createHash("sha256").update(pkceVerifier(state)).digest("hex");
}

/** TikTok's upload address must be TikTok's own HTTPS upload host, never anything else. */
export function isTikTokUploadUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && (u.hostname === "tiktokapis.com" || u.hostname.endsWith(".tiktokapis.com"));
  } catch {
    return false;
  }
}

export function tiktokClient(): { clientKey: string; clientSecret: string } {
  return { clientKey: (process.env.TIKTOK_CLIENT_KEY || "").trim(), clientSecret: (process.env.TIKTOK_CLIENT_SECRET || "").trim() };
}

class TikTokError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

type Fetcher = typeof connectorFetch;
/** TikTok's token reply. */
interface TokenReply {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  token_type?: string;
  scope?: string;
  open_id?: string;
  error?: string;
  error_description?: string;
}
/** TikTok's API reply: { data, error: { code, message } }. */
interface ApiReply {
  data?: Record<string, unknown>;
  error?: { code?: string; message?: string };
}
const text = (v: unknown): string => (typeof v === "string" ? v : v === undefined || v === null ? "" : String(v));

export class TikTokConnector implements NexusConnector {
  readonly key = "tiktok";
  readonly name = "TikTok";
  readonly category = "MARKETING" as const;
  readonly authType = "OAUTH2" as const;
  readonly status = "BETA" as const;
  readonly description = "Send Shiok Gadgets SG product videos to your TikTok inbox as drafts. You tap Post in the TikTok app. Direct posting only after TikTok audits your app.";
  readonly docsUrl = "https://developers.tiktok.com/doc/content-posting-api-get-started";
  readonly iconKey = "tiktok";

  constructor(private fetcher: Fetcher = connectorFetch) {}

  async getAuthorizationUrl(params: { state: string; redirectUri: string; scopes?: string[] }): Promise<string> {
    const { clientKey } = tiktokClient();
    if (!clientKey) throw new Error("TikTok is not set up yet: add your TikTok app's client key (TIKTOK_CLIENT_KEY). See the TikTok setup steps.");
    const url = new URL(AUTH_URL);
    url.searchParams.set("client_key", clientKey);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", (params.scopes || TIKTOK_SCOPES).join(","));
    url.searchParams.set("redirect_uri", params.redirectUri);
    url.searchParams.set("state", params.state);
    url.searchParams.set("code_challenge", tiktokPkceChallenge(params.state));
    url.searchParams.set("code_challenge_method", "S256");
    return url.toString();
  }

  private async token(body: Record<string, string>): Promise<OAuthTokenResult> {
    const { clientKey, clientSecret } = tiktokClient();
    if (!clientKey || !clientSecret) throw new Error("TikTok is not set up yet: add TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET.");
    const res = await this.fetcher(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_key: clientKey, client_secret: clientSecret, ...body }).toString(),
    });
    const data = (await res.json().catch(() => ({}))) as TokenReply;
    if (!res.ok || !data.access_token) throw new Error(`TikTok sign-in failed: ${data.error_description || data.error || `HTTP ${res.status}`}`);
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: data.expires_in,
      tokenType: data.token_type || "Bearer",
      scopes: String(data.scope || "").split(",").filter(Boolean),
      accountIdentifier: data.open_id,
      metadata: { openId: data.open_id, audited: false },
    };
  }

  handleOAuthCallback(params: { code: string; redirectUri: string; state?: string }): Promise<OAuthTokenResult> {
    if (!params.state) throw new Error("The TikTok sign-in came back without its state. Try connecting again.");
    return this.token({ code: params.code, grant_type: "authorization_code", redirect_uri: params.redirectUri, code_verifier: pkceVerifier(params.state) });
  }

  refreshCredentials(credentials: Record<string, unknown>): Promise<OAuthTokenResult> {
    if (!credentials.refreshToken) throw new Error("No TikTok refresh token. Connect TikTok again.");
    return this.token({ grant_type: "refresh_token", refresh_token: text(credentials.refreshToken) });
  }

  private async api(credentials: Record<string, unknown>, path: string, body: unknown): Promise<Record<string, unknown>> {
    const res = await this.fetcher(`${API}${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${credentials.accessToken}`, "Content-Type": "application/json; charset=UTF-8" },
      body: JSON.stringify(body ?? {}),
    });
    const json = (await res.json().catch(() => ({}))) as ApiReply;
    const code = json?.error?.code;
    if (!res.ok || (code && code !== "ok")) throw new TikTokError(`TIKTOK_${code || res.status}`, json?.error?.message || `TikTok request failed (HTTP ${res.status}).`);
    return json.data || {};
  }

  async testConnection(credentials: Record<string, unknown>): Promise<ConnectorConnectionTestResult> {
    const start = Date.now();
    try {
      const info = await this.api(credentials, "/v2/post/publish/creator_info/query/", {});
      return { success: true, status: "CONNECTED", latencyMs: Date.now() - start, accountIdentifier: text(info.creator_username) || undefined, message: `Connected to @${text(info.creator_username) || "your TikTok account"}.` };
    } catch (err) {
      return { success: false, status: "ERROR", latencyMs: Date.now() - start, error: err instanceof Error ? err.message : "TikTok did not answer." };
    }
  }

  listTools(): ConnectorToolDefinition[] {
    return [
      {
        key: "tiktok.creator_info",
        name: "TikTok account details",
        description: "The connected TikTok account's name and the privacy options TikTok allows it.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["video.publish"],
        inputSchema: z.object({}),
      },
      {
        key: "tiktok.upload_draft",
        name: "Send video to TikTok inbox (draft)",
        description: "Uploads a Shiok Gadgets SG video from NEXUS's reels folder to the TikTok app's inbox. Nothing is public: the owner opens TikTok and taps Post.",
        actionClass: "WRITE_EXTERNAL",
        riskLevel: "MEDIUM",
        requiredScopes: ["video.upload"],
        inputSchema: z.object({ videoFilePath: z.string().min(3).max(500) }),
      },
      {
        key: "tiktok.direct_post",
        name: "Post video on TikTok",
        description: "Posts a Shiok Gadgets SG video directly. Only after TikTok has audited the app, and only after Approve.",
        actionClass: "SEND_EXTERNAL",
        riskLevel: "HIGH",
        requiredScopes: ["video.publish"],
        inputSchema: z.object({
          videoFilePath: z.string().min(3).max(500),
          caption: z.string().max(2200).default(""),
          privacy: z.enum(PRIVACY).default("SELF_ONLY"),
        }),
      },
      {
        key: "tiktok.post_status",
        name: "TikTok upload status",
        description: "Whether an upload or post finished.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["video.upload"],
        inputSchema: z.object({ publishId: z.string().min(3).max(200) }),
      },
    ];
  }

  /** The file may go to TikTok: inside the reels folder, an mp4/mov, and a Shiok Gadgets SG video. */
  private async checkVideo(filePath: string): Promise<Buffer> {
    const { isInsideReelsRoot } = await import("../../../reels/library");
    if (!isInsideReelsRoot(filePath)) throw new TikTokError("TIKTOK_FILE_NOT_ALLOWED", "Only videos in NEXUS's reels folder can be sent to TikTok.");
    if (!/\.(mp4|mov)$/i.test(filePath)) throw new TikTokError("TIKTOK_FILE_NOT_ALLOWED", "TikTok needs an .mp4 or .mov video.");
    const { channelBlockReason } = await import("../../../reels/brand-guard");
    const blocked = await channelBlockReason("tiktok", [filePath]);
    if (blocked) throw new TikTokError("BRAND_NOT_ALLOWED", blocked);
    // Size first, so a huge file is never read into memory.
    const size = (await fs.stat(filePath)).size;
    if (size === 0 || size > MAX_VIDEO_BYTES) throw new TikTokError("TIKTOK_FILE_SIZE", "The video must be under 64 MB.");
    const data = await fs.readFile(filePath);
    if (data.length === 0 || data.length > MAX_VIDEO_BYTES) throw new TikTokError("TIKTOK_FILE_SIZE", "The video must be under 64 MB.");
    return data;
  }

  private async upload(uploadUrl: string, data: Buffer, filePath: string): Promise<void> {
    if (!isTikTokUploadUrl(uploadUrl)) throw new TikTokError("TIKTOK_UPLOAD_URL", "TikTok gave an upload address that is not TikTok's. Nothing was sent.");
    const res = await this.fetcher(uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Type": /\.mov$/i.test(filePath) ? "video/quicktime" : "video/mp4",
        "Content-Length": String(data.length),
        "Content-Range": `bytes 0-${data.length - 1}/${data.length}`,
      },
      body: new Uint8Array(data),
      timeoutMs: 120000,
    });
    if (!res.ok) throw new TikTokError(`TIKTOK_UPLOAD_${res.status}`, `TikTok did not accept the video (HTTP ${res.status}).`);
  }

  async executeTool(toolKey: string, context: ConnectorExecutionContext, input: Record<string, unknown>): Promise<ConnectorToolResult> {
    const ok = (data: unknown): ConnectorToolResult => ({ success: true, status: "SUCCESS", data, fetchedAt: new Date().toISOString(), isLive: true }) as ConnectorToolResult;
    const credentials = context.credentials;
    try {
      switch (toolKey) {
        case "tiktok.creator_info":
          return ok(await this.api(credentials, "/v2/post/publish/creator_info/query/", {}));
        case "tiktok.upload_draft": {
          const data = await this.checkVideo(String(input.videoFilePath));
          const init = await this.api(credentials, "/v2/post/publish/inbox/video/init/", {
            source_info: { source: "FILE_UPLOAD", video_size: data.length, chunk_size: data.length, total_chunk_count: 1 },
          });
          await this.upload(String(init.upload_url), data, String(input.videoFilePath));
          return ok({ publishId: init.publish_id, status: "SENT_TO_INBOX", message: "The video is in the TikTok app's inbox. Open TikTok and tap Post. Nothing is public yet." });
        }
        case "tiktok.direct_post": {
          // Direct posting is off until the owner marks his app as audited by TikTok.
          if (context.config?.audited !== true) {
            throw new TikTokError("TIKTOK_NOT_AUDITED", "Direct posting is off until TikTok audits your app. Use Send to TikTok inbox, then tap Post in the TikTok app.");
          }
          if (!input.__nexus_approved) {
            return { success: false, status: "APPROVAL_REQUIRED", data: { preparedSummary: `TikTok post: ${String(input.videoFilePath).split(/[\\/]/).pop()}` }, fetchedAt: new Date().toISOString(), isLive: true } as ConnectorToolResult;
          }
          const data = await this.checkVideo(String(input.videoFilePath));
          const init = await this.api(credentials, "/v2/post/publish/video/init/", {
            post_info: { title: String(input.caption || "").slice(0, 2200), privacy_level: input.privacy || "SELF_ONLY", disable_comment: false, disable_duet: false, disable_stitch: false },
            source_info: { source: "FILE_UPLOAD", video_size: data.length, chunk_size: data.length, total_chunk_count: 1 },
          });
          await this.upload(String(init.upload_url), data, String(input.videoFilePath));
          return ok({ publishId: init.publish_id, status: "POSTING", message: "TikTok is processing the post. Check its status in a minute." });
        }
        case "tiktok.post_status":
          return ok(await this.api(credentials, "/v2/post/publish/status/fetch/", { publish_id: input.publishId }));
        default:
          throw new TikTokError("UNKNOWN_TOOL", `Tool ${toolKey} is not supported by the TikTok connector.`);
      }
    } catch (err) {
      const e = err as { code?: string; message?: string };
      return { success: false, status: "FAILED", error: { code: e.code || "TIKTOK_ERROR", message: e.message || "TikTok request failed." }, fetchedAt: new Date().toISOString(), isLive: true } as ConnectorToolResult;
    }
  }
}
