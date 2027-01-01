// Exercise real connector service and pending approvals. Every Xero response is synthetic.
import "./lib/test-db.mjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const migration = new DatabaseSync(":memory:");
try {
  migration.exec(`
    CREATE TABLE "PendingAction" ("connectorKey" TEXT, "toolKey" TEXT, "status" TEXT, "errorMessage" TEXT);
    INSERT INTO "PendingAction" VALUES ('xero', 'record_supplier_payment', 'PENDING', NULL),
      ('xero', 'record_supplier_payment', 'APPROVED', NULL),
      ('xero', 'record_supplier_payment', 'EXECUTED', NULL),
      ('other', 'send', 'PENDING', NULL);
  `);
  migration.exec(readFileSync(new URL("../prisma/migrations/20270101200000_pending_action_execution_key/migration.sql", import.meta.url), "utf8"));
  assert.deepEqual(migration.prepare('SELECT status FROM "PendingAction" ORDER BY rowid').all().map(row => row.status),
    ["EXPIRED", "EXPIRED", "EXECUTED", "PENDING"]);
} finally {
  migration.close();
}

const { prisma } = await import("../lib/prisma.ts");
const { connectorRegistry } = await import("../lib/nexus/connectors/registry.ts");
const { connectorService } = await import("../lib/nexus/connectors/service.ts");
const { pendingActions } = await import("../lib/nexus/connectors/pending-actions.ts");
const owner = "xero-fixture-owner";
const [tenantId, invoiceId, accountId, contactId, paymentId] = Array.from({ length: 5 }, () => randomUUID());
const toolKey = "record_supplier_payment";
const terms = { invoiceId, accountId, amount: 742.8, date: "2026-12-24", reference: "BANK-123" };
const bill = {
  InvoiceID: invoiceId, InvoiceNumber: "BILL-100", Type: "ACCPAY", Status: "AUTHORISED",
  Contact: { ContactID: contactId, Name: "Synthetic Supplier" }, CurrencyCode: "SGD", AmountDue: 900,
};
const account = { AccountID: accountId, Name: "SGD Operating", Type: "BANK", Status: "ACTIVE", CurrencyCode: "SGD" };
const writes = [];
let responseMode = "confirmed";
const fetchOriginal = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(input);
  assert.equal(url.origin, "https://api.xero.com");
  const headers = new Headers(init.headers);
  assert.equal(headers.get("xero-tenant-id"), tenantId);
  assert.equal(headers.get("authorization"), "Bearer fixture-token");
  if (url.pathname.endsWith(`/Invoices/${invoiceId}`)) return Response.json({ Invoices: [bill] });
  if (url.pathname.endsWith(`/Accounts/${accountId}`)) return Response.json({ Accounts: [account] });
  assert.equal(url.pathname, "/api.xro/2.0/Payments");
  assert.equal(init.method, "PUT");
  assert.equal(headers.get("content-type"), "application/json");
  const body = JSON.parse(init.body);
  writes.push({ body, idempotencyKey: headers.get("idempotency-key") });
  if (responseMode === "offline") throw new TypeError("Synthetic lost response");
  if (responseMode === "rejected") return Response.json({}, { status: 400 });
  if (responseMode === "missing") return Response.json({ Payments: [] });
  return Response.json({ Payments: [{
    PaymentID: paymentId, Invoice: body.Invoice, Account: body.Account, Status: "AUTHORISED",
    Date: responseMode === "wrongDate" ? "2026-12-25" : `/Date(${Date.parse(body.Date)}+0000)/`,
    Reference: responseMode === "wrongReference" ? "OTHER" : body.Reference,
    Amount: responseMode === "wrong" ? body.Amount + 1 : body.Amount,
  }] });
};

