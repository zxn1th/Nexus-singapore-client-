import { z } from "zod";

/**
 * NEXUS Integration Gateway & Hub Specification Types
 * Implements the 4 connector types, capability registry, universal actions,
 * approvals, credential vault, scope isolation, agent permissions, and audit log.
 */

// 1. Four Connector Types (Section 2 of Client Spec)
export type ConnectorType =
  | "OAUTH"               // Type A: User authorizes via OAuth2 flow (Google, Microsoft, Slack, GitHub)
  | "API_CREDENTIALS"    // Type B: API Key, Secret, Token stored server-side (Stripe, Twilio, SendGrid)
  | "ENTERPRISE"         // Type C: Company integrations (Autodesk, SharePoint, Procore, SAP, ERP, DMS)
  | "HANDOFF";           // Type D: Unsupported/unbookable official web handoff (Singapore Airlines book, Food, Mobility)

// 2. Integration Categories (Section 1 & 11 of Client Spec)
export type IntegrationCategory =
  | "PRODUCTIVITY"
  | "TRAVEL"
  | "FINANCE"
  | "COMMUNICATION"
  | "FOOD_LIFESTYLE"
  | "TRANSPORT"
  | "SHOPPING"
  | "CONSTRUCTION"
  | "DEVELOPER";

// 3. Three Scopes for Isolation (Section 7 of Client Spec)
export type IntegrationScope =
  | "PERSONAL"           // Karthik: Personal Google, Travel, Personal Finance, Calendar
  | "ORGANIZATION"       // GRC: Corporate systems, ERP, Shared services
  | "PROJECT";           // CCKWW: Project SharePoint, Autodesk, Project Email, Project DB

// 4. Four Approval Risk Levels (Section 5 of Client Spec)
export type ApprovalRiskLevel =
  | "LEVEL_0_READ"                 // Automatic execution (Search flights, check calendar, read weather)
  | "LEVEL_1_LOW_RISK_WRITE"       // Follow user/workspace policy (Create calendar event, save task)
  | "LEVEL_2_EXTERNAL_COMMUNICATION"// Require approval by default (Send email, WhatsApp, submit document)
  | "LEVEL_3_FINANCIAL";           // Always require explicit approval (Purchase, book, pay, transfer)

// 5. Connection Health States (Section 9 of Client Spec)
export type ConnectionHealthStatus =
  | "OPERATIONAL"
  | "RECONNECT_REQUIRED"
  | "SETUP_REQUIRED"
  | "UNAVAILABLE"
  | "TOKEN_EXPIRED"
  | "RATE_LIMITED"
  | "PERMISSION_REVOKED";

// 6. Capability Declaration (Section 3 of Client Spec)
export interface ConnectorCapability {
  action: string;                 // e.g. "search_flights", "view_fares", "book_flight", "read_events"
  displayName: string;
  description: string;
  supported: boolean;             // true if supported by official API; false if handoff required
  riskLevel: ApprovalRiskLevel;
  requiredScopes?: string[];
  handoffUrlTemplate?: string;    // Used when supported === false (e.g. "https://www.singaporeair.com")
  handoffLabel?: string;          // e.g. "Continue in Singapore Airlines"
  inputSchema?: Record<string, unknown>;
}

// 7. Gateway Integration Definition
export interface GatewayIntegration {
  key: string;                    // e.g. "google_calendar", "singapore_airlines", "autodesk", "grab"
  name: string;
  category: IntegrationCategory;
  connectorType: ConnectorType;
  description: string;
  iconKey: string;
  supportedScopes: IntegrationScope[];
  capabilities: ConnectorCapability[];
  usedByAgents: string[];         // Specialist agent keys permitted to invoke this integration
  docsUrl?: string;
  providerWebsite?: string;
  isPublic?: boolean;             // Free / zero-auth public data connectors (Weather, FX, Browser)
}

