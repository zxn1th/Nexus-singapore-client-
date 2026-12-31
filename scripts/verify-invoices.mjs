// Checks invoices with PayNow QR: the PayNow code (decoded back from the image), numbering,
// reminders, the Word file and the chat tools, on a throwaway database (no network).
// All businesses, people and numbers here are SYNTHETIC test data. Run: npm run test:invoices
import assert from "node:assert/strict";
import { migrateDatabase } from "./lib/migrate-db.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { inflateRawSync } from "node:zlib";
import { PNG } from "pngjs";
import jsQR from "jsqr";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-invoice-test-"));
const DB_URL = `file:${path.join(TMP, "test.db").replace(/\\/g, "/")}`;
migrateDatabase(DB_URL);
process.env.DATABASE_URL = DB_URL;
process.env.NEXUS_REEL_SCHEDULER = "off";
process.env.NEXUS_BRIEF_SCHEDULER = "off";

const { prisma } = await import("../lib/prisma.ts");
const pn = await import("../lib/nexus/invoices/paynow.ts");
const inv = await import("../lib/nexus/invoices/invoices.ts");
const exp = await import("../lib/nexus/invoices/export.ts");
const { PayNowInvoicesConnector } = await import("../lib/nexus/connectors/adapters/invoices/paynow-invoices.connector.ts");
const { connectorRegistry } = await import("../lib/nexus/connectors/registry.ts");
const { filterConnectorToolKeysForRole } = await import("../lib/nexus/connectors/agent-tool-access.ts");
const { collectSections } = await import("../lib/nexus/brief/sections.ts");

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

function decodeQr(png) {
  const img = PNG.sync.read(png);
  const code = jsQR(new Uint8ClampedArray(img.data), img.width, img.height);
  assert.ok(code, "the QR image can be read");
  return code.data;
}

/** Splits an EMV QR string into { id: value }. */
function tlv(text) {
  const out = {};
  for (let i = 0; i < text.length; ) {
    const id = text.slice(i, i + 2);
    const len = Number(text.slice(i + 2, i + 4));
    out[id] = text.slice(i + 4, i + 4 + len);
    i += 4 + len;
  }
  return out;
}

function unzip(buf) {
  const files = {};
  let at = 0;
  while (buf.readUInt32LE(at) === 0x04034b50) {
    const method = buf.readUInt16LE(at + 8);
    const size = buf.readUInt32LE(at + 18);
    const nameLen = buf.readUInt16LE(at + 26);
    const extraLen = buf.readUInt16LE(at + 28);
    const name = buf.toString("utf8", at + 30, at + 30 + nameLen);
    const start = at + 30 + nameLen + extraLen;
    const data = buf.subarray(start, start + size);
    files[name] = method === 8 ? inflateRawSync(data) : data;
    at = start + size;
  }
  return files;
}

const user = await prisma.user.create({ data: { firebaseUid: "fb_inv", email: "inv@nexus.test" } });
const ws = await prisma.workspace.create({ data: { name: "Demo Bakery", slug: "demo-bakery", type: "BUSINESS", ownerId: user.id } });
const other = await prisma.workspace.create({ data: { name: "Other", slug: "other-inv", type: "BUSINESS", ownerId: user.id } });
const NOW = new Date("2026-11-11T02:00:00Z"); // 11 Nov 2026, Singapore

