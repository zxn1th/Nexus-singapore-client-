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
import { microsoftClient, pkceChallenge, pkceVerifier } from "../../core/oauth-clients";
import { errorMessage } from "@/lib/error-message";
import { errorNumber, errorString } from "@/lib/error-details";

interface MicrosoftToken {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
}

interface MicrosoftProfile {
  mail?: string | null;
  userPrincipalName?: string;
  displayName?: string;
  jobTitle?: string | null;
  officeLocation?: string | null;
}

interface MicrosoftMessage {
  id: string;
  subject: string;
  bodyPreview: string;
  from?: { emailAddress?: { address?: string } };
  receivedDateTime: string;
}

interface MicrosoftEvent {
  id: string;
  subject: string;
  start?: { dateTime: string };
  end?: { dateTime: string };
  location?: { displayName: string };
}

interface MicrosoftFile {
  id: string;
  name: string;
  size: number;
  webUrl: string;
}

export class Microsoft365Connector implements NexusConnector {
  readonly key = "microsoft_365";
  readonly name = "Microsoft 365 & Graph";
  readonly category = "PRODUCTIVITY" as const;
  readonly authType = "OAUTH2" as const;
  readonly status = "ACTIVE" as const;
  readonly description =
    "Microsoft Graph ecosystem intelligence. Search Outlook mail, inspect corporate calendar meetings, and query OneDrive documents.";
  readonly docsUrl = "https://learn.microsoft.com/en-us/graph/overview";
  readonly iconKey = "microsoft";
  readonly supportsWebhooks = true;

  private static BASE_URL = "https://graph.microsoft.com/v1.0";
  private static AUTH_URL = "https://login.microsoftonline.com/common/oauth2/v2.0/authorize";
  private static TOKEN_URL = "https://login.microsoftonline.com/common/oauth2/v2.0/token";

  private static SCOPES = [
    "User.Read",
    "Mail.Read",
    "Calendars.Read",
    "Files.Read",
    "offline_access",
  ];

  static getClientId(): string {
    return microsoftClient().clientId;
  }

  static getClientSecret(): string {
    return microsoftClient().clientSecret;
  }

  static readonly NOT_SET_UP = "Microsoft 365 sign-in isn't available in this version of NEXUS yet. Update NEXUS, or ask your administrator.";

  async getAuthorizationUrl(params: {
    state: string;
    redirectUri: string;
    scopes?: string[];
  }): Promise<string> {
    const { clientId, publicClient } = microsoftClient();
    if (!clientId) throw new Error(Microsoft365Connector.NOT_SET_UP);

    const url = new URL(Microsoft365Connector.AUTH_URL);
    // Installed app: PKCE instead of a client secret (Microsoft's "Mobile and desktop" platform).
    if (publicClient) {
      url.searchParams.set("code_challenge", pkceChallenge(params.state));
      url.searchParams.set("code_challenge_method", "S256");
    }
    url.searchParams.set("prompt", "select_account");
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("redirect_uri", params.redirectUri);
    url.searchParams.set("response_mode", "query");
    url.searchParams.set("scope", (params.scopes || Microsoft365Connector.SCOPES).join(" "));
    url.searchParams.set("state", params.state);

    return url.toString();
  }

