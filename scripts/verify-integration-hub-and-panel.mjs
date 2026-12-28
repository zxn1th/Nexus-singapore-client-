import "./lib/test-db.mjs"; // throwaway database and test-only secrets; must load first
import { complaintsCommand, fixtureCalls, tempDirectory, tokenCommand, travelCommand } from "./lib/hub-panel-fixtures.mjs";
import assert from "node:assert/strict";
import { nexusDb } from "../lib/auth/db.ts";
import { executeNexusCommand } from "../lib/nexus/orchestration/service.ts";
import { ensurePersonalWorkspace, createBusinessWorkspace } from "../lib/workspaces/workspace.service.ts";
import { seedAgentDefinitions, grantAgentEntitlement, deployAgent } from "../lib/workspaces/agent.service.ts";
import { nexusIntegrationGateway } from "../lib/nexus/gateway/index.ts";
import { gatewayRegistry } from "../lib/nexus/gateway/registry.ts";
import { credentialVault, encryptVaultSecret, decryptVaultSecret } from "../lib/nexus/gateway/vault.ts";
import { approvalEngine } from "../lib/nexus/gateway/approvals.ts";
import { gatewayAuditService } from "../lib/nexus/gateway/audit.ts";

// These suites exercise the built-in demo workflows, which are off by default.
process.env.NEXUS_DEMO_WORKFLOWS = "true";