// 8. Credential Vault Record (Section 6 of Client Spec)
export interface VaultCredentialRecord {
  id: string;
  integrationId: string;
  organizationId?: string | null;
  workspaceId: string;
  userId: string;
  scope: IntegrationScope;
  credentialType: "OAUTH2" | "API_KEY" | "SERVICE_ACCOUNT" | "CUSTOM";
  encryptedCredentials: string;   // AES-256-GCM cipher envelope enc:v1:...
  tokenExpiry?: Date | null;
  refreshTokenEncrypted?: string | null;
  grantedScopes: string[];
  createdDate: Date;
  lastUsedDate?: Date | null;
  rotationStatus: "CURRENT" | "PENDING_ROTATION" | "EXPIRED" | "REVOKED";
  accountIdentifier?: string | null;
}

// 9. Universal Action Format (Section 4 of Client Spec)
export interface UniversalActionRequest<TParams = Record<string, unknown>> {
  action: string;                 // e.g. "search_flight", "read_calendar", "send_message", "book_hotel"
  scope: IntegrationScope;
  workspaceId: string;
  userId: string;
  agentKey?: string;
  parameters: TParams;
  confirmedApprovalId?: string;   // Required for Level 2 & Level 3 actions after user approves
}

export interface UniversalActionResult<TData = unknown> {
  success: boolean;
  action: string;
  connectorKey: string;
  status: "SUCCESS" | "APPROVAL_REQUIRED" | "HANDOFF_REQUIRED" | "PERMISSION_DENIED" | "FAILED";
  data?: TData;
  handoff?: {
    providerName: string;
    url: string;
    label: string;
    summary: string;
  };
  approvalTicket?: PendingApprovalTicket;
  error?: {
    code: string;
    message: string;
    sanitized: boolean;
  };
  durationMs: number;
  timestamp: string;
}

// 10. Pending Approval Ticket (Section 5 of Client Spec)
export interface PendingApprovalTicket {
  id: string;
  workspaceId: string;
  userId: string;
  agentKey: string;
  agentName: string;
  action: string;
  connectorKey: string;
  riskLevel: ApprovalRiskLevel;
  summary: string;
  details: {
    title: string;
    origin?: string;
    destination?: string;
    date?: string;
    passengers?: number;
    provider?: string;
    itemizedBreakdown?: Array<{ item: string; amountSgd: number }>;
    totalAmountSgd?: number;
    recipientMasked?: string;
    paymentMethodMasked?: string; // e.g. masked payment source identifier
    rawPreparedPayload?: Record<string, unknown>;
  };
  status: "PENDING" | "APPROVED" | "REJECTED" | "EXPIRED" | "CONSUMED";
  requestedAt: string;
  expiresAt: string;
  resolvedBy?: string | null;
  resolvedAt?: string | null;
  consumedAt?: string | null;
}

// 11. Audit Log Entry (Section 10 of Client Spec)
export interface GatewayAuditLogEntry {
  id: string;
  timestamp: string;
  agentKey: string;
  agentName: string;
  action: string;
  connectorKey: string;
  connectorName: string;
  userId: string;
  userName: string;
  workspaceId: string;
  scope: IntegrationScope;
  riskLevel: ApprovalRiskLevel;
  approvalStatus: "NOT_REQUIRED" | "APPROVED" | "REJECTED" | "BYPASSED_DENIED" | "DENIED";
  approvedBy?: string | null;
  /** Approval ticket or PendingAction id when the row came from an approval. */
  approvedActionId?: string | null;
  /** Shared by the rows of one command. */
  correlationId?: string | null;
  /** APPROVED / REJECTED rows are human decisions, not action outcomes. */
  resultStatus: "SUCCESS" | "HANDOFF" | "APPROVAL_REQUIRED" | "FAILED" | "PERMISSION_DENIED" | "APPROVED" | "REJECTED";
  resultSummary: string;
  errorCode?: string;
  errorMessage?: string;
  transactionDetails?: {
    amountSgd?: number;
    confirmationCode?: string;
    receiptRef?: string;
  };
  durationMs: number;
}
