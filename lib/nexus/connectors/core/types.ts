import { z } from "zod";
import type {
  ConnectorCategory,
  ConnectorAuthType,
  ConnectorStatus,
  ConnectionStatus,
} from "@prisma/client";

export type {
  ConnectorCategory,
  ConnectorAuthType,
  ConnectorStatus,
  ConnectionStatus,
};

export type ActionClass =
  | "READ_EXTERNAL"
  | "WRITE_EXTERNAL"
  | "SEND_EXTERNAL"
  | "DELETE_EXTERNAL"
  | "FINANCIAL_READ"
  | "FINANCIAL_WRITE"
  | "ACCOUNT_ADMIN";

export type RiskLevel = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export interface ConnectorToolDefinition<TInput = Record<string, unknown>, TOutput = unknown> {
  key: string; // e.g. "gmail.search_messages"
  name: string;
  description: string;
  actionClass: ActionClass;
  riskLevel: RiskLevel;
  requiredScopes: string[];
  /** This tool is only available to agents with an explicit connection grant. */
  requiresAgentGrant?: boolean;
  inputSchema: z.ZodType<TInput>;
  outputSchema?: z.ZodType<TOutput>;
  /** Extra per-call approval rule on top of the actionClass/riskLevel policy (e.g. only when attendees are invited). */
  approvalWhen?: (input: TInput) => boolean;
  /** Read-only preparation of the exact terms a person will be asked to approve. */
  /** Identifies a provider write across separate approvals. Only used once an approval is claimed. */
  executionKey?: (input: Record<string, unknown>) => string | undefined;
  prepareApproval?: (context: ConnectorExecutionContext, input: TInput) => Promise<{ input: TInput; summary: string }>;
}

export interface ConnectorExecutionContext {
  workspaceId: string;
  userId: string;
  agentDeploymentId?: string;
  commandId?: string;
  /** Present only after the connector service claims a durable approval. */
  approvedActionId?: string;
  connectionId: string;
  credentials: Record<string, unknown>; // Decrypted in-memory credentials
  config?: Record<string, unknown>;      // Non-secret connector configuration (e.g. tenantId, shopDomain)
}

export interface OAuthTokenResult {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
  tokenType?: string;
  scopes?: string[];
  accountIdentifier?: string; // e.g. "sales@acme.com"
  metadata?: Record<string, unknown>;
  /** Other refreshed secrets to store with the credentials (e.g. Instagram DM tokens). */
  extraCredentials?: Record<string, unknown>;
}

export interface ConnectorConnectionTestResult {
  success: boolean;
  status: ConnectionStatus;
  accountIdentifier?: string;
  latencyMs: number;
  error?: string;
  message?: string;
}

export interface ConnectorToolResult {
  success: boolean;
  data?: unknown;
  status?: "SUCCESS" | "APPROVAL_REQUIRED" | "FAILED";
  preparedPayload?: unknown; // Populated when high-risk action requires human approval
  error?: {
    code: string;
    message: string;
    recoverable?: boolean;
    retryAfterMs?: number;
  };
  fetchedAt: string;
  isLive: boolean;
}

/**
 * Normalized NEXUS Connector Adapter Contract.
 * Every built-in connector implements this interface.
 */
export interface NexusConnector {
  readonly key: string;
  readonly name: string;
  readonly category: ConnectorCategory;
  readonly authType: ConnectorAuthType;
  readonly status: ConnectorStatus;
  readonly description: string;
  readonly docsUrl?: string;
  readonly iconKey?: string;
  readonly supportsWebhooks?: boolean;

  getAuthorizationUrl?(params: {
    state: string;
    redirectUri: string;
    scopes?: string[];
  }): Promise<string>;

  handleOAuthCallback?(params: {
    code: string;
    redirectUri: string;
    state?: string;
  }): Promise<OAuthTokenResult>;

  refreshCredentials?(credentials: Record<string, unknown>): Promise<OAuthTokenResult>;

  testConnection(
    credentials: Record<string, unknown>,
    config?: Record<string, unknown>
  ): Promise<ConnectorConnectionTestResult>;

  listTools(): ConnectorToolDefinition[];

  executeTool(
    toolKey: string,
    context: ConnectorExecutionContext,
    input: Record<string, unknown>
  ): Promise<ConnectorToolResult>;

  /**
   * No-login connectors only: runs an action the user approved in NEXUS > Approvals. The action
   * was queued by one of this connector's own tools (PendingAction.connectionId = LOCAL_APPROVAL_CONNECTION).
   */
  executeApproved?(toolKey: string, context: ConnectorExecutionContext, input: Record<string, unknown>): Promise<ConnectorToolResult>;

  revokeAccess?(credentials: Record<string, unknown>): Promise<boolean>;
}

/** PendingAction.connectionId for actions queued by a no-login connector (there is no connection row). */
export const LOCAL_APPROVAL_CONNECTION = "nexus_local";
