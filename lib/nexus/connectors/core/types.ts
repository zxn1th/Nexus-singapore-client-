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

export interface ConnectorToolDefinition<TInput = any, TOutput = any> {
  key: string; // e.g. "gmail.search_messages"
  name: string;
  description: string;
  actionClass: ActionClass;
  riskLevel: RiskLevel;
  requiredScopes: string[];
  inputSchema: z.ZodType<TInput, any, any>;
  outputSchema?: z.ZodType<TOutput, any, any>;
  /** Extra per-call approval rule on top of the actionClass/riskLevel policy (e.g. only when attendees are invited). */
  approvalWhen?: (input: TInput) => boolean;
}

export interface ConnectorExecutionContext {
  workspaceId: string;
  userId: string;
  agentDeploymentId?: string;
  commandId?: string;
  connectionId: string;
  credentials: Record<string, any>; // Decrypted in-memory credentials
  config?: Record<string, any>;      // Non-secret connector configuration (e.g. tenantId, shopDomain)
}

export interface OAuthTokenResult {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
  tokenType?: string;
  scopes?: string[];
  accountIdentifier?: string; // e.g. "sales@acme.com"
  metadata?: Record<string, any>;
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

  refreshCredentials?(credentials: Record<string, any>): Promise<OAuthTokenResult>;

  testConnection(
    credentials: Record<string, any>,
    config?: Record<string, any>
  ): Promise<ConnectorConnectionTestResult>;

  listTools(): ConnectorToolDefinition[];

  executeTool(
    toolKey: string,
    context: ConnectorExecutionContext,
    input: Record<string, any>
  ): Promise<ConnectorToolResult>;

  /**
   * No-login connectors only: runs an action the user approved in NEXUS > Approvals. The action
   * was queued by one of this connector's own tools (PendingAction.connectionId = LOCAL_APPROVAL_CONNECTION).
   */
  executeApproved?(toolKey: string, context: ConnectorExecutionContext, input: Record<string, any>): Promise<ConnectorToolResult>;

  revokeAccess?(credentials: Record<string, any>): Promise<boolean>;
}

/** PendingAction.connectionId for actions queued by a no-login connector (there is no connection row). */
export const LOCAL_APPROVAL_CONNECTION = "nexus_local";
