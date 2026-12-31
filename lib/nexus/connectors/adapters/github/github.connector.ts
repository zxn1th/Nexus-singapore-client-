import { z } from "zod";
import {
  NexusConnector,
  ConnectorToolDefinition,
  ConnectorExecutionContext,
  ConnectorToolResult,
  ConnectorConnectionTestResult,
} from "../../core/types";
import { confirmedReceipt, connectorFetch, ConnectorHttpError } from "../../core/http-client";
import { errorMessage } from "@/lib/error-message";
import { errorNumber, errorString } from "@/lib/error-details";

type GitHubUser = { login: string; name?: string | null; public_repos?: number };

interface GitHubRepository {
  id: number;
  name: string;
  full_name: string;
  private: boolean;
  html_url: string;
  description: string | null;
  default_branch: string;
  updated_at: string;
  open_issues_count: number;
}

interface GitHubCodeSearch {
  total_count: number;
  items?: Array<{ name: string; path: string; repository?: { full_name: string }; html_url: string }>;
}

interface GitHubContent {
  name: string;
  path: string;
  size: number;
  html_url: string;
  encoding?: string;
  content?: string;
}

interface GitHubIssue {
  number: number;
  title: string;
  state: string;
  user?: { login: string } | null;
  labels?: Array<string | { name: string }>;
  comments: number;
  created_at: string;
  html_url: string;
  pull_request?: unknown;
  body?: string | null;
}

interface GitHubCommit {
  sha: string;
  commit?: { message: string; author?: { name: string; date: string } | null };
  author?: { login: string } | null;
  html_url: string;
}

interface GitHubPullRequest {
  number: number;
  title: string;
  state: string;
  user?: { login: string } | null;
  head?: { ref: string };
  base?: { ref: string };
  html_url: string;
  draft: boolean;
  created_at: string;
}

export class GitHubConnector implements NexusConnector {
  readonly key = "github";
  readonly name = "GitHub";
  readonly category = "DEVELOPMENT" as const;
  readonly authType = "API_KEY" as const; // Supports Personal Access Token / Fine-Grained Token / OAuth
  readonly status = "ACTIVE" as const;
  readonly description =
    "Engineering intelligence and code repositories. Inspect pull requests, issues, commits, and source files securely.";
  readonly docsUrl = "https://docs.github.com/en/rest";
  readonly iconKey = "github";
  readonly supportsWebhooks = true;

  private static BASE_URL = "https://api.github.com";

  private getAuthHeader(credentials: Record<string, unknown>): string {
    const token = credentials.apiKey || credentials.accessToken || credentials.token;
    if (typeof token !== "string" || !token) throw new Error("No GitHub token or API key configured.");
    return `Bearer ${token}`;
  }