try {
  await prisma.user.create({ data: { id: owner, firebaseUid: owner, email: owner + "@example.test" } });
  const { id: workspaceId } = await prisma.workspace.create({
    data: { name: "Xero fixture", slug: "xero-fixture", type: "BUSINESS", ownerId: owner },
  });
  await connectorRegistry.ensureDefinitions();
  const connection = await connectorService.saveConnection({
    workspaceId, connectorKey: "xero", displayName: "Xero fixture", connectedByUserId: owner,
    credentials: { accessToken: "fixture-token" }, metadata: { tenantId },
    expiresAt: new Date(Date.now() + 3600000),
  });
  const actor = { workspaceId, userId: owner };
  const execute = input => connectorService.executeTool({ ...actor, connectionId: connection.id, toolKey, input });
  const approve = id => pendingActions.approveAndExecute({ ...actor, id });
  assert.equal((await execute({ recipient: "Synthetic Supplier", amount: 100 })).status, "FAILED");
  assert.equal((await execute({ ...terms, amount: 1.001 })).status, "FAILED");
  assert.equal((await execute({ ...terms, amount: 1000 })).status, "FAILED");
  bill.Type = "ACCREC";
  assert.equal((await execute(terms)).status, "FAILED");
  bill.Type = "ACCPAY";
  account.CurrencyCode = "USD";
  assert.equal((await execute(terms)).status, "FAILED");
  account.CurrencyCode = "SGD";
  assert.equal(writes.length, 0);

  const request = async (input = terms) => {
    const result = await execute(input);
    assert.equal(result.status, "APPROVAL_REQUIRED");
    return result.data.pendingActionId;
  };
  const id = await request({ ...terms, __nexus_approved: true, terms: { tenantId: randomUUID() } });
  const queued = await prisma.pendingAction.findUniqueOrThrow({ where: { id } });
  assert.match(queued.summary, /SGD 742.80.*Synthetic Supplier.*BILL-100.*SGD Operating.*BANK-123/);
  assert.equal(JSON.parse(queued.inputJson).terms.tenantId, tenantId);
  assert.equal(writes.length, 0);
  const attempts = await Promise.allSettled([approve(id), approve(id)]);
  const completed = attempts.find(attempt => attempt.status === "fulfilled")?.value;
  assert.equal(completed?.status, "EXECUTED");
  assert.equal(attempts.find(attempt => attempt.status === "rejected")?.reason.statusCode, 409);
  assert.equal(completed.result.paymentId, paymentId);
  assert.deepEqual(writes, [{
    idempotencyKey: "nexus-" + id,
    body: { Invoice: { InvoiceID: invoiceId }, Account: { AccountID: accountId }, Amount: 742.8, Date: terms.date, Reference: terms.reference },
  }]);

  const duplicate = await approve(await request({ ...terms, reference: "bank-123" }));
  assert.equal(duplicate.status, "FAILED");
  assert.match(duplicate.errorMessage, /already recorded or attempted/);
  assert.equal(writes.length, 1);

  const twinInput = { ...terms, reference: "BANK-RACE" };
  const [first, second] = await Promise.all([request(twinInput), request(twinInput)]);
  const twinResults = await Promise.all([approve(first), approve(second)]);
  assert.deepEqual(twinResults.map(result => result.status).sort(), ["EXECUTED", "FAILED"]);
  assert.equal(writes.length, 2);

  const stale = await request({ ...terms, reference: "BANK-STALE" });
  bill.AmountDue = 800;
  assert.equal((await approve(stale)).status, "FAILED");
  assert.equal(writes.length, 2);

  for (const [mode, expected] of [["missing", "REVIEW_REQUIRED"], ["wrong", "REVIEW_REQUIRED"],
    ["wrongDate", "REVIEW_REQUIRED"], ["wrongReference", "REVIEW_REQUIRED"],
    ["offline", "REVIEW_REQUIRED"], ["rejected", "FAILED"]]) {
    responseMode = mode;
    const pending = await request({ ...terms, reference: "BANK-" + mode });
    const before = writes.length;
    const outcome = await approve(pending);
    assert.equal(outcome.status, expected);
    assert.equal(writes.length, before + 1);
    assert.equal(outcome.result?.paymentId, undefined);
  }
  const blocked = await approve(await request({ ...terms, reference: "BANK-offline" }));
  assert.match(blocked.errorMessage, /already recorded or attempted/);
  const unresolved = await prisma.pendingAction.findFirstOrThrow({
    where: { workspaceId, status: "REVIEW_REQUIRED", inputJson: { contains: "BANK-offline" } },
  });
  await pendingActions.reconcile({ ...actor, id: unresolved.id, outcome: "FAILED" });
  responseMode = "confirmed";
  assert.equal((await approve(await request({ ...terms, reference: "BANK-offline" }))).status, "EXECUTED");
  console.log("PASS Xero bill and account verification, exact approval, single execution, stale terms, provider receipt, and reconciliation");
} finally {
  globalThis.fetch = fetchOriginal;
  await prisma.$disconnect();
}
