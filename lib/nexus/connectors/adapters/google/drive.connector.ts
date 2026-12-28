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
import { GoogleAuthHelper } from "./google-auth";
import { errorMessage } from "@/lib/error-message";
import { errorNumber, errorString } from "@/lib/error-details";

const pageSize = z.number().int().min(1).max(50).default(15);
const searchFilesInput = z.object({
  query: z.string().describe("Search query string or filename"),
  pageSize,
});
const listFilesInput = z.object({ pageSize });
const fileInput = z.object({ fileId: z.string().min(1).describe("Google Drive file ID") });
const driveAbout = z.object({ user: z.object({ emailAddress: z.string().optional() }).optional() });
const driveFile = z.object({
  id: z.string(),
  name: z.string(),
  mimeType: z.string(),
  description: z.string().optional(),
  createdTime: z.string().optional(),
  modifiedTime: z.string().optional(),
  size: z.string().optional(),
  webViewLink: z.string().optional(),
  owners: z.array(z.object({ displayName: z.string().optional() })).optional(),
});
const driveFileList = z.object({ files: z.array(driveFile).optional() });

export class GoogleDriveConnector implements NexusConnector {
  readonly key = "google_drive";
  readonly name = "Google Drive";
  readonly category = "STORAGE" as const;
  readonly authType = "OAUTH2" as const;
  readonly status = "ACTIVE" as const;
  readonly description =
    "Secure file intelligence and document retrieval across team drives and workspace folders.";
  readonly docsUrl = "https://developers.google.com/drive/api";
  readonly iconKey = "drive";
  readonly supportsWebhooks = false;

  private static BASE_URL = "https://www.googleapis.com/drive/v3";

  private static SCOPES = [
    "https://www.googleapis.com/auth/drive.readonly",
    "https://www.googleapis.com/auth/userinfo.email",
  ];

  async getAuthorizationUrl(params: {
    state: string;
    redirectUri: string;
    scopes?: string[];
  }): Promise<string> {
    return GoogleAuthHelper.getAuthorizationUrl({
      state: params.state,
      redirectUri: params.redirectUri,
      scopes: params.scopes && params.scopes.length > 0 ? params.scopes : GoogleDriveConnector.SCOPES,
    });
  }

