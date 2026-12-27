import crypto from "node:crypto";
import { PendingApprovalTicket, ApprovalRiskLevel } from "./types";

/**
 * NEXUS Approval Engine (Section 5 of Client Spec)
 * Enforces Level 0 to Level 3 approval governance.
 * Suspends high-impact/financial actions until explicit user decision.
 */

// In-memory pending approvals store with persistent audit integration.
// Not the approval system users see: its HTTP routes are retired (410) because these tickets
// are lost on restart. Real approvals are persisted PendingActions
// (lib/nexus/connectors/pending-actions.ts, /api/workspaces/:id/approvals).
const PENDING_TICKETS = new Map<string, PendingApprovalTicket>();

export class ApprovalEngine {
  /**
   * Determine whether an action requires explicit human approval
   */
  requiresApproval(riskLevel: ApprovalRiskLevel, customPolicy?: { allowLowRiskWrite?: boolean }): boolean {
    switch (riskLevel) {
      case "LEVEL_0_READ":
        return false;
      case "LEVEL_1_LOW_RISK_WRITE":
        return customPolicy?.allowLowRiskWrite === false; // Usually false unless strict policy
      case "LEVEL_2_EXTERNAL_COMMUNICATION":
        return true; // Default requires approval
      case "LEVEL_3_FINANCIAL":
        return true; // Strictly ALWAYS requires human approval
    }
  }

  /**
   * Create a pending approval ticket and suspend action execution
   */
  createTicket(params: {
    workspaceId: string;
    userId: string;
    agentKey: string;
    agentName: string;
    action: string;
    connectorKey: string;
    riskLevel: ApprovalRiskLevel;
    summary: string;
    details: PendingApprovalTicket["details"];
  }): PendingApprovalTicket {
    const id = `appr_${crypto.randomBytes(8).toString("hex")}`;
    const now = new Date();
    const expires = new Date(now.getTime() + 15 * 60 * 1000); // 15 min expiration

    const ticket: PendingApprovalTicket = {
      id,
      workspaceId: params.workspaceId,
      userId: params.userId,
      agentKey: params.agentKey,
      agentName: params.agentName,
      action: params.action,
      connectorKey: params.connectorKey,
      riskLevel: params.riskLevel,
      summary: params.summary,
      details: params.details,
      status: "PENDING",
      requestedAt: now.toISOString(),
      expiresAt: expires.toISOString(),
    };

    PENDING_TICKETS.set(id, ticket);
    return ticket;
  }

  getTicket(ticketId: string): PendingApprovalTicket | undefined {
    const ticket = PENDING_TICKETS.get(ticketId);
    if (!ticket) return undefined;

    // Check expiration
    if (new Date() > new Date(ticket.expiresAt) && ticket.status === "PENDING") {
      ticket.status = "EXPIRED";
    }
    return ticket;
  }

  listPending(workspaceId: string): PendingApprovalTicket[] {
    const list: PendingApprovalTicket[] = [];
    const now = new Date();
    for (const ticket of PENDING_TICKETS.values()) {
      if (ticket.workspaceId === workspaceId && ticket.status === "PENDING") {
        if (now > new Date(ticket.expiresAt)) {
          ticket.status = "EXPIRED";
        } else {
          list.push(ticket);
        }
      }
    }
    return list;
  }

  /**
   * User approves or rejects a pending ticket
   */
  resolveTicket(
    ticketId: string,
    decision: "APPROVE" | "REJECT",
    userId: string
  ): { success: boolean; ticket?: PendingApprovalTicket; error?: string } {
    const ticket = this.getTicket(ticketId);
    if (!ticket) {
      return { success: false, error: "Approval ticket not found" };
    }

    if (ticket.status !== "PENDING") {
      return { success: false, error: `Ticket already ${ticket.status.toLowerCase()}` };
    }

    ticket.status = decision === "APPROVE" ? "APPROVED" : "REJECTED";
    ticket.resolvedBy = userId;
    ticket.resolvedAt = new Date().toISOString();
    PENDING_TICKETS.set(ticketId, ticket);

    return { success: true, ticket };
  }

  /**
   * Consumes an approved ticket for execution. Enforces single-use semantics
   * and verifies binding to workspace, user, action, connector, and non-expired state.
   */
  consumeTicket(
    ticketId: string,
    expectedWorkspaceId: string,
    expectedUserId: string,
    expectedAction?: string,
    expectedConnectorKey?: string
  ): { success: boolean; ticket?: PendingApprovalTicket; error?: string } {
    const ticket = this.getTicket(ticketId);
    if (!ticket) {
      return { success: false, error: "Approval ticket not found" };
    }

    if (ticket.status === "CONSUMED") {
      return { success: false, error: "Approval ticket has already been consumed and cannot be reused." };
    }

    if (ticket.status === "REJECTED") {
      return { success: false, error: "Approval ticket was rejected and cannot be executed." };
    }

    if (ticket.status === "EXPIRED" || new Date() > new Date(ticket.expiresAt)) {
      ticket.status = "EXPIRED";
      PENDING_TICKETS.set(ticketId, ticket);
      return { success: false, error: "Approval ticket has expired." };
    }

    if (ticket.status !== "APPROVED") {
      return { success: false, error: `Approval ticket cannot be consumed because its status is ${ticket.status}.` };
    }

    if (ticket.workspaceId !== expectedWorkspaceId) {
      return { success: false, error: "Approval ticket is bound to a different workspace." };
    }

    if (ticket.userId !== expectedUserId) {
      return { success: false, error: "Approval ticket is bound to a different user." };
    }

    if (expectedAction && ticket.action !== expectedAction) {
      return {
        success: false,
        error: `Approval ticket action mismatch: ticket was approved for '${ticket.action}', but execution requested '${expectedAction}'.`,
      };
    }

    if (expectedConnectorKey && ticket.connectorKey !== expectedConnectorKey) {
      return {
        success: false,
        error: `Approval ticket connector mismatch: ticket was approved for connector '${ticket.connectorKey}', but execution requested '${expectedConnectorKey}'.`,
      };
    }

    // Atomically mark ticket as CONSUMED for single-use guarantee
    ticket.status = "CONSUMED";
    ticket.consumedAt = new Date().toISOString();
    PENDING_TICKETS.set(ticketId, ticket);

    return { success: true, ticket };
  }
}

export const approvalEngine = new ApprovalEngine();