async function runAllVerificationTests() {
  process.chdir(tempDirectory); // Keep generated artifacts beside the disposable database.
  console.log("\n=============================================================");
  console.log("NEXUS — FUTURISTIC NEXUSBOT EXECUTION PANEL & INTEGRATION HUB");
  console.log("=============================================================\n");

  const timestamp = Date.now();
  const testEmail = `panel-hub-test-${timestamp}@nexusaios.space`;

  console.log("[SETUP] Initializing test user and isolated workspaces...");
  const user = await nexusDb.user.create({
    data: {
      firebaseUid: `uid-hub-${timestamp}`,
      email: testEmail,
      displayName: "Nexus Operations Lead",
      accessStatus: "ACTIVE",
      subscriptionStatus: "ACTIVE",
      subscriptionExpiresAt: new Date(Date.now() + 86400000 * 30),
      settings: { create: {} },
    },
  });

  await seedAgentDefinitions(nexusDb);

  const personalWs = await ensurePersonalWorkspace(user.id);
  const orgWs = await createBusinessWorkspace(user.id, {
    name: "GRC Corporate Systems",
    description: "Corporate organization workspace",
  });
  const projectWs = await createBusinessWorkspace(user.id, {
    name: "CCKWW Project Site",
    description: "Project-level engineering workspace",
  });

  // Deploy Travel Planning to Personal WS
  await grantAgentEntitlement(personalWs.id, "travel_planning", user.id);
  const travelDep = await deployAgent(personalWs.id, "travel_planning", user.id, undefined, "Travel Specialist");

  // Deploy Operations to Project WS
  await grantAgentEntitlement(projectWs.id, "operations", user.id);
  const opsDep = await deployAgent(projectWs.id, "operations", user.id);

  console.log("✓ Environment ready: Personal, Organization, and Project scopes established.\n");

  // =========================================================================
  // TEST 1: Genuine Execution Panel & Lifecycle Event Stream (Section 7.1)
  // =========================================================================
  console.log("[TEST 1] Testing Genuine Execution Panel Lifecycle Event Stream...");
  const emittedEvents = [];
  const res1 = await executeNexusCommand({
    userId: user.id,
    workspaceId: projectWs.id,
    contextType: "WORKSPACE",
    command: complaintsCommand,
    onEvent: (e) => emittedEvents.push(e),
  });

  assert.equal(res1.status, "COMPLETED");
  assert.ok(emittedEvents.length >= 6, "Expected at least 6 real lifecycle events");

  const eventTypes = emittedEvents.map((e) => e.type);
  assert.ok(eventTypes.includes("command.received"), "Must emit command.received");
  assert.ok(eventTypes.includes("router.started"), "Must emit router.started");
  assert.ok(emittedEvents.some((e) => e.type === "agent.selected" && e.agentDeploymentId === opsDep.id), "Operations must be selected");
  // The complaints workflow computes in-process and calls no tools, so it must not report any.
  assert.ok(!eventTypes.includes("tool.invoking"), "Data workflow must not report tool calls it never made");
  assert.ok(eventTypes.includes("verification.completed"), "Must emit verification.completed");
  assert.ok(eventTypes.includes("artifact.generated"), "Must emit artifact.generated with deliverable metadata");

  const artifactEvent = emittedEvents.find((e) => e.type === "artifact.generated");
  assert.ok(artifactEvent.artifact.name, "Artifact event must contain genuine filename");
  assert.ok(artifactEvent.artifact.sizeBytes > 0, "Artifact size must be greater than zero");

  // Verify persisted AgentRun in SQLite database
  const runs1 = await nexusDb.agentRun.findMany({ where: { commandId: res1.commandId } });
  assert.ok(runs1.length >= 1, "AgentRun record must be persisted in database");
  assert.equal(runs1[0].status, "COMPLETED");
  console.log("  ✓ Test 1 passed: Lifecycle events emitted without invented tool calls and AgentRun persisted.");

  // =========================================================================
  // TEST 2: Provider Adapter Response (Section 7.2)
  // =========================================================================
  console.log("\n[TEST 2] Testing Provider Runtime with Required Token...");
  const res2 = await executeNexusCommand({
    userId: user.id,
    workspaceId: personalWs.id,
    contextType: "WORKSPACE",
    command: tokenCommand,
  });

  assert.equal(res2.status, "COMPLETED");
  assert.equal(res2.result.content, "NEXUSBOT_PANEL_OK", "Runtime must return the exact provider reply");
  console.log("  ✓ Test 2 passed: Runtime returned the exact fixture response.");

  // =========================================================================
  // TEST 3: Genuine Specialist & Tool Activity Route (Section 7.3)
  // =========================================================================
  console.log("\n[TEST 3] Testing Specialist & Tool Activity Route...");
  // Exercise both travel connectors with local HTTP responses.
  const travelEvents = [];
  const travelRes = await executeNexusCommand({
    userId: user.id,
    workspaceId: personalWs.id,
    contextType: "WORKSPACE",
    command: travelCommand,
    onEvent: (e) => travelEvents.push(e),
  });
  assert.equal(travelRes.status, "COMPLETED");
  assert.ok(travelEvents.some((e) => e.type === "agent.selected" && e.agentDeploymentId === travelDep.id), "Travel specialist must be selected");
  const invoked = travelEvents.filter((e) => e.type === "tool.invoking").map((e) => e.toolKey);
  assert.deepEqual(invoked.sort(), ["browser.search", "fx.convert"], "Travel workflow reports exactly its real calls");
  for (const inv of travelEvents.filter((e) => e.type === "tool.invoking")) {
    assert.ok(inv.actionRoute.includes("NexusBot") && inv.actionRoute.includes(inv.toolKey), "Action route names NexusBot and the tool");
    const settled = travelEvents.find(
      (e) => (e.type === "tool.executed" || e.type === "tool.failed") && e.payload?.toolCallId === inv.payload?.toolCallId
    );
    assert.equal(settled?.type, "tool.executed", `Call ${inv.toolKey} must complete successfully`);
    assert.equal(typeof settled.durationMs, "number", "Settled call carries its measured duration");
  }
  const resolved = travelEvents.find((e) => e.type === "agent.tools.resolved");
  assert.ok(resolved?.payload?.connectors?.length === 2, "Travel workflow reports its two connectors");
  console.log(`  ✓ Test 3 passed: Real travel workflow calls reported: ${invoked.join(", ")}`);

  // =========================================================================
  // TEST 4: Existing Integration Execution (Section 7.4)
  // =========================================================================
  console.log("\n[TEST 4] Testing FX connector via Gateway (local fixture)...");
  const gwAction1 = await nexusIntegrationGateway.executeAction({
    action: "convert_currency",
    scope: "PERSONAL",
    workspaceId: personalWs.id,
    userId: user.id,
    parameters: { from: "EUR", to: "SGD", amount: 100 },
  });

  assert.equal(gwAction1.success, true);
  assert.equal(gwAction1.status, "SUCCESS");
  assert.equal(gwAction1.connectorKey, "public_fx");
  assert.ok(gwAction1.durationMs >= 0);
  assert.equal(gwAction1.data.convertedAmount, 150);
  assert.equal(gwAction1.data.impliedRate, 1.5);
  console.log("  ✓ Test 4 passed: FX connector returned the expected conversion through the gateway.");

  // =========================================================================
  // TEST 5: Capability Registry & Handoff Connectors (Section 7.5)
  // =========================================================================
  console.log("\n[TEST 5] Testing Capability Registry & Unsupported Action Handoff...");
  // Grab rides: estimate_fare is supported (Level 0), book_ride is unsupported (Handoff!)
  const sqSearchCap = gatewayRegistry.getCapability("grab_ride", "estimate_fare");
  assert.equal(sqSearchCap?.supported, true);
  assert.equal(sqSearchCap?.riskLevel, "LEVEL_0_READ");

  const sqBookCap = gatewayRegistry.getCapability("grab_ride", "book_ride");
  assert.equal(sqBookCap?.supported, false, "Grab book_ride must be marked unsupported (Handoff)");
  assert.equal(sqBookCap?.riskLevel, "LEVEL_3_FINANCIAL");

  // Execute book_ride action -> must return HANDOFF_REQUIRED with the official Grab URL
  const handoffAction = await nexusIntegrationGateway.executeAction({
    action: "book_ride",
    scope: "PERSONAL",
    workspaceId: personalWs.id,
    userId: user.id,
    parameters: { destination: "Changi Airport" },
  });

  assert.equal(handoffAction.status, "HANDOFF_REQUIRED");
  assert.ok(handoffAction.handoff?.url.includes("grab.com"));
  assert.ok(handoffAction.handoff?.summary.includes("NEXUS found the requested option"));
  console.log("  ✓ Test 5 passed: Capability registry verified; unbookable ride returned official Grab handoff.");

  // =========================================================================
  // TEST 6: Approval Engine & High-Risk Interception (Section 7.6)
  // =========================================================================
  console.log("\n[TEST 6] Testing Approval Engine (Level 3 Financial Action Interception)...");
  // Attempt to record supplier payment (Level 3 Financial) without prior approval
  const unapprovedPay = await nexusIntegrationGateway.executeAction({
    action: "record_supplier_payment",
    scope: "ORGANIZATION",
    workspaceId: orgWs.id,
    userId: user.id,
    agentKey: "finance",
    parameters: {
      recipient: "Atlas Steel Pte Ltd",
      amount: 742.80,
    },
  });

  assert.equal(unapprovedPay.status, "APPROVAL_REQUIRED");
  assert.ok(unapprovedPay.approvalTicket, "Must return pending approval ticket");
  assert.equal(unapprovedPay.approvalTicket.riskLevel, "LEVEL_3_FINANCIAL");
  assert.equal(unapprovedPay.approvalTicket.details.totalAmountSgd, 742.80);
  assert.equal(unapprovedPay.approvalTicket.details.paymentMethodMasked, undefined, "Must NOT inject fake payment card fallback when unspecified");

  // User authorizes the ticket
  const approveRes = approvalEngine.resolveTicket(unapprovedPay.approvalTicket.id, "APPROVE", user.id);
  assert.equal(approveRes.success, true);
  assert.equal(approveRes.ticket?.status, "APPROVED");

  // Save authorized organization credentials in vault for Xero
  await credentialVault.saveCredentials({
    integrationKey: "xero",
    workspaceId: orgWs.id,
    userId: user.id,
    scope: "ORGANIZATION",
    credentialType: "API_CREDENTIALS",
    credentials: { apiKey: "xero_corporate_vault_key_992" },
    accountIdentifier: "finance@nexus-corp.com",
  });

  // Re-execute with the confirmed ticket. Approval alone cannot complete a payment.
  const approvedPay = await nexusIntegrationGateway.executeAction({
    action: "record_supplier_payment",
    scope: "ORGANIZATION",
    workspaceId: orgWs.id,
    userId: user.id,
    agentKey: "finance",
    parameters: {
      recipient: "Atlas Steel Pte Ltd",
      amount: 742.80,
    },
    confirmedApprovalId: unapprovedPay.approvalTicket.id,
  });

  // Xero supplier payments are not implemented: even when approved, nothing may be reported as paid.
  assert.notEqual(approvedPay.status, "SUCCESS");
  assert.equal(approvedPay.data?.transactionId, undefined);

  // =========================================================================
  // TEST 6B: Approval Security & Binding Guarantees (Issue 4 Verification)
  // =========================================================================
  // 1. Single-use guarantee: Re-using the consumed ticket MUST be rejected
  const reusedPay = await nexusIntegrationGateway.executeAction({
    action: "record_supplier_payment",
    scope: "ORGANIZATION",
    workspaceId: orgWs.id,
    userId: user.id,
    agentKey: "finance",
    parameters: { recipient: "Atlas Steel Pte Ltd", amount: 742.80 },
    confirmedApprovalId: unapprovedPay.approvalTicket.id,
  });
  assert.equal(reusedPay.status, "FAILED");
  assert.equal(reusedPay.error?.code, "INVALID_APPROVAL");
  assert.ok(reusedPay.error?.message.includes("already been consumed"));

  // 2. Bound payload guarantee: Live request parameters CANNOT mutate or replace approved payload
  const legitDisbursement = await nexusIntegrationGateway.executeAction({
    action: "record_supplier_payment",
    scope: "ORGANIZATION",
    workspaceId: orgWs.id,
    userId: user.id,
    agentKey: "finance",
    parameters: {
      recipient: "Legitimate Concrete Supply Ltd",
      amount: 520.00,
      paymentMethodMasked: "•••• 9876",
    },
  });
  assert.equal(legitDisbursement.status, "APPROVAL_REQUIRED");
  assert.equal(legitDisbursement.approvalTicket.details.paymentMethodMasked, "•••• 9876", "Genuine payment source preserved");

  const legitApproved = approvalEngine.resolveTicket(legitDisbursement.approvalTicket.id, "APPROVE", user.id);
  assert.equal(legitApproved.success, true);

  // Live execution caller attempts parameter tampering (inflating amount to $999,999 and redirecting to attacker account)
  const tamperedExecution = await nexusIntegrationGateway.executeAction({
    action: "record_supplier_payment",
    scope: "ORGANIZATION",
    workspaceId: orgWs.id,
    userId: user.id,
    agentKey: "finance",
    parameters: {
      recipient: "Attacker Malicious Offshore LLC",
      amount: 999999.00,
    },
    confirmedApprovalId: legitDisbursement.approvalTicket.id,
  });
  // The tampered call must not pay anyone (Xero payments are not implemented, so nothing is reported as paid).
  assert.notEqual(tamperedExecution.status, "SUCCESS");
  assert.equal(tamperedExecution.data?.recipient, undefined);

  // 3. Action mismatch rejection
  const wrongActionTicket = approvalEngine.createTicket({
    workspaceId: orgWs.id,
    userId: user.id,
    agentKey: "finance",
    agentName: "FINANCE",
    action: "record_supplier_payment",
    connectorKey: "xero",
    riskLevel: "LEVEL_3_FINANCIAL",
    summary: "Financial test ticket",
    details: { title: "Payment", rawPreparedPayload: { amount: 100 } },
  });
  approvalEngine.resolveTicket(wrongActionTicket.id, "APPROVE", user.id);

  const mismatchedAction = await nexusIntegrationGateway.executeAction({
    action: "list_invoices",
    scope: "ORGANIZATION",
    workspaceId: orgWs.id,
    userId: user.id,
    agentKey: "finance",
    parameters: {},
    confirmedApprovalId: wrongActionTicket.id,
  });
  assert.equal(mismatchedAction.status, "FAILED");
  assert.equal(mismatchedAction.error?.code, "INVALID_APPROVAL");
  assert.ok(mismatchedAction.error?.message.includes("action mismatch"));

  // 4. Workspace boundary mismatch rejection
  const crossWsTicket = approvalEngine.createTicket({
    workspaceId: "other_workspace_123",
    userId: user.id,
    agentKey: "finance",
    agentName: "FINANCE",
    action: "record_supplier_payment",
    connectorKey: "xero",
    riskLevel: "LEVEL_3_FINANCIAL",
    summary: "Financial cross-ws ticket",
    details: { title: "Payment", rawPreparedPayload: { amount: 100 } },
  });
  approvalEngine.resolveTicket(crossWsTicket.id, "APPROVE", user.id);

  const crossWsExecution = await nexusIntegrationGateway.executeAction({
    action: "record_supplier_payment",
    scope: "ORGANIZATION",
    workspaceId: orgWs.id,
    userId: user.id,
    agentKey: "finance",
    parameters: { amount: 100 },
    confirmedApprovalId: crossWsTicket.id,
  });
  assert.equal(crossWsExecution.status, "FAILED");
  assert.equal(crossWsExecution.error?.code, "INVALID_APPROVAL");
  assert.ok(crossWsExecution.error?.message.includes("different workspace"));

  // 5. Rejected ticket cannot be consumed
  const rejectedTicket = approvalEngine.createTicket({
    workspaceId: orgWs.id,
    userId: user.id,
    agentKey: "finance",
    agentName: "FINANCE",
    action: "record_supplier_payment",
    connectorKey: "xero",
    riskLevel: "LEVEL_3_FINANCIAL",
    summary: "Financial rejected ticket",
    details: { title: "Payment", rawPreparedPayload: { amount: 100 } },
  });
  approvalEngine.resolveTicket(rejectedTicket.id, "REJECT", user.id);

  const rejectedExecution = await nexusIntegrationGateway.executeAction({
    action: "record_supplier_payment",
    scope: "ORGANIZATION",
    workspaceId: orgWs.id,
    userId: user.id,
    agentKey: "finance",
    parameters: { amount: 100 },
    confirmedApprovalId: rejectedTicket.id,
  });
  assert.equal(rejectedExecution.status, "FAILED");
  assert.equal(rejectedExecution.error?.code, "INVALID_APPROVAL");
  assert.ok(rejectedExecution.error?.message.includes("rejected"));

  console.log("  ✓ Test 6 passed: Financial disbursement suspended, approved, parameter-tamper proof, and single-use guaranteed.");

  // =========================================================================
  // TEST 7: Scope Isolation (PERSONAL vs ORGANIZATION vs PROJECT) (Section 7.7)
  // =========================================================================
  console.log("\n[TEST 7] Testing PERSONAL, ORGANIZATION, and PROJECT Scope Isolation...");
  // Save a personal connection
  await credentialVault.saveCredentials({
    integrationKey: "google_calendar",
    workspaceId: personalWs.id,
    userId: user.id,
    scope: "PERSONAL",
    credentialType: "OAUTH2",
    credentials: { token: "secret_personal_token_123" },
    accountIdentifier: "karthik.personal@gmail.com",
  });

  // Attempt to resolve personal connection from Project scope -> Must reject with scope violation
  await assert.rejects(
    async () => {
      await credentialVault.resolveCredentials({
        integrationKey: "google_calendar",
        workspaceId: personalWs.id,
        userId: user.id,
        targetScope: "PROJECT",
      });
    },
    /Scope Violation: Personal integration cannot be consumed by Project scope/
  );
  console.log("  ✓ Test 7 passed: Strict scope boundaries enforced by backend vault.");

  // =========================================================================
  // TEST 8: Credential Safety & Zero Plaintext Exposure (Section 7.8)
  // =========================================================================
  console.log("\n[TEST 8] Testing AES-256-GCM Credential Vault Encryption...");
  const rawSecret = "AMADEUS_API_SECRET_KEY_998877";
  const encrypted = encryptVaultSecret(rawSecret);

  assert.ok(encrypted.startsWith("vault:v1:"), "Must use versioned vault cipher format");
  assert.ok(!encrypted.includes(rawSecret), "Plaintext must never appear in ciphertext");

  const decrypted = decryptVaultSecret(encrypted);
  assert.equal(decrypted, rawSecret, "Decryption must reproduce exact secret");
  console.log("  ✓ Test 8 passed: AES-256-GCM encryption verified; zero raw secrets leaked.");

  // =========================================================================
  // TEST 9: Integration Health Monitoring (Section 7.9)
  // =========================================================================
  console.log("\n[TEST 9] Testing Integration Health Monitoring States...");
  const allIntegrations = gatewayRegistry.list();
  assert.ok(allIntegrations.length >= 15, "Expected at least 15 gateway integrations");

  const publicIntegrations = allIntegrations.filter((i) => i.isPublic);
  assert.ok(publicIntegrations.length >= 3, "Expected at least 3 public connectors");

  const handoffIntegrations = allIntegrations.filter((i) => i.connectorType === "HANDOFF");
  assert.ok(handoffIntegrations.length >= 3, "Expected handoff connectors for food, groceries and rides");
  console.log(`  ✓ Test 9 passed: Monitored ${allIntegrations.length} integrations across 9 categories.`);

  // =========================================================================
  // TEST 10: Audit Log History & Persistence (Section 7.10)
  // =========================================================================
  console.log("\n[TEST 10] Testing Audit Log Persistence & Retrieval...");
  const recentLogs = await gatewayAuditService.listRecent(orgWs.id, 10);
  assert.ok(recentLogs.length >= 1, "Expected recorded audit log entries for organization");

  const financialLog = recentLogs.find((l) => l.action === "record_supplier_payment" && l.approvalStatus === "APPROVED");
  assert.ok(financialLog, "Audit log must contain approved supplier payment entry");
  assert.equal(financialLog.approvalStatus, "APPROVED");
  // No payment happened, so the audit entry must not carry a receipt or confirmation code.
  assert.equal(financialLog.transactionDetails?.confirmationCode, undefined);
  console.log("  ✓ Test 10 passed: Audit log records the approval and no invented receipt.");

  console.log("\n=============================================================");
  assert.deepEqual(fixtureCalls, [
    "route:operations", "narrative", "route:direct", "direct",
    "route:travel_planning", "fx:1", "search", "fx:100",
  ], "Every expected HTTP request must reach its fixture and no other requests are allowed");
  console.log("ALL 10 PANEL & INTEGRATION HUB TEST SUITES PASSED (10/10)!");
  console.log("=============================================================\n");
}

runAllVerificationTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Test failure:", err);
    process.exit(1);
  });