  async handleOAuthCallback(params: {
    code: string;
    redirectUri: string;
    state?: string;
  }): Promise<OAuthTokenResult> {
    const tokens = await GoogleAuthHelper.exchangeCode(params);
    let accountIdentifier: string | undefined;

    try {
      const aboutRes = await connectorFetch(`${GoogleDriveConnector.BASE_URL}/about?fields=user`, {
        headers: { Authorization: `Bearer ${tokens.accessToken}` },
      });
      if (aboutRes.ok) {
        const about = driveAbout.parse(await aboutRes.json());
        accountIdentifier = about.user?.emailAddress;
      }
    } catch {
      // Fallback
    }

    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresIn: tokens.expiresIn,
      scopes: tokens.scopes,
      accountIdentifier,
    };
  }

  async refreshCredentials(credentials: Record<string, unknown>): Promise<OAuthTokenResult> {
    if (typeof credentials.refreshToken !== "string" || !credentials.refreshToken) {
      throw new Error("No refresh token available for Google Drive connection.");
    }
    const refreshed = await GoogleAuthHelper.refreshAccessToken(credentials.refreshToken);
    return {
      accessToken: refreshed.accessToken,
      refreshToken: credentials.refreshToken,
      expiresIn: refreshed.expiresIn,
    };
  }

  async testConnection(
    credentials: Record<string, unknown>
  ): Promise<ConnectorConnectionTestResult> {
    const startTime = Date.now();
    try {
      const res = await connectorFetch(`${GoogleDriveConnector.BASE_URL}/about?fields=user,storageQuota`, {
        headers: { Authorization: `Bearer ${credentials.accessToken}` },
      });

      if (!res.ok) {
        return {
          success: false,
          status: res.status === 401 ? "EXPIRED" : "ERROR",
          latencyMs: Date.now() - startTime,
          error: `Google Drive verification returned HTTP ${res.status}`,
        };
      }

      const about = driveAbout.parse(await res.json());
      const email = about.user?.emailAddress || "Google Drive User";
      return {
        success: true,
        status: "CONNECTED",
        accountIdentifier: email,
        latencyMs: Date.now() - startTime,
        message: `Verified Drive storage for ${email}.`,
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
        key: "drive.search_files",
        name: "Search Google Drive Files",
        description:
          "Search files and folders using Google Drive search query syntax (e.g. name contains 'contract' or mimeType = 'application/pdf').",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["https://www.googleapis.com/auth/drive.readonly"],
        inputSchema: searchFilesInput,
      },
      {
        key: "drive.list_files",
        name: "List Recent Files",
        description: "List recently modified files from Google Drive.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["https://www.googleapis.com/auth/drive.readonly"],
        inputSchema: listFilesInput,
      },
      {
        key: "drive.get_file_metadata",
        name: "Get File Metadata",
        description: "Retrieve comprehensive file metadata including size, mimeType, modified date, and web links.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["https://www.googleapis.com/auth/drive.readonly"],
        inputSchema: fileInput,
      },
      {
        key: "drive.read_supported_file",
        name: "Read Document Text Content",
        description:
          "Safely read the text content of a Google Doc, text file, or markdown file. Result is capped and sanitized.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["https://www.googleapis.com/auth/drive.readonly"],
        inputSchema: fileInput,
      },
    ];
  }

  async executeTool(
    toolKey: string,
    context: ConnectorExecutionContext,
    input: Record<string, unknown>
  ): Promise<ConnectorToolResult> {
    const token = context.credentials.accessToken;
    if (typeof token !== "string" || !token) {
      return {
        success: false,
        status: "FAILED",
        error: { code: "AUTH_MISSING", message: "No access token in connection." },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }

    try {
      switch (toolKey) {
        case "drive.search_files":
        case "drive.list_files": {
          const query = toolKey === "drive.search_files" ? searchFilesInput.parse(input).query : undefined;
          const { pageSize } = listFilesInput.parse(input);
          const url = new URL(`${GoogleDriveConnector.BASE_URL}/files`);
          url.searchParams.set("pageSize", String(pageSize));
          url.searchParams.set(
            "fields",
            "files(id, name, mimeType, modifiedTime, size, webViewLink, owners)"
          );
          url.searchParams.set("orderBy", "modifiedTime desc");

          if (query) {
            // Safe query escaping
            const q = query.includes("=")
              ? query
              : `name contains '${query.replace(/'/g, "\\'")}' and trashed = false`;
            url.searchParams.set("q", q);
          } else {
            url.searchParams.set("q", "trashed = false");
          }

          const res = await connectorFetch(url.toString(), {
            headers: { Authorization: `Bearer ${token}` },
          });

          if (!res.ok) {
            throw new ConnectorHttpError(res.status, "DRIVE_SEARCH_FAILED", "Failed to list Drive files.");
          }

          const data = driveFileList.parse(await res.json());
          const files = (data.files || []).map((f) => ({
            id: f.id,
            name: f.name,
            mimeType: f.mimeType,
            modifiedTime: f.modifiedTime,
            sizeBytes: f.size ? parseInt(f.size, 10) : null,
            webViewLink: f.webViewLink,
            owner: f.owners?.[0]?.displayName || null,
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { filesCount: files.length, files },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "drive.get_file_metadata": {
          const { fileId } = fileInput.parse(input);
          const url = `${GoogleDriveConnector.BASE_URL}/files/${encodeURIComponent(
            fileId
          )}?fields=id,name,mimeType,description,modifiedTime,createdTime,size,webViewLink,webContentLink,owners`;

          const res = await connectorFetch(url, {
            headers: { Authorization: `Bearer ${token}` },
          });

          if (!res.ok) {
            throw new ConnectorHttpError(res.status, "NOT_FOUND", `File ${fileId} not found.`);
          }

          const f = driveFile.parse(await res.json());
          return {
            success: true,
            status: "SUCCESS",
            data: {
              id: f.id,
              name: f.name,
              mimeType: f.mimeType,
              description: f.description,
              modifiedTime: f.modifiedTime,
              createdTime: f.createdTime,
              sizeBytes: f.size ? parseInt(f.size, 10) : null,
              webViewLink: f.webViewLink,
              owner: f.owners?.[0]?.displayName,
              isUntrustedExternalData: true,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "drive.read_supported_file": {
          const { fileId } = fileInput.parse(input);
          // 1. Fetch metadata first to know mimeType
          const metaRes = await connectorFetch(
            `${GoogleDriveConnector.BASE_URL}/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType`,
            { headers: { Authorization: `Bearer ${token}` } }
          );

          if (!metaRes.ok) {
            throw new ConnectorHttpError(metaRes.status, "NOT_FOUND", `File ${fileId} not found.`);
          }

          const meta = driveFile.parse(await metaRes.json());
          let content = "";

          if (meta.mimeType === "application/vnd.google-apps.document") {
            // Google Doc: Export as text/plain
            const exportUrl = `${GoogleDriveConnector.BASE_URL}/files/${encodeURIComponent(
              fileId
            )}/export?mimeType=text/plain`;
            const exportRes = await connectorFetch(exportUrl, {
              headers: { Authorization: `Bearer ${token}` },
            });
            if (!exportRes.ok) {
              throw new ConnectorHttpError(exportRes.status, "EXPORT_FAILED", "Failed to export Google Doc.");
            }
            content = await exportRes.text();
          } else if (
            meta.mimeType.startsWith("text/") ||
            meta.mimeType === "application/json" ||
            meta.mimeType === "application/javascript"
          ) {
            // Direct download
            const dlUrl = `${GoogleDriveConnector.BASE_URL}/files/${encodeURIComponent(fileId)}?alt=media`;
            const dlRes = await connectorFetch(dlUrl, {
              headers: { Authorization: `Bearer ${token}` },
            });
            if (!dlRes.ok) {
              throw new ConnectorHttpError(dlRes.status, "DOWNLOAD_FAILED", "Failed to read file.");
            }
            content = await dlRes.text();
          } else {
            return {
              success: false,
              status: "FAILED",
              error: {
                code: "UNSUPPORTED_MIME_TYPE",
                message: `File type '${meta.mimeType}' cannot be directly ingested as raw text. Supported types: Google Docs, Plain Text, Markdown, JSON.`,
              },
              fetchedAt: new Date().toISOString(),
              isLive: true,
            };
          }

          // Cap at 20,000 chars to avoid memory / token flood
          const isTruncated = content.length > 20000;
          const safeContent = content.slice(0, 20000);

          return {
            success: true,
            status: "SUCCESS",
            data: {
              fileId: meta.id,
              fileName: meta.name,
              mimeType: meta.mimeType,
              characterCount: safeContent.length,
              isTruncated,
              textContent: safeContent,
              isUntrustedExternalData: true,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        default:
          return {
            success: false,
            status: "FAILED",
            error: { code: "UNKNOWN_TOOL", message: `Tool ${toolKey} not supported by Drive connector.` },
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
          message: errorMessage(err, "Google Drive error."),
          retryAfterMs: errorNumber(err, "retryAfterMs"),
        },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }
  }
}