try {
  await check("PayNow code: standard checksum, fields in the right places, readable as a QR", async () => {
    assert.equal(pn.crc16("123456789"), "29B1", "CRC-16/CCITT-FALSE test value");
    const payload = pn.payNowPayload({ proxyType: "UEN", proxyValue: "201234567a", merchantName: "Demo Bakery Pte Ltd", amount: 90, reference: "INV-0001", editable: false });
    assert.equal(pn.crc16(payload.slice(0, -4)), payload.slice(-4), "checksum covers everything before it");
    const top = tlv(payload);
    assert.equal(top["00"], "01");
    assert.equal(top["01"], "12", "dynamic code with an amount");
    assert.equal(top["53"], "702", "SGD");
    assert.equal(top["54"], "90.00");
    assert.equal(top["58"], "SG");
    assert.equal(top["59"], "Demo Bakery Pte Ltd");
    const acct = tlv(top["26"]);
    assert.deepEqual(acct, { "00": "SG.PAYNOW", "01": "2", "02": "201234567A", "03": "0" });
    assert.equal(tlv(top["62"])["01"], "INV-0001");
    assert.equal(decodeQr(await pn.payNowPng(payload)), payload, "the image decodes to exactly the same text");
    const mobile = tlv(tlv(pn.payNowPayload({ proxyType: "MOBILE", proxyValue: "9123 4567", merchantName: "Tan" }))["26"]);
    assert.equal(mobile["01"], "0");
    assert.equal(mobile["02"], "+6591234567");
    assert.equal(mobile["03"], "1", "no amount: the payer types it");
    assert.throws(() => pn.normaliseProxy("MOBILE", "6123 4567"), /8 digits starting with 8 or 9/);
    assert.throws(() => pn.normaliseProxy("UEN", "abc"), /9 or 10 letters/);
    assert.throws(() => pn.payNowPayload({ proxyType: "UEN", proxyValue: "201234567A", merchantName: "X", amount: 0 }), /more than \$0/);
  });

  await check("no invoice before PayNow details; numbers count up per workspace; totals add up", async () => {
    await assert.rejects(() => inv.createInvoice(ws.id, user.id, { customerName: "A", items: [{ description: "Cake", unitPrice: 10 }] }), /PayNow details first/);
    await assert.rejects(() => inv.saveInvoiceSettings(ws.id, { businessName: "Demo Bakery", proxyType: "MOBILE", proxyValue: "1234" }), /8 digits/);
    const s = await inv.saveInvoiceSettings(ws.id, { businessName: "Demo Bakery", proxyType: "MOBILE", proxyValue: "9123-4567" });
    assert.equal(s.proxyValue, "+6591234567");
    const a = await inv.createInvoice(ws.id, user.id, { customerName: "Tan Cafe", items: [{ description: "Chocolate cake", quantity: 2, unitPrice: 45 }, { description: "Delivery", unitPrice: 8.5 }], dueInDays: 7 }, NOW);
    assert.equal(a.number, "INV-0001");
    assert.equal(a.total, 98.5);
    assert.equal(a.issuedOn, "2026-11-11");
    assert.equal(a.dueOn, "2026-11-18");
    const b = await inv.createInvoice(ws.id, user.id, { customerName: "Lim Florist", items: [{ description: "Cupcakes", quantity: 12, unitPrice: 3.2 }], issuedOn: "2026-10-01", dueOn: "2026-10-15" }, NOW);
    assert.equal(b.number, "INV-0002");
    assert.equal(b.total, 38.4);
    await assert.rejects(() => inv.createInvoice(ws.id, user.id, { customerName: "X", items: [{ description: "Y", unitPrice: 1 }], issuedOn: "2026-11-11", dueOn: "2026-11-01" }), /on or after/);
    await assert.rejects(() => inv.createInvoice(ws.id, user.id, { customerName: "X", items: [{ description: "Y", unitPrice: 1 }], dueOn: "2026-02-30" }), /does not exist/);
    await inv.saveInvoiceSettings(other.id, { businessName: "Other", proxyType: "UEN", proxyValue: "53123456K" });
    assert.equal((await inv.createInvoice(other.id, user.id, { customerName: "Z", items: [{ description: "Y", unitPrice: 5 }] }, NOW)).number, "INV-0001", "each workspace counts on its own");
  });

  await check("invoices stay inside their workspace", async () => {
    const [mine] = await inv.findInvoices(ws.id, "INV-0001");
    assert.equal(await inv.getInvoice(other.id, mine.id), null);
    await assert.rejects(() => inv.setInvoiceStatus(other.id, mine.id, "PAID"), /can't find/);
    assert.equal(await inv.deleteInvoice(other.id, mine.id), false);
  });

  await check("where each invoice stands, and the morning brief lists overdue and due-soon ones", async () => {
    const list = await inv.listInvoices(ws.id);
    const today = inv.sgToday(NOW);
    const texts = Object.fromEntries(list.map((i) => [i.number, inv.dueText(i, today).text]));
    assert.equal(texts["INV-0001"], "Due 2026-11-18");
    assert.equal(texts["INV-0002"], "27 days overdue");
    const lines = await inv.invoiceBriefLines(ws.id, NOW);
    assert.deepEqual(lines, ["INV-0002 Lim Florist: S$38.40. 27 days overdue"]);
    const sections = await collectSections({ workspaceId: ws.id, userId: user.id, date: "2026-11-11", since: new Date(NOW.getTime() - 86400000), now: NOW, deps: { executeTool: async () => ({ success: false }), listDocuments: () => [] } });
    assert.equal(sections.find((s) => s.id === "invoices").items[0], "INV-0002 Lim Florist: S$38.40. 27 days overdue");
    const none = await prisma.workspace.create({ data: { name: "None", slug: "none-inv", type: "PERSONAL", ownerId: user.id } });
    const noSections = await collectSections({ workspaceId: none.id, userId: user.id, date: "2026-11-11", since: NOW, now: NOW, deps: { executeTool: async () => ({ success: false }), listDocuments: () => [] } });
    assert.equal(noSections.find((s) => s.id === "invoices"), undefined, "no invoices section until there is an invoice");
  });

  await check("Telegram reminders: due day, then 1, 7, 14, 30 days late; each once, and only after delivery", async () => {
    const first = await inv.pendingInvoiceReminder(ws.id, NOW);
    assert.match(first.text, /^Unpaid invoices\n• INV-0002 Lim Florist: \$38\.40, 27 days overdue$/);
    assert.ok(await inv.pendingInvoiceReminder(ws.id, NOW), "not marked until delivery is confirmed");
    await first.markSent();
    assert.equal(await inv.pendingInvoiceReminder(ws.id, NOW), null, "nothing new the same day");
    const late30 = await inv.pendingInvoiceReminder(ws.id, new Date("2026-11-14T02:00:00Z"));
    assert.match(late30.text, /30 days overdue/, "30-day stage");
    await late30.markSent();
    const dueDay = await inv.pendingInvoiceReminder(ws.id, new Date("2026-11-18T02:00:00Z"));
    assert.match(dueDay.text, /INV-0001 Tan Cafe: \$98\.50, due today/);
  });

  await check("marking paid stops reminders; the Word invoice has the QR for the exact amount", async () => {
    const [a] = await inv.findInvoices(ws.id, "1");
    assert.equal(a.number, "INV-0001", "found by number");
    const doc = await exp.invoiceDocx(a);
    assert.equal(doc.filename, "Invoice-INV-0001-Tan-Cafe.docx");
    const files = unzip(doc.body);
    const xml = files["word/document.xml"].toString("utf8");
    assert.ok(xml.includes("Chocolate cake") && xml.includes("$98.50") && xml.includes("Pay with PayNow"));
    assert.ok(xml.includes('r:embed="rIdImg1"'));
    assert.ok(files["word/_rels/document.xml.rels"].toString("utf8").includes("media/image1.png"));
    assert.ok(files["[Content_Types].xml"].toString("utf8").includes('Extension="png"'));
    const top = tlv(decodeQr(files["word/media/image1.png"]));
    assert.equal(top["54"], "98.50");
    assert.equal(tlv(top["62"])["01"], "INV-0001");
    assert.equal(tlv(top["26"])["02"], "+6591234567");
    assert.ok(xml.includes("+65 9123 4567"));
    assert.equal(await inv.deleteInvoice(ws.id, a.id), false, "unpaid invoices need an explicit cancellation before deletion");
    const paid = await inv.setInvoiceStatus(ws.id, a.id, "PAID", undefined, NOW);
    const replay = await inv.setInvoiceStatus(ws.id, a.id, "PAID", undefined, new Date("2026-11-19T02:00:00Z"));
    assert.equal(replay.paidOn, paid.paidOn, "replayed payment keeps its settlement date");
    assert.equal(paid.paidOn, "2026-11-11");
    assert.equal(await inv.pendingInvoiceReminder(ws.id, new Date("2026-11-18T02:00:00Z")), null);
    const paidDoc = unzip((await exp.invoiceDocx(paid)).body);
    assert.equal(paidDoc["word/media/image1.png"], undefined, "a paid invoice has no QR");
    assert.ok(paidDoc["word/document.xml"].toString("utf8").includes("Paid on"));
  });

  await check("chat tools: make, list who hasn't paid, mark paid; clear messages when something is missing", async () => {
    const c = new PayNowInvoicesConnector();
    assert.ok(connectorRegistry.list().some((x) => x.key === "paynow_invoices" && x.authType === "NO_AUTH"));
    const none = await prisma.workspace.create({ data: { name: "Fresh", slug: "fresh-inv", type: "PERSONAL", ownerId: user.id } });
    const noPayNow = await c.executeTool("invoice.create", { workspaceId: none.id, userId: user.id }, { customerName: "A", items: [{ description: "B", unitPrice: 1 }] });
    assert.equal(noPayNow.error.code, "NO_PAYNOW");
    const ctx = { workspaceId: ws.id, userId: user.id };
    const made = await c.executeTool("invoice.create", ctx, { customerName: "Tan Bakery", items: [{ description: "Cakes", quantity: 2, unitPrice: 45 }], dueInDays: 7 });
    assert.equal(made.success, true);
    assert.equal(made.data.number, "INV-0003");
    assert.equal(made.data.total, "$90.00");
    assert.match(made.data.message, /has not sent it to the customer/);
    const unpaid = await c.executeTool("invoice.unpaid", ctx, {});
    assert.equal(unpaid.data.count, 2);
    assert.equal(unpaid.data.totalOwed, "$128.40");
    const paid = await c.executeTool("invoice.mark_paid", ctx, { invoice: "Lim Florist" });
    assert.match(paid.data.message, /INV-0002 marked as paid/);
    const missing = await c.executeTool("invoice.cancel", ctx, { invoice: "Nobody" });
    assert.equal(missing.error.code, "NOT_FOUND");
    const bad = await c.executeTool("invoice.create", ctx, { customerName: "X", items: [] });
    assert.equal(bad.error.code, "INVALID_INPUT");
    assert.deepEqual(filterConnectorToolKeysForRole("finance", ["invoice.create", "safety.ra_create"]), ["invoice.create"]);
    assert.deepEqual(filterConnectorToolKeysForRole("travel_planning", ["invoice.create"]), []);
  });

  await check("per-line half-up cents agree with the persisted total, Word lines and decoded QR", async () => {
    assert.equal(inv.invoiceTotal([{ quantity: 1.005, unitPrice: 1 }]), 1.01);
    assert.equal(inv.invoiceTotal([{ quantity: 0.1, unitPrice: 10.05 }]), 1.01);
    assert.equal(inv.invoiceTotal([{ quantity: 5e-7, unitPrice: 10000 }]), 0.01);
    const items = Array.from({ length: 3 }, (_, i) => ({ description: "Item " + i, quantity: 0.333, unitPrice: 1 }));
    const invoice = await inv.createInvoice(ws.id, user.id, { customerName: "Sample Cafe", items }, NOW);
    assert.equal(invoice.total, 0.99);
    const saved = await inv.getInvoice(ws.id, invoice.id);
    const files = unzip((await exp.invoiceDocx(saved)).body);
    const xml = files["word/document.xml"].toString("utf8");
    assert.equal(xml.split("$0.33").length - 1, 3);
    assert.ok(xml.includes("$0.99"));
    assert.equal(tlv(decodeQr(files["word/media/image1.png"]))["54"], "0.99");
    const legacy = unzip((await exp.invoiceDocx({ ...saved, total: 1 })).body);
    assert.ok(legacy["word/document.xml"].toString("utf8").includes("Rounding adjustment"));
    assert.equal(tlv(decodeQr(legacy["word/media/image1.png"]))["54"], "1.00");
  });

  await check("changed settings never redirect existing Word, QR, phone or payment reminder destinations", async () => {
    const { handleInvoice } = await import("../lib/nexus/app-chat/business.ts");
    const { owingCustomers, reminderDraft } = await import("../lib/nexus/money/chaser-rules.ts");
    const [invoice] = await inv.findInvoices(ws.id, "Sample Cafe");
    const payload = exp.invoicePayload(invoice);
    const settings = await inv.saveInvoiceSettings(ws.id, { businessName: "New Bakery", proxyType: "UEN", proxyValue: "201234567A" });
    const reloaded = await inv.getInvoice(ws.id, invoice.id);
    assert.equal(exp.invoicePayload(reloaded), payload);
    const files = unzip((await exp.invoiceDocx(reloaded)).body);
    assert.equal(decodeQr(files["word/media/image1.png"]), payload);
    assert.ok(files["word/document.xml"].toString("utf8").includes("Demo Bakery"));
    const [phone] = await handleInvoice({ workspaceId: ws.id }, invoice.id);
    assert.match(phone.item.payTo, /Demo Bakery/);
    assert.equal(decodeQr(Buffer.from(phone.item.qrPng, "base64")), payload);
    const [original] = owingCustomers([reloaded], "2027-01-01");
    assert.match(reminderDraft(original, settings).body, /Demo Bakery/);
    const next = await inv.createInvoice(ws.id, user.id, { customerName: "Sample Cafe", items: invoice.items }, NOW);
    assert.equal(tlv(tlv(exp.invoicePayload(next))["26"])["02"], settings.proxyValue);
    const [mixed] = owingCustomers([reloaded, next], "2027-01-01");
    const draft = reminderDraft(mixed, settings);
    assert.match(draft.body, /each original invoice/);
    assert.ok(!draft.body.includes(settings.proxyValue));
    assert.throws(() => exp.invoicePayload({ ...next, payee: null }), /no saved/);
  });

  await check("over 500 newer paid invoices cannot hide an older unpaid invoice or change totals", async () => {
    const [old] = await inv.listInvoices(other.id);
    await prisma.invoice.createMany({ data: Array.from({ length: 501 }, (_, i) => ({
      workspaceId: other.id, number: "PAID-" + i, status: "PAID", customerName: "Fixture",
      issuedOn: old.issuedOn, dueOn: old.dueOn, createdAt: new Date(Date.now() + 10000),
      itemsJson: JSON.stringify(old.items), total: 5, payeeJson: JSON.stringify(old.payee),
    })) });
    const first = await inv.invoicePage(other.id, "ALL", 1, "2027-01-01");
    assert.equal(first.pages, 11);
    assert.equal(first.invoices.length, 50);
    assert.ok(first.invoices.every((i) => i.status === "PAID"));
    assert.deepEqual(first.summary, { unpaidCount: 1, overdueCount: 1, owed: 5 });
    const last = await inv.invoicePage(other.id, "ALL", 500, "2027-01-01");
    assert.equal(last.page, first.pages);
    assert.equal(last.invoices.at(-1).id, old.id);
    const unpaid = await inv.invoicePage(other.id, "UNPAID", 1, "2027-01-01");
    assert.equal(unpaid.pages, 1);
    assert.equal(unpaid.invoices[0].id, old.id);
    assert.deepEqual(unpaid.summary, first.summary);
  });

  await check("older reminders cannot hide a later due date or overwrite newer delivery stages", async () => {
    const [target] = await inv.listInvoices(other.id, { status: "UNPAID" });
    await prisma.invoice.updateMany({
      where: { workspaceId: other.id, status: "PAID" },
      data: { status: "UNPAID", dueOn: "2026-01-01", remindedStages: "0,1,7,14,30" },
    });
    const due = await inv.pendingInvoiceReminder(other.id, new Date(target.dueOn + "T01:00:00Z"));
    assert.ok(due.text.includes(target.number));
    const later = await inv.pendingInvoiceReminder(other.id, new Date("2027-01-01T01:00:00Z"));
    await later.markSent();
    await due.markSent();
    assert.equal(await inv.pendingInvoiceReminder(other.id, new Date("2027-01-01T01:00:00Z")), null);
  });
} finally {
  await prisma.$disconnect();
  try {
    fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    // Windows may hold the database file briefly.
  }
}

console.log(`\n${passed} checks passed`);