  async handleOAuthCallback(params: {
    code: string;
    redirectUri: string;
    state?: string;
  }): Promise<OAuthTokenResult> {
    const { clientId, clientSecret, publicClient } = microsoftClient();
    if (!clientId) throw new Error(Microsoft365Connector.NOT_SET_UP);
    if (publicClient && !params.state) throw new Error("The Microsoft sign-in came back without its state. Try connecting again.");

    const body = new URLSearchParams({
      client_id: clientId,
      code: params.code,
      redirect_uri: params.redirectUri,
      grant_type: "authorization_code",
      scope: Microsoft365Connector.SCOPES.join(" "),
    });
    if (publicClient) body.set("code_verifier", pkceVerifier(params.state as string));
    else body.set("client_secret", clientSecret);

    const res = await connectorFetch(Microsoft365Connector.TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });

    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error_description?: string; error?: string };
      // Microsoft's own words help (e.g. "admin approval required" for some work accounts); never echo tokens.
      const reason = String(err.error_description || err.error || `HTTP ${res.status}`).split(String.fromCharCode(10))[0].trim().slice(0, 300);
      throw new Error(`Microsoft did not complete the sign-in: ${reason}`);
    }

    const data = (await res.json()) as MicrosoftToken;
    if (typeof data.access_token !== "string" || !data.access_token) throw new Error("Microsoft did not return an access token.");
    let accountIdentifier = "Microsoft Account";

    try {
      const profileRes = await connectorFetch(`${Microsoft365Connector.BASE_URL}/me`, {
        headers: { Authorization: `Bearer ${data.access_token}` },
      });
      if (profileRes.ok) {
        const profile = (await profileRes.json()) as MicrosoftProfile;
        accountIdentifier = profile.mail || profile.userPrincipalName || profile.displayName || accountIdentifier;
      }
    } catch {}

    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: data.expires_in || 3600,
      scopes: (data.scope || "").split(" "),
      accountIdentifier,
    };
  }

  async refreshCredentials(credentials: Record<string, unknown>): Promise<OAuthTokenResult> {
    const { clientId, clientSecret, publicClient } = microsoftClient();
    const refreshToken = credentials.refreshToken;
    if (typeof refreshToken !== "string" || !refreshToken) throw new Error("No refresh token available for Microsoft.");

    const body = new URLSearchParams({
      client_id: clientId,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
      scope: Microsoft365Connector.SCOPES.join(" "),
    });
    if (!publicClient) body.set("client_secret", clientSecret);

    const res = await connectorFetch(Microsoft365Connector.TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });

    if (!res.ok) throw new Error(`Microsoft token refresh failed: HTTP ${res.status}`);

    const data = (await res.json()) as MicrosoftToken;
    if (typeof data.access_token !== "string" || !data.access_token) throw new Error("Microsoft did not return an access token.");
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || refreshToken,
      expiresIn: data.expires_in || 3600,
    };
  }

  async testConnection(
    credentials: Record<string, unknown>
  ): Promise<ConnectorConnectionTestResult> {
    const startTime = Date.now();
    try {
      const token = credentials.accessToken || credentials.apiKey;
      if (typeof token !== "string" || !token) throw new Error("No Microsoft 365 access token is configured.");
      const res = await connectorFetch(`${Microsoft365Connector.BASE_URL}/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!res.ok) {
        return {
          success: false,
          status: res.status === 401 ? "EXPIRED" : "ERROR",
          latencyMs: Date.now() - startTime,
          error: `Microsoft Graph check returned HTTP ${res.status}`,
        };
      }

      const me = (await res.json()) as MicrosoftProfile;
      const accountName = me.mail || me.userPrincipalName || me.displayName;
      if (!accountName) throw new Error("Microsoft Graph did not return an account identity.");
      return {
        success: true,
        status: "CONNECTED",
        accountIdentifier: accountName,
        latencyMs: Date.now() - startTime,
        message: `Verified Microsoft 365 identity '${accountName}'.`,
      };
    } catch (err) {
      return {
        success: false,
        status: "ERROR",
        latencyMs: Date.now() - startTime,
        error: errorMessage(err, ""),
      };
    }
  }

  listTools(): ConnectorToolDefinition[] {
    return [
      {
        key: "microsoft.get_profile",
        name: "Get User Profile",
        description: "Retrieve authenticated Microsoft 365 user name, job title, and email address.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["User.Read"],
        inputSchema: z.object({}),
      },
      {
        key: "microsoft.list_messages",
        name: "List Outlook Emails",
        description: "Retrieve recent Outlook messages, subjects, senders, and received timestamps.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["Mail.Read"],
        inputSchema: z.object({
          top: z.number().int().min(1).max(30).default(15),
        }),
      },
      {
        key: "microsoft.list_events",
        name: "List Calendar Events",
        description: "Retrieve corporate calendar meetings from Outlook.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["Calendars.Read"],
        inputSchema: z.object({
          top: z.number().int().min(1).max(30).default(15),
        }),
      },
      {
        key: "microsoft.list_files",
        name: "List OneDrive Files",
        description: "List recent documents and spreadsheets from OneDrive root folder.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["Files.Read"],
        inputSchema: z.object({
          top: z.number().int().min(1).max(30).default(15),
        }),
      },
    ];
  }

  async executeTool(
    toolKey: string,
    context: ConnectorExecutionContext,
    input: Record<string, unknown>
  ): Promise<ConnectorToolResult> {
    try {
      const token = context.credentials.accessToken || context.credentials.apiKey;
      if (typeof token !== "string" || !token) throw new Error("No Microsoft 365 access token is configured.");
      const headers = { Authorization: `Bearer ${token}` };

      switch (toolKey) {
        case "microsoft.get_profile": {
          const res = await connectorFetch(`${Microsoft365Connector.BASE_URL}/me`, { headers });
          if (!res.ok) throw new ConnectorHttpError(res.status, "PROFILE_FAILED", "Failed to get Microsoft profile.");

          const data = (await res.json()) as MicrosoftProfile;
          return {
            success: true,
            status: "SUCCESS",
            data: {
              displayName: data.displayName,
              mail: data.mail || data.userPrincipalName,
              jobTitle: data.jobTitle,
              officeLocation: data.officeLocation,
              isUntrustedExternalData: true,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "microsoft.list_messages": {
          const top = Math.min(Number(input.top) || 15, 30);
          const res = await connectorFetch(
            `${Microsoft365Connector.BASE_URL}/me/messages?$top=${top}&$select=id,subject,bodyPreview,from,receivedDateTime`,
            { headers }
          );
          if (!res.ok) throw new ConnectorHttpError(res.status, "MESSAGES_FAILED", "Failed to list emails.");

          const data = (await res.json()) as { value?: MicrosoftMessage[] };
          const messages = (data.value || []).map((m) => ({
            id: m.id,
            subject: m.subject,
            preview: m.bodyPreview,
            from: m.from?.emailAddress?.address,
            receivedDateTime: m.receivedDateTime,
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { count: messages.length, messages },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "microsoft.list_events": {
          const top = Math.min(Number(input.top) || 15, 30);
          const res = await connectorFetch(
            `${Microsoft365Connector.BASE_URL}/me/events?$top=${top}&$select=id,subject,start,end,location`,
            { headers }
          );
          if (!res.ok) throw new ConnectorHttpError(res.status, "EVENTS_FAILED", "Failed to list events.");

          const data = (await res.json()) as { value?: MicrosoftEvent[] };
          const events = (data.value || []).map((e) => ({
            id: e.id,
            subject: e.subject,
            start: e.start?.dateTime,
            end: e.end?.dateTime,
            location: e.location?.displayName,
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { count: events.length, events },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "microsoft.list_files": {
          const top = Math.min(Number(input.top) || 15, 30);
          const res = await connectorFetch(
            `${Microsoft365Connector.BASE_URL}/me/drive/root/children?$top=${top}&$select=id,name,size,webUrl`,
            { headers }
          );
          if (!res.ok) throw new ConnectorHttpError(res.status, "FILES_FAILED", "Failed to list files.");

          const data = (await res.json()) as { value?: MicrosoftFile[] };
          const files = (data.value || []).map((f) => ({
            id: f.id,
            name: f.name,
            sizeBytes: f.size,
            webUrl: f.webUrl,
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { count: files.length, files },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        default:
          return {
            success: false,
            status: "FAILED",
            error: { code: "UNKNOWN_TOOL", message: `Tool ${toolKey} not supported by Microsoft connector.` },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
      }
    } catch (err) {
      return {
        success: false,
        status: "FAILED",
        error: {
          code: errorString(err, "code") || "CONNECTOR_ERROR",
          message: errorMessage(err, "Microsoft 365 error."),
          retryAfterMs: errorNumber(err, "retryAfterMs"),
        },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }
  }
}