  async testConnection(
    credentials: Record<string, unknown>
  ): Promise<ConnectorConnectionTestResult> {
    const startTime = Date.now();
    try {
      const authHeader = this.getAuthHeader(credentials);
      const res = await connectorFetch(`${GitHubConnector.BASE_URL}/user`, {
        headers: {
          Authorization: authHeader,
          Accept: "application/vnd.github+json",
          "User-Agent": "NEXUS-AIOS",
        },
      });

      if (!res.ok) {
        return {
          success: false,
          status: res.status === 401 ? "EXPIRED" : "ERROR",
          latencyMs: Date.now() - startTime,
          error: `GitHub verification returned HTTP ${res.status}`,
        };
      }

      const user = (await res.json()) as GitHubUser;
      if (typeof user.login !== "string" || !user.login) throw new Error("GitHub did not return a user login.");
      return {
        success: true,
        status: "CONNECTED",
        accountIdentifier: `@${user.login}`,
        latencyMs: Date.now() - startTime,
        message: `Verified GitHub user @${user.login} (${user.name || user.login}, ${user.public_repos} repos).`,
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
        key: "github.list_repositories",
        name: "List GitHub Repositories",
        description: "List accessible repositories for the authenticated user or organization.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["repo"],
        inputSchema: z.object({
          visibility: z.enum(["all", "public", "private"]).default("all"),
          sort: z.enum(["created", "updated", "pushed", "full_name"]).default("updated"),
          perPage: z.number().int().min(1).max(50).default(20),
        }),
      },
      {
        key: "github.search_code",
        name: "Search GitHub Code",
        description: "Search code across repositories using GitHub search syntax (e.g. 'filename:schema.prisma repo:org/repo').",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["repo"],
        inputSchema: z.object({
          query: z.string().describe("GitHub search query"),
          perPage: z.number().int().min(1).max(30).default(10),
        }),
      },
      {
        key: "github.get_file",
        name: "Get File Content",
        description: "Retrieve and decode text content of a file from a repository.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["repo"],
        inputSchema: z.object({
          owner: z.string().describe("Repository owner or organization"),
          repo: z.string().describe("Repository name"),
          path: z.string().describe("File path in repository"),
          ref: z.string().optional().describe("Branch name or commit SHA (default: default branch)"),
        }),
      },
      {
        key: "github.list_issues",
        name: "List Repository Issues",
        description: "List issues in a specific repository.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["repo"],
        inputSchema: z.object({
          owner: z.string().describe("Repository owner"),
          repo: z.string().describe("Repository name"),
          state: z.enum(["open", "closed", "all"]).default("open"),
          perPage: z.number().int().min(1).max(30).default(15),
        }),
      },
      {
        key: "github.get_issue",
        name: "Get Issue Details",
        description: "Fetch issue title, body, status, labels, and discussion comments.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["repo"],
        inputSchema: z.object({
          owner: z.string().describe("Repository owner"),
          repo: z.string().describe("Repository name"),
          issueNumber: z.number().int().describe("Issue number"),
        }),
      },
      {
        key: "github.create_issue",
        name: "Create Repository Issue",
        description: "Create an issue in a repository. WRITE action: requires explicit approval in production.",
        actionClass: "WRITE_EXTERNAL",
        riskLevel: "MEDIUM",
        // An issue is public and notifies repo watchers, so it always waits for the user's OK.
        approvalWhen: () => true,
        requiredScopes: ["repo"],
        inputSchema: z.object({
          owner: z.string().describe("Repository owner"),
          repo: z.string().describe("Repository name"),
          title: z.string().describe("Issue title"),
          body: z.string().describe("Issue description / body markdown"),
          labels: z.array(z.string()).optional().describe("Issue labels"),
        }),
      },
      {
        key: "github.list_pull_requests",
        name: "List Pull Requests",
        description: "List pull requests in a repository with author, branch, review state, and diff status.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["repo"],
        inputSchema: z.object({
          owner: z.string().describe("Repository owner"),
          repo: z.string().describe("Repository name"),
          state: z.enum(["open", "closed", "all"]).default("open"),
          perPage: z.number().int().min(1).max(30).default(15),
        }),
      },
      {
        key: "github.list_commits",
        name: "List Commits",
        description: "List recent commits on a branch of a repository with SHA, author, date and message (max 30).",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["repo"],
        inputSchema: z.object({
          owner: z.string().describe("Repository owner"),
          repo: z.string().describe("Repository name"),
          branch: z.string().optional().describe("Branch, tag or SHA; defaults to the repository default branch"),
          perPage: z.number().int().min(1).max(30).default(10),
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
      const authHeader = this.getAuthHeader(context.credentials);
      const defaultHeaders = {
        Authorization: authHeader,
        Accept: "application/vnd.github+json",
        "User-Agent": "NEXUS-AIOS",
      };

      switch (toolKey) {
        case "github.list_repositories": {
          const perPage = Math.min(Number(input.perPage) || 20, 50);
          const url = `${GitHubConnector.BASE_URL}/user/repos?visibility=${input.visibility || "all"}&sort=${
            input.sort || "updated"
          }&per_page=${perPage}`;

          const res = await connectorFetch(url, { headers: defaultHeaders });
          if (!res.ok) {
            throw new ConnectorHttpError(res.status, "GITHUB_REPOS_FAILED", "Failed to list repositories.");
          }

          const repos = (await res.json()) as GitHubRepository[];
          const normalized = repos.map((r) => ({
            id: r.id,
            name: r.name,
            fullName: r.full_name,
            private: r.private,
            htmlUrl: r.html_url,
            description: r.description,
            defaultBranch: r.default_branch,
            updatedAt: r.updated_at,
            openIssuesCount: r.open_issues_count,
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { count: normalized.length, repositories: normalized },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "github.search_code": {
          const q = encodeURIComponent(typeof input.query === "string" ? input.query : "");
          const perPage = Math.min(Number(input.perPage) || 10, 30);
          const res = await connectorFetch(`${GitHubConnector.BASE_URL}/search/code?q=${q}&per_page=${perPage}`, {
            headers: defaultHeaders,
          });

          if (!res.ok) {
            throw new ConnectorHttpError(res.status, "GITHUB_SEARCH_FAILED", "Code search failed.");
          }

          const data = (await res.json()) as GitHubCodeSearch;
          const items = (data.items || []).map((i) => ({
            name: i.name,
            path: i.path,
            repository: i.repository?.full_name,
            htmlUrl: i.html_url,
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { totalCount: data.total_count, items },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "github.get_file": {
          let url = `${GitHubConnector.BASE_URL}/repos/${encodeURIComponent(String(input.owner ?? ""))}/${encodeURIComponent(String(input.repo ?? ""))}/contents/${String(input.path ?? "").replace(/^\/+/, "")}`;
          if (input.ref) url += `?ref=${encodeURIComponent(String(input.ref ?? ""))}`;

          const res = await connectorFetch(url, { headers: defaultHeaders });
          if (!res.ok) {
            throw new ConnectorHttpError(res.status, "NOT_FOUND", `File ${input.path} not found in ${input.owner}/${input.repo}.`);
          }

          const fileData = (await res.json()) as GitHubContent;
          let content = "";
          if (fileData.encoding === "base64" && fileData.content) {
            content = Buffer.from(fileData.content, "base64").toString("utf8");
          }

          const safeContent = content.slice(0, 25000); // Guard 25KB

          return {
            success: true,
            status: "SUCCESS",
            data: {
              name: fileData.name,
              path: fileData.path,
              size: fileData.size,
              htmlUrl: fileData.html_url,
              content: safeContent,
              isTruncated: content.length > 25000,
              isUntrustedExternalData: true,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "github.list_issues": {
          const perPage = Math.min(Number(input.perPage) || 15, 30);
          const url = `${GitHubConnector.BASE_URL}/repos/${encodeURIComponent(String(input.owner ?? ""))}/${encodeURIComponent(String(input.repo ?? ""))}/issues?state=${input.state || "open"}&per_page=${perPage}`;

          const res = await connectorFetch(url, { headers: defaultHeaders });
          if (!res.ok) {
            throw new ConnectorHttpError(res.status, "GITHUB_ISSUES_FAILED", "Failed to list issues.");
          }

          const issues = (await res.json()) as GitHubIssue[];
          const normalized = issues
            .filter((i) => !i.pull_request) // Issues only, not PRs
            .map((i) => ({
              number: i.number,
              title: i.title,
              state: i.state,
              author: i.user?.login,
              labels: (i.labels || []).map((label) => typeof label === "string" ? label : label.name),
              commentsCount: i.comments,
              createdAt: i.created_at,
              htmlUrl: i.html_url,
              isUntrustedExternalData: true,
            }));

          return {
            success: true,
            status: "SUCCESS",
            data: { count: normalized.length, issues: normalized },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "github.get_issue": {
          const url = `${GitHubConnector.BASE_URL}/repos/${encodeURIComponent(String(input.owner ?? ""))}/${encodeURIComponent(String(input.repo ?? ""))}/issues/${encodeURIComponent(String(input.issueNumber ?? ""))}`;

          const res = await connectorFetch(url, { headers: defaultHeaders });
          if (!res.ok) {
            throw new ConnectorHttpError(res.status, "NOT_FOUND", `Issue #${input.issueNumber} not found.`);
          }

          const issue = (await res.json()) as GitHubIssue;
          return {
            success: true,
            status: "SUCCESS",
            data: {
              number: issue.number,
              title: issue.title,
              body: (issue.body || "").slice(0, 10000),
              state: issue.state,
              author: issue.user?.login,
              labels: (issue.labels || []).map((label) => typeof label === "string" ? label : label.name),
              htmlUrl: issue.html_url,
              createdAt: issue.created_at,
              isUntrustedExternalData: true,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "github.create_issue": {
          if (!input.__nexus_approved) {
            return {
              success: false,
              status: "APPROVAL_REQUIRED",
              preparedPayload: {
                action: "CREATE_GITHUB_ISSUE",
                repo: `${input.owner}/${input.repo}`,
                title: input.title,
                body: input.body,
                labels: input.labels,
                connectionId: context.connectionId,
              },
              data: {
                message: `Ready to create issue in ${input.owner}/${input.repo}. Awaiting approval.`,
              },
              fetchedAt: new Date().toISOString(),
              isLive: true,
            };
          }

          const res = await connectorFetch(
            `${GitHubConnector.BASE_URL}/repos/${encodeURIComponent(String(input.owner ?? ""))}/${encodeURIComponent(String(input.repo ?? ""))}/issues`,
            {
              method: "POST",
              headers: defaultHeaders,
              body: JSON.stringify({
                title: input.title,
                body: input.body,
                labels: input.labels,
              }),
            }
          );

          if (!res.ok) {
            throw new ConnectorHttpError(res.status, "CREATE_ISSUE_FAILED", "Failed to create issue.");
          }

          const created = await confirmedReceipt(res, z.object({
            number: z.number().int().positive(), title: z.string().optional(), html_url: z.string().optional(),
          }), "GitHub");
          return {
            success: true,
            status: "SUCCESS",
            data: {
              number: created.number,
              title: created.title,
              htmlUrl: created.html_url,
              status: "CREATED",
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "github.list_commits": {
          const perPage = Math.min(Number(input.perPage) || 10, 30);
          const params = new URLSearchParams({ per_page: String(perPage) });
          if (input.branch) params.set("sha", String(input.branch));
          const url = `${GitHubConnector.BASE_URL}/repos/${encodeURIComponent(String(input.owner ?? ""))}/${encodeURIComponent(String(input.repo ?? ""))}/commits?${params.toString()}`;

          const res = await connectorFetch(url, { headers: defaultHeaders });
          if (!res.ok) {
            throw new ConnectorHttpError(res.status, "GITHUB_COMMITS_FAILED", "Failed to list commits.");
          }

          const commits = (await res.json()) as GitHubCommit[];
          const normalized = commits.map((c) => ({
            sha: c.sha,
            shortSha: typeof c.sha === "string" ? c.sha.slice(0, 7) : c.sha,
            message: c.commit?.message,
            author: c.commit?.author?.name,
            authorLogin: c.author?.login,
            date: c.commit?.author?.date,
            htmlUrl: c.html_url,
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { count: normalized.length, commits: normalized },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "github.list_pull_requests": {
          const perPage = Math.min(Number(input.perPage) || 15, 30);
          const url = `${GitHubConnector.BASE_URL}/repos/${encodeURIComponent(String(input.owner ?? ""))}/${encodeURIComponent(String(input.repo ?? ""))}/pulls?state=${input.state || "open"}&per_page=${perPage}`;

          const res = await connectorFetch(url, { headers: defaultHeaders });
          if (!res.ok) {
            throw new ConnectorHttpError(res.status, "GITHUB_PRS_FAILED", "Failed to list PRs.");
          }

          const prs = (await res.json()) as GitHubPullRequest[];
          const normalized = prs.map((p) => ({
            number: p.number,
            title: p.title,
            state: p.state,
            author: p.user?.login,
            sourceBranch: p.head?.ref,
            targetBranch: p.base?.ref,
            htmlUrl: p.html_url,
            draft: p.draft,
            createdAt: p.created_at,
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { count: normalized.length, pullRequests: normalized },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        default:
          return {
            success: false,
            status: "FAILED",
            error: { code: "UNKNOWN_TOOL", message: `Tool ${toolKey} not supported by GitHub connector.` },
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
          message: errorMessage(err, "GitHub error."),
          retryAfterMs: errorNumber(err, "retryAfterMs"),
        },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }
  }
}
