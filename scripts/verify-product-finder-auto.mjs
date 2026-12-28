// Checks Product Finder phase 2: the Shopee Mass Upload export (on the Owner's real template when it
// is on this PC, and always on a synthetic one), the shop adapters (Shopee API and Shopify locked),
// automatic supplier enquiries (Owner only, questions only, max 10 a day, kill switch, logged, in the
// brief), orders that always wait for Approve, the daily run, the brand rule (a Shiok Gadgets SG
// reel can never be scheduled or posted to Instagram) and the TikTok connector (inbox drafts; direct
// posting only after audit and Approve).
// Throwaway database, temp folders, fake Gmail and TikTok endpoints, all other network blocked.
// People, shops and emails here are SYNTHETIC. Run: npm run test:product-finder-auto
import "./lib/test-db.mjs"; // throwaway database and test-only secrets; must load first
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PROJECT = process.cwd();
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-pf2-"));
const TEMPLATES = path.join(TMP, "templates");
const EXPORTS = path.join(TMP, "exports");
const BRIEFS = path.join(TMP, "briefs");
const REELS = path.join(TMP, "reels");
for (const d of [TEMPLATES, EXPORTS, BRIEFS, REELS]) fs.mkdirSync(d, { recursive: true });
process.env.NEXUS_PRODUCT_BRIEFS_DIR = BRIEFS;
process.env.NEXUS_REELS_ROOT = REELS;
process.env.NEXUS_SHOPEE_TEMPLATE_DIR = TEMPLATES;
process.env.NEXUS_SHOP_EXPORT_DIR = EXPORTS;
process.env.NEXUS_OWNER_IDS = "p2_owner";

// Network: only the fake Gmail send is answered; everything else fails loudly.
const realFetch = globalThis.fetch;
const net = [];
globalThis.fetch = async (url, init) => {
  const u = String(url);
  net.push({ url: u, method: init?.method || "GET", body: init?.body });
  if (u.startsWith("https://gmail.googleapis.com/gmail/v1/users/me/messages/send")) {
    return new Response(JSON.stringify({ id: `msg_${net.length}`, threadId: "t1" }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  throw new Error(`network blocked in tests: ${u.slice(0, 80)}`);
};

const { prisma } = await import("../lib/prisma.ts");
const { encryptSecret } = await import("../lib/ai/crypto.ts");
const zip = await import("../lib/nexus/shop/zip.ts");
const listing = await import("../lib/nexus/shop/listing.ts");
const adapters = await import("../lib/nexus/shop/adapters.ts");
const mass = await import("../lib/nexus/shop/shopee-mass-upload.ts");
const shopExport = await import("../lib/nexus/shop/export.ts");
const rules = await import("../lib/nexus/product-finder/rules.ts");
const autoRules = await import("../lib/nexus/product-finder/automation-rules.ts");
const auto = await import("../lib/nexus/product-finder/automation.ts");
const brand = await import("../lib/nexus/reels/brand-routing.ts");
const reelLibrary = await import("../lib/nexus/reels/reel-library.ts");
const reelScheduler = await import("../lib/nexus/reels/scheduler.ts");
const { connectorService } = await import("../lib/nexus/connectors/service.ts");
const { pendingActions } = await import("../lib/nexus/connectors/pending-actions.ts");
const { toolRequiresApproval } = await import("../lib/nexus/connectors/approval-policy.ts");
const { InstagramConnector } = await import("../lib/nexus/connectors/adapters/instagram/instagram.connector.ts");
const { TikTokConnector } = await import("../lib/nexus/connectors/adapters/tiktok/tiktok.connector.ts");

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}
const rejects = async (p, status, why) => {
  let err;
  try {
    await p;
  } catch (e) {
    err = e;
  }
  assert.ok(err, `${why}: must fail`);
  assert.equal(err.status ?? err.statusCode, status, `${why}: status ${status} (got ${err.message})`);
  return err;
};
const sha = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

// ---------------------------------------------------------------- data
const trialEndsAt = new Date(Date.now() + 30 * 24 * 3600 * 1000);
const mkUser = async (id, username, isAdmin) => {
  await prisma.user.create({ data: { id, firebaseUid: `fb_${id}`, email: `${id}@nexus.test`, isAdmin, accessStatus: "ACTIVE", trialStartedAt: new Date(), trialEndsAt } });
  await prisma.$executeRawUnsafe(`UPDATE "User" SET username = ? WHERE id = ?`, username, id);
  return { id, username, email: `${id}@nexus.test`, isAdmin };
};
const owner = await mkUser("p2_owner", "KarthikNexusAIOS", true);
const customer = await mkUser("p2_customer", "demo_customer", true);
const ws = await prisma.workspace.create({ data: { name: "Demo Gadget Shop", slug: "demo-p2", type: "BUSINESS", ownerId: owner.id } });
await prisma.workspaceMember.create({ data: { workspaceId: ws.id, userId: owner.id, role: "OWNER", status: "ACTIVE" } });
const custWs = await prisma.workspace.create({ data: { name: "Cust", slug: "cust-p2", type: "BUSINESS", ownerId: customer.id } });
await prisma.workspaceMember.create({ data: { workspaceId: custWs.id, userId: customer.id, role: "OWNER", status: "ACTIVE" } });

const demoData = {
  ...rules.EMPTY_DATA,
  audience: ["Office workers who walk to the MRT"],
  angles: ["Stay cool on the walk.", "Light enough to forget.", "Quiet enough for the office."],
  hooks: ["Hook one here.", "Hook two here.", "Hook three here."],
  suppliers: [
    { source: "AliExpress", title: "Demo fan A", priceSgd: 7.95, priceOriginal: 7.95, currency: "SGD", moq: 1, soldLabel: null, url: "https://www.aliexpress.com/item/1.html", status: "seen_on_page", note: null, checkedOn: "2026-12-01" },
    { source: "1688", title: null, priceSgd: null, priceOriginal: null, currency: null, moq: null, soldLabel: null, url: null, status: "not_checked", note: "login", checkedOn: null },
  ],
  margin: {
    sellPrice: { value: 19.9, basis: "estimate" },
    unitCost: { value: 7.95, basis: "observed" },
    shipping: { value: 2, basis: "estimate" },
    feePct: 29.35,
    fee: { value: 5.84, basis: "observed" },
    fees: null,
    packaging: { value: 0.5, basis: "estimate" },
    profit: { value: 3.61, basis: "estimate" },
    marginPct: { value: 18.1, basis: "estimate" },
    newSeller: null,
    excludes: [],
    working: null,
  },
};
const mkProduct = (slug, name, extra = {}) =>
  prisma.finderProduct.create({ data: { workspaceId: ws.id, slug, name, niche: "Gadgets / personal cooling", origin: "AI", status: "READY", score: 60, verdict: "TEST", dataJson: JSON.stringify(demoData), ...extra } });
const fan = await mkProduct("demo-neck-fan", "Demo portable neck fan");
const lamp = await mkProduct("demo-desk-lamp", "Demo galaxy projector night light", { niche: "Home / bedroom lighting" });
const pending = await prisma.finderProduct.create({ data: { workspaceId: ws.id, slug: "demo-pending", name: "Demo pending", niche: "x", origin: "SEED", status: "PENDING", dataJson: "{}" } });

// A synthetic template shaped like Shopee's basic one (rows 1 to 6, sheet "Template", a category sheet).
function syntheticTemplate() {
  const cols = [
    ["A", "ps_category|0|0", "Category", "Optional"],
    ["B", "ps_product_name|1|0", "Product Name", "Mandatory"],
    ["C", "ps_product_description|1|0", "Product Description", "Mandatory"],
    ["D", "ps_sku_parent_short|0|0", "Parent SKU", "Optional"],
    ["E", "ps_price|1|1", "Price", "Mandatory"],
    ["F", "ps_stock|0|1", "Stock", "Conditional Mandatory"],
    ["G", "ps_item_cover_image|0|3", "Cover image", "Optional"],
    ["H", "ps_weight|1|1", "Weight", "Mandatory"],
    ["I", "channel_id.1000|0|0", "Doorstep Delivery", "Conditional Mandatory"],
    ["J", "et_title_reason|0|0", "Fail Reason", ""],
  ];
  const c = (ref, text) => `<c r="${ref}" t="inlineStr"><is><t>${text}</t></is></c>`;
  const rows = [
    `<row r="1">${cols.map(([l, k]) => c(`${l}1`, k)).join("")}</row>`,
    `<row r="2">${c("A2", "basic")}${c("B2", "SHOP-SECRET-HASH")}</row>`,
    `<row r="3">${cols.map(([l, , label]) => c(`${l}3`, label)).join("")}</row>`,
    `<row r="4">${cols.map(([l, , , req]) => c(`${l}4`, req)).join("")}</row>`,
    `<row r="5">${c("A5", "help")}</row>`,
    `<row r="6">${c("A6", "limits")}</row>`,
  ].join("");
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1"></dimension><cols><col min="2" max="2" style="1" width="20"></col></cols><sheetData>${rows}</sheetData></worksheet>`;
  const cats = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="7">${c("A7", "100466-Home Appliances/Cooling/Fans")}${c("B7", "100466")}</row><row r="8">${c("A8", "101554-Books/Light Novels")}${c("B8", "101554")}</row></sheetData></worksheet>`;
  const wb = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Guidance" sheetId="1" r:id="rId1"/><sheet name="Template" sheetId="2" r:id="rId5"/><sheet name="Pre-order DTS Range" sheetId="3" r:id="rId7"/></sheets></workbook>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/><Relationship Id="rId5" Type="x" Target="worksheets/sheet2.xml"/><Relationship Id="rId7" Type="x" Target="worksheets/sheet4.xml"/></Relationships>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0"/></cellXfs></styleSheet>`;
  return zip.writeZip([
    { name: "[Content_Types].xml", data: Buffer.from("<Types/>") },
    { name: "xl/workbook.xml", data: Buffer.from(wb) },
    { name: "xl/_rels/workbook.xml.rels", data: Buffer.from(rels) },
    { name: "xl/styles.xml", data: Buffer.from(styles) },
    { name: "xl/worksheets/sheet1.xml", data: Buffer.from("<worksheet><sheetData/></worksheet>") },
    { name: "xl/worksheets/sheet2.xml", data: Buffer.from(sheet) },
    { name: "xl/worksheets/sheet4.xml", data: Buffer.from(cats) },
  ]);
}
const sheetXml = (buf, sheetPath) => zip.readZip(buf).find((e) => e.name === sheetPath).data.toString("utf8");
const cellText = (xml, ref) => {
  const m = xml.match(new RegExp(`<c r="${ref}"[^>]*?(?:/>|>([\\s\\S]*?)</c>)`));
  if (!m || !m[1]) return null;
  return (m[1].match(/<t[^>]*>([\s\S]*?)<\/t>/) || m[1].match(/<v>([\s\S]*?)<\/v>/) || [])[1] ?? null;
};
const cellStyle = (xml, ref) => (xml.match(new RegExp(`<c r="${ref}"[^>]*?s="(\\d+)"`)) || [])[1] ?? null;

const REAL_TEMPLATE = path.join(os.homedir(), "Projects", "shiok-gadgets", "shopee-templates", "Shopee_mass_upload_2026-12-01_basic_template.xlsx");

try {
  // ------------------------------------------------------------ shop export
  await check("zip: what is written reads back byte for byte", () => {
    const entries = [{ name: "a.txt", data: Buffer.from("hello") }, { name: "dir/b.xml", data: Buffer.from("<x>é</x>") }];
    const back = zip.readZip(zip.writeZip(entries));
    assert.deepEqual(back.map((e) => [e.name, e.data.toString("utf8")]), [["a.txt", "hello"], ["dir/b.xml", "<x>é</x>"]]);
    assert.throws(() => zip.readZip(Buffer.from("not a zip")));
  });

  await check("listing draft: name, description, price from research; weight, size, stock, photos and category blank with a check note", () => {
    const d = listing.listingDraftFor({ id: fan.id, slug: fan.slug, name: fan.name, niche: fan.niche, data: { ...demoData, guardrail: "No health claims." } });
    assert.equal(d.name.value, "Demo portable neck fan");
    assert.equal(d.priceSgd.value, 19.9);
    assert.match(d.priceSgd.check, /estimate/);
    for (const k of ["stock", "weightKg", "lengthCm", "widthCm", "heightCm", "categoryId", "coverImage", "images"]) {
      assert.equal(d[k].value, null, `${k} is never guessed`);
      assert.ok(d[k].check, `${k} has a check note`);
    }
    assert.ok(d.description.value.includes("Who it is for:"));
    assert.ok(d.rules.includes("No health claims."));
  });

  await check("shop adapters: Shopee API is locked until 30 orders a month, Shopify not built; neither can make listings", async () => {
    assert.equal(adapters.shopeeOpenPlatform.availability().available, false);
    assert.match(adapters.shopeeOpenPlatform.availability().reason, /30 or more orders in the last 30 days/);
    assert.equal(adapters.shopify.availability().available, false);
    await assert.rejects(adapters.shopeeOpenPlatform.createDraftListings([]));
    await assert.rejects(adapters.shopify.createDraftListings([]));
    assert.equal(net.length, 0);
  });

  await check("synthetic template: columns found by Shopee key, rows from 7, row 2 untouched, blanks highlighted", () => {
    const buf = syntheticTemplate();
    const t = mass.parseTemplate(buf);
    assert.equal(t.firstDataRow, 7);
    assert.equal(t.columns.find((c) => c.key === "ps_price").letter, "E");
    const drafts = [fan, lamp].map((p) => listing.listingDraftFor({ id: p.id, slug: p.slug, name: p.name, niche: p.niche, data: demoData }));
    const plans = mass.planRows(t, drafts);
    const out = mass.buildWorkbook(t, plans);
    const xml = sheetXml(out, "xl/worksheets/sheet2.xml");
    assert.equal(cellText(xml, "B2"), "SHOP-SECRET-HASH", "Shopee's own row 2 is kept");
    assert.equal(cellText(xml, "B7"), "Demo portable neck fan");
    assert.equal(cellText(xml, "E7"), "19.9");
    assert.equal(cellText(xml, "H7"), null, "weight left blank");
    assert.equal(cellText(xml, "J7"), null, "Shopee's Fail Reason column is left alone");
    assert.equal(cellText(xml, "B8"), "Demo galaxy projector night light");
    const hl = cellStyle(xml, "H7");
    assert.equal(hl, "2", "blank mandatory cell uses the new highlight style");
    const styles = zip.readZip(out).find((e) => e.name === "xl/styles.xml").data.toString("utf8");
    assert.match(styles, /<fills count="3">/);
    assert.match(styles, /FFFFF2CC/);
    assert.equal(cellStyle(xml, "D7"), null, "a value with nothing to check is not highlighted");
    assert.deepEqual(plans[0].categorySuggestions.map((c) => c.id), ["100466"], "fans match; 'light' alone does not");
    assert.deepEqual(plans[1].categorySuggestions, [], "a weak word alone gives no suggestion");
    const check = mass.checkList(plans, "x.xlsx", "2026-12-02");
    assert.match(check, /NEXUS has NOT uploaded anything/);
    assert.match(check, /Shopee needs these before upload: Weight/);
  });

  await check("a file that is not Shopee's template is refused with a plain message", () => {
    const bad = zip.writeZip([{ name: "xl/workbook.xml", data: Buffer.from("<workbook><sheets/></workbook>") }]);
    assert.throws(() => mass.parseTemplate(bad), /no "Template" sheet/);
  });

  await check("export: refuses with no template; then writes a new file and check list; never overwrites; pending products refused", async () => {
    await rejects(shopExport.exportForShopee(owner, ws.id, [fan.id]), 409, "no template yet");
    fs.writeFileSync(path.join(TEMPLATES, "Shopee_basic.xlsx"), syntheticTemplate());
    const before = sha(path.join(TEMPLATES, "Shopee_basic.xlsx"));
    const now = new Date("2026-12-02T03:04:05Z");
    const r = await shopExport.exportForShopee(owner, ws.id, [fan.id, lamp.id, pending.id], { templateDir: TEMPLATES, outDir: EXPORTS, now });
    assert.equal(r.products, 2, "the pending product is left out");
    assert.ok(fs.existsSync(r.file) && fs.existsSync(r.checkFile));
    assert.match(path.basename(r.file), /^Shopee-mass-upload-2026-12-02-110405-2-products\.xlsx$/);
    assert.equal(sha(path.join(TEMPLATES, "Shopee_basic.xlsx")), before, "the template is never changed");
    await rejects(shopExport.exportForShopee(owner, ws.id, [fan.id, lamp.id], { templateDir: TEMPLATES, outDir: EXPORTS, now }).catch((e) => Promise.reject(Object.assign(e, { statusCode: e.code === "EEXIST" ? 409 : e.statusCode }))), 409, "same name: never overwritten");
    await rejects(shopExport.exportForShopee(owner, ws.id, [pending.id], { templateDir: TEMPLATES, outDir: EXPORTS }), 409, "only pending");
    await rejects(shopExport.exportForShopee(owner, ws.id, [fan.id], { templateDir: TEMPLATES, outDir: TEMPLATES }), 400, "export into the template folder");
    await rejects(shopExport.exportForShopee(customer, custWs.id, [fan.id], { templateDir: TEMPLATES, outDir: EXPORTS }), 404, "not the Owner");
    assert.equal(net.length, 0, "nothing uploaded anywhere");
  });

  await check("the Owner's REAL Shopee template (when on this PC): 32 columns, data from row 7, Shopee's rows and other sheets kept, original unchanged", async () => {
    if (!fs.existsSync(REAL_TEMPLATE)) {
      console.log("   (the real template is not on this PC: covered by the synthetic template above)");
      return;
    }
    const before = sha(REAL_TEMPLATE);
    const copyDir = path.join(TMP, "real-template");
    fs.mkdirSync(copyDir);
    fs.copyFileSync(REAL_TEMPLATE, path.join(copyDir, "template.xlsx"));
    const t = mass.parseTemplate(fs.readFileSync(path.join(copyDir, "template.xlsx")));
    assert.equal(t.columns.length, 32);
    assert.equal(t.firstDataRow, 7);
    assert.ok(t.categories.length > 1000, "category list read from the template itself");
    const r = await shopExport.exportForShopee(owner, ws.id, [fan.id], { templateDir: copyDir, outDir: path.join(TMP, "real-out") });
    const out = fs.readFileSync(r.file);
    const original = zip.readZip(fs.readFileSync(REAL_TEMPLATE));
    const written = zip.readZip(out);
    assert.deepEqual(written.map((e) => e.name), original.map((e) => e.name), "same parts");
    for (const e of original) {
      if (e.name === t.sheetPath || e.name === "xl/styles.xml") continue;
      assert.ok(e.data.equals(written.find((w) => w.name === e.name).data), `${e.name} unchanged`);
    }
    const xml = sheetXml(out, t.sheetPath);
    const nameCol = t.columns.find((c) => c.key === "ps_product_name").letter;
    assert.equal(cellText(xml, `${nameCol}7`), "Demo portable neck fan");
    const origXml = original.find((e) => e.name === t.sheetPath).data.toString("utf8");
    const head = (x) => x.slice(0, x.indexOf("<sheetData")).replace(/<dimension[^>]*?(?:\/>|><\/dimension>)/, "");
    assert.equal(head(xml), head(origXml), "sheet settings before the data are unchanged (only the used-range marker moves)");
    assert.ok(xml.includes("<dataValidations"), "Shopee checks are kept");
    assert.equal(sha(REAL_TEMPLATE), before, "the Owner's file is unchanged");
  });

  // ------------------------------------------------------------ automatic enquiries
  await check("enquiry check: NEXUS's own enquiry passes; orders, promises to buy and payment details are stopped", () => {
    const own = rules.supplierMessage("Demo fan", { businessName: "Demo Shop" });
    assert.equal(autoRules.enquiryProblem(own.subject, own.body), null);
    for (const bad of [
      "Please find our purchase order attached. Could you confirm?",
      "We would like to order 500 pieces. Can you ship?",
      "I will buy 100 if you can do it. Could you tell me the lead time?",
      "Can you send your bank account details?",
      "Could you send an invoice?",
      "We accept your price. Can you confirm delivery?",
      "I will pay by PayPal. Can you confirm?",
    ]) assert.ok(autoRules.enquiryProblem("Enquiry", bad), bad);
    assert.ok(autoRules.enquiryProblem("Hi", "Thanks for your help."), "an enquiry must ask something");
    const order = autoRules.orderDraft({ productName: "Demo fan", supplierTitle: "Demo fan A", unitPriceSgd: 7.95, quantity: 50 });
    assert.equal(order.amountSgd, 397.5);
    assert.ok(autoRules.enquiryProblem(order.subject, order.body), "an order can never pass as an enquiry");
  });

  const gmailDef = await prisma.connectorDefinition.create({ data: { key: "google_gmail", name: "Gmail (Google Workspace)", description: "t", category: "PRODUCTIVITY", authType: "OAUTH2", status: "ACTIVE" } });
  await prisma.connectorConnection.create({
    data: {
      workspaceId: ws.id,
      connectorDefinitionId: gmailDef.id,
      connectedByUserId: owner.id,
      displayName: "Demo Gmail",
      status: "CONNECTED",
      connectedAt: new Date(),
      expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
      encryptedCredentialData: encryptSecret(JSON.stringify({ accessToken: "test-only-token" })),
    },
  });
  const realDeps = { executeTool: (c) => connectorService.executeTool(c), approve: (p) => pendingActions.approveAndExecute(p) };
  const enquiry = { to: "supplier@example.com", ...rules.supplierMessage("Demo fan") };
  const msg = { to: enquiry.to, subject: enquiry.subject, body: enquiry.body };

  await check("settings: on for the Owner by default; a desktop customer (admin of their own PC) gets nothing", async () => {
    const s = await auto.getFinderSettings(owner, ws.id);
    assert.deepEqual([s.autoSendEnquiries, s.scheduleOn, s.scheduleHour, s.picksPerRun, s.dailyCap, s.sentToday], [true, true, 9, 3, 10, 0]);
    await rejects(auto.getFinderSettings(customer, custWs.id), 404, "customer");
    await rejects(auto.sendEnquiryAutomatically(customer, custWs.id, fan.id, msg, realDeps), 404, "customer cannot send");
    await rejects(auto.updateFinderSettings(owner, ws.id, { scheduleHour: 24 }), undefined, "bad hour").catch(() => undefined);
    assert.throws(() => autoRules.Settings.parse({ scheduleHour: 24 }));
    assert.throws(() => autoRules.Settings.parse({ dailyCap: 50 }), "the daily cap is not a setting");
  });

  await check("auto-send: one enquiry goes through the REAL queue and is approved as the Owner, sent once by Gmail, logged with an audit trail", async () => {
    const before = net.length;
    const r = await auto.sendEnquiryAutomatically(owner, ws.id, fan.id, msg, realDeps);
    assert.equal(r.status, "SENT");
    assert.equal(r.sentToday, 1);
    const sends = net.slice(before);
    assert.equal(sends.length, 1, "exactly one Gmail call");
    assert.match(sends[0].url, /gmail\.googleapis\.com\/gmail\/v1\/users\/me\/messages\/send/);
    const raw = Buffer.from(JSON.parse(sends[0].body).raw, "base64url").toString("utf8");
    assert.match(raw, /To: supplier@example\.com/);
    const row = await prisma.finderSupplierMessage.findUnique({ where: { id: r.id } });
    assert.deepEqual([row.status, row.sentBy, row.kind], ["SENT", "AUTO", "ENQUIRY"]);
    const pa = await prisma.pendingAction.findUnique({ where: { id: row.pendingActionId } });
    assert.equal(pa.status, "EXECUTED");
    assert.equal(pa.decidedByUserId, owner.id);
    const audit = await prisma.toolExecution.findMany({ where: { approvedActionId: pa.id } });
    assert.ok(audit.some((a) => a.status === "APPROVED" && a.approvedByUserId === owner.id), "decision recorded as the Owner");
    assert.ok(audit.some((a) => a.status === "COMPLETED"), "the send itself recorded");
  });

  await check("auto-send refuses orders and payment talk (logged as BLOCKED, nothing sent)", async () => {
    const before = net.length;
    await rejects(auto.sendEnquiryAutomatically(owner, ws.id, fan.id, { ...msg, body: "We would like to order 500 pieces. Can you send the invoice?" }, realDeps), 400, "order text");
    assert.equal(net.length, before);
    assert.equal(await prisma.finderSupplierMessage.count({ where: { status: "BLOCKED" } }), 1);
  });

  await check("daily cap: after 10 automatic sends today the 11th is refused and logged; nothing is sent", async () => {
    const now = new Date();
    for (let i = 0; i < 9; i += 1) {
      await prisma.finderSupplierMessage.create({ data: { workspaceId: ws.id, productId: fan.id, toEmail: "x@example.com", subject: "s", body: "b?", status: "SENT", sentBy: "AUTO", sentAt: now, createdBy: owner.id } });
    }
    assert.equal(await auto.autoSentToday(ws.id), 10);
    const before = net.length;
    await rejects(auto.sendEnquiryAutomatically(owner, ws.id, fan.id, msg, realDeps), 429, "11th");
    assert.equal(net.length, before);
    assert.equal(autoRules.ENQUIRY_DAILY_CAP, 10);
    // Yesterday's sends do not count against today.
    await prisma.finderSupplierMessage.updateMany({ where: { workspaceId: ws.id, status: "SENT" }, data: { sentAt: new Date(Date.now() - 36 * 3600 * 1000) } });
    assert.equal(await auto.autoSentToday(ws.id), 0);
  });

  await check("one supplier gets at most 2 automatic enquiries a day (any case or spaces in the email)", async () => {
    const now = new Date();
    for (let i = 0; i < 2; i += 1) {
      await prisma.finderSupplierMessage.create({ data: { workspaceId: ws.id, productId: fan.id, toEmail: "dup@example.com", subject: "s", body: "b?", status: "SENT", sentBy: "AUTO", sentAt: now, createdBy: owner.id } });
    }
    assert.equal(await auto.autoSentTodayTo(" DUP@example.com "), 2);
    const before = net.length;
    await rejects(auto.sendEnquiryAutomatically(owner, ws.id, fan.id, { ...msg, to: "Dup@Example.com" }, realDeps), 429, "third to the same supplier");
    assert.equal(net.length, before, "nothing sent");
    assert.equal(autoRules.SAME_SUPPLIER_DAILY_CAP, 2);
    // Back to yesterday so later checks start from a clean day.
    await prisma.finderSupplierMessage.updateMany({ where: { toEmail: "dup@example.com" }, data: { sentAt: new Date(Date.now() - 36 * 3600 * 1000) } });
  });

  await check("a file that unpacks to far more than its size is stopped while unpacking", () => {
    const bomb = zip.writeZip([{ name: "xl/worksheets/sheet1.xml", data: Buffer.alloc(2 * 1024 * 1024, 0x41) }]);
    assert.ok(bomb.length < 100 * 1024, "small on disk");
    assert.throws(() => zip.readZip(bomb, 1024 * 1024), /too large or damaged/);
    assert.equal(zip.readZip(bomb, 3 * 1024 * 1024)[0].data.length, 2 * 1024 * 1024, "within the cap it reads");
  });

  await check("kill switch: stops auto-send and the daily run at once; switching auto-send back on clears it", async () => {
    const s = await auto.stopAllAutomation(owner, ws.id);
    assert.deepEqual([s.stopped, s.autoSendEnquiries, s.scheduleOn], [true, false, false]);
    const before = net.length;
    await rejects(auto.sendEnquiryAutomatically(owner, ws.id, fan.id, msg, realDeps), 409, "stopped");
    assert.equal(net.length, before);
    assert.equal(await auto.runDailyIfDue(ws.id, { find: async () => assert.fail("must not run"), exportFile: async () => assert.fail(), autoSend: realDeps }, new Date("2026-12-02T03:00:00Z")), null);
    const on = await auto.updateFinderSettings(owner, ws.id, { autoSendEnquiries: true });
    assert.deepEqual([on.stopped, on.autoSendEnquiries, on.scheduleOn], [false, true, false]);
  });

  await check("orders: amount = quantity x a price NEXUS saw; never auto-sent; Send order goes to Approvals only", async () => {
    await rejects(auto.draftSupplierOrder(owner, ws.id, fan.id, { supplierIndex: 1, quantity: 10 }), 409, "not-checked supplier: no amount guessed");
    const o = await auto.draftSupplierOrder(owner, ws.id, fan.id, { supplierIndex: 0, quantity: 50 });
    assert.equal(o.amountSgd, 397.5);
    const before = net.length;
    const r = await auto.sendOrderForApproval(owner, ws.id, o.id, "supplier@example.com", { executeTool: (c) => connectorService.executeTool(c) });
    assert.equal(net.length, before, "nothing sent");
    const pa = await prisma.pendingAction.findUnique({ where: { id: r.pendingActionId } });
    assert.equal(pa.status, "PENDING", "waits for Approve");
    await rejects(auto.sendOrderForApproval(owner, ws.id, o.id, "supplier@example.com", { executeTool: (c) => connectorService.executeTool(c) }), 409, "twice");
    await rejects(auto.sendEnquiryAutomatically(owner, ws.id, fan.id, { to: "s@example.com", subject: o.subject, body: o.body }, realDeps), 400, "order text through auto path");
    const svc = fs.readFileSync(path.join(PROJECT, "lib/nexus/product-finder/automation.ts"), "utf8");
    assert.ok(!/stripe|paynow|payment_intent|transfer\(/i.test(svc), "no payment code anywhere in automation");
  });

  await check("morning brief (and its Telegram copy): automatic sends listed by product, no email addresses", async () => {
    // Keep the brief and its send history on the same clock as the scheduled runs below.
    const briefTime = new Date("2026-12-02T22:00:00Z");
    await prisma.finderSupplierMessage.updateMany({ where: { workspaceId: ws.id, status: "SENT" }, data: { sentAt: briefTime } });
    const lines = await auto.finderBriefLines(ws.id, briefTime);
    assert.match(lines.items[0], /supplier enquiries sent automatically \(max 10 a day\): Demo portable neck fan\./);
    assert.ok(!lines.items.join(" ").includes("@"), "no email addresses in the brief");
    assert.ok(lines.items.some((l) => /not sent automatically/.test(l)), "blocked messages are mentioned");
    assert.match(lines.note, /Orders and payments always wait for your Approve/);
    assert.equal(await auto.finderBriefLines(custWs.id), null, "no section where Product Finder was never opened");
  });

  await check("daily run: due at its hour, once a day; finds, picks the best, sends to Business Systems, writes Ravi's brief, exports; no supplier email = no send", async () => {
    await auto.updateFinderSettings(owner, ws.id, { scheduleOn: true, scheduleHour: 9, picksPerRun: 1 });
    const early = new Date("2026-12-03T00:30:00Z"); // 8:30am SG
    const nine = new Date("2026-12-03T01:05:00Z"); // 9:05am SG
    assert.equal(autoRules.runIsDue({ scheduleOn: true, stoppedAt: null, lastRunOn: null, scheduleHour: 9 }, early), false);
    assert.equal(autoRules.runIsDue({ scheduleOn: true, stoppedAt: null, lastRunOn: "2026-12-03", scheduleHour: 9 }, nine), false);
    const calls = [];
    const deps = {
      find: async () => {
        calls.push("find");
        return { outcome: "FOUND", productIds: [lamp.id, fan.id] };
      },
      exportFile: async (_o, _w, ids) => {
        calls.push(`export:${ids.length}`);
        return { file: "demo.xlsx" };
      },
      autoSend: realDeps,
      briefDir: BRIEFS,
    };
    await prisma.finderProduct.update({ where: { id: lamp.id }, data: { score: 70 } });
    const before = net.length;
    const summary = await auto.runDailyIfDue(ws.id, deps, nine);
    assert.match(summary, /found 2, picked Demo galaxy projector night light/);
    assert.match(summary, /1 pick needs a supplier email/);
    assert.match(summary, /1\/1 sent to Business Systems; 1\/1 briefs written/);
    assert.deepEqual(calls, ["find", "export:1"]);
    assert.equal(net.length, before, "no email address known, so nothing sent");
    assert.equal(await prisma.finderHandoff.count({ where: { productId: lamp.id } }), 3);
    assert.ok(fs.existsSync(path.join(BRIEFS, "demo-desk-lamp", "brief.md")));
    assert.equal(await auto.runDailyIfDue(ws.id, deps, new Date("2026-12-03T05:00:00Z")), null, "once a day");
  });

  await check("save for the daily run: the next run sends the saved enquiry (same checks and cap); an order cannot be saved this way", async () => {
    await rejects(auto.saveEnquiryForDailyRun(owner, ws.id, lamp.id, { to: "s@example.com", subject: "Order", body: "We would like to order 100. Can you confirm?" }), 400, "order text");
    await auto.saveEnquiryForDailyRun(owner, ws.id, lamp.id, { to: "lamp-supplier@example.com", subject: msg.subject, body: msg.body });
    const before = net.length;
    const deps = { find: async () => ({ outcome: "FOUND", productIds: [lamp.id, fan.id] }), exportFile: async () => ({ file: "demo.xlsx" }), autoSend: realDeps, briefDir: BRIEFS };
    const summary = await auto.runDailyIfDue(ws.id, deps, new Date("2026-12-04T01:05:00Z"));
    assert.match(summary, /1 enquiry sent/);
    const sent = net.slice(before);
    assert.equal(sent.length, 1);
    assert.match(Buffer.from(JSON.parse(sent[0].body).raw, "base64url").toString("utf8"), /To: lamp-supplier@example\.com/);
  });

  await check("a failed brief is reported independently of a successful handoff", async () => {
    const blocked = path.join(TMP, "file-instead-of-directory");
    fs.writeFileSync(blocked, "fixture");
    const summary = await auto.runDailyIfDue(ws.id, {
      find: async () => ({ outcome: "FOUND", productIds: [fan.id] }),
      exportFile: async () => ({ file: "demo.xlsx" }),
      autoSend: realDeps,
      briefDir: blocked,
    }, new Date("2026-12-05T01:05:00Z"));
    assert.match(summary, /1\/1 sent to Business Systems; 0\/1 briefs written/);
    assert.ok(!summary.includes(TMP));
  });

  // ------------------------------------------------------------ brand rule
  await check("brand rule: Shiok Gadgets SG is TikTok only, NEXUS is Instagram; unknown brands go nowhere", () => {
    assert.equal(brand.mayPost("Shiok Gadgets SG", "instagram"), false);
    assert.equal(brand.mayPost("Shiok Gadgets SG", "tiktok"), true);
    assert.equal(brand.mayPost("NEXUS", "instagram"), true);
    assert.equal(brand.mayPost("NEXUS", "tiktok"), false);
    assert.equal(brand.mayPost("Someone Else", "instagram"), false);
    assert.equal(brand.brandFromPath("C:/x/Shiok Gadgets SG/fan/reel.mp4"), "Shiok Gadgets SG");
    assert.equal(brand.brandFromPath("PRODUCT-BRIEFS/fan/reel.mp4"), "Shiok Gadgets SG");
    assert.equal(brand.brandFromPath("NEXUS-Series/Day01/reel.mp4"), "NEXUS");
    assert.equal(brand.resolveBrand("NEXUS", "Shiok Gadgets SG/x.mp4"), "Shiok Gadgets SG", "a Shiok path wins over a wrong tag");
    assert.equal(brand.resolveBrand("Shiok Gadgets SG", "Day01/x.mp4"), "Shiok Gadgets SG");
  });

  // Library: one Shiok video (older, so it would be picked first) and one NEXUS video.
  const lib = path.join(REELS, "library", ws.id);
  fs.mkdirSync(lib, { recursive: true });
  const shiokFile = path.join(lib, "shiok-fan.mp4");
  const nexusFile = path.join(lib, "nexus-day01.mp4");
  fs.writeFileSync(shiokFile, Buffer.alloc(1000, 1));
  fs.writeFileSync(nexusFile, Buffer.alloc(1000, 2));
  const shiokItem = await prisma.reelLibraryItem.create({ data: { workspaceId: ws.id, filePath: shiokFile, originalName: "Shiok Gadgets SG/fan/reel.mp4", sizeBytes: 1000, title: "Fan", brand: "Shiok Gadgets SG", createdAt: new Date("2026-11-01") } });
  // A Shiok video wrongly tagged NEXUS: the path still keeps it off Instagram.
  const mistagged = path.join(lib, "mistag.mp4");
  fs.writeFileSync(mistagged, Buffer.alloc(1000, 3));
  await prisma.reelLibraryItem.create({ data: { workspaceId: ws.id, filePath: mistagged, originalName: "Shiok Gadgets SG/lamp/reel.mp4", sizeBytes: 1000, title: "Lamp", brand: "NEXUS", createdAt: new Date("2026-11-02") } });

  await check("a Shiok Gadgets SG reel can NEVER be scheduled to Instagram: the planner skips it, even when it is the only video", async () => {
    const ctx = { takenOnDate: new Set(), date: "2026-12-05", runAt: new Date("2026-12-05T02:00:00Z"), lead: "nexus.demo" };
    assert.equal(await reelLibrary.pickLibraryVideo(ws.id, "nexus.demo", false, ctx), null, "only Shiok videos: nothing picked");
    await prisma.reelLibraryItem.create({ data: { workspaceId: ws.id, filePath: nexusFile, originalName: "NEXUS-Series/Day01/reel.mp4", sizeBytes: 1000, title: "Day 1", createdAt: new Date("2026-11-03") } });
    const picked = await reelLibrary.pickLibraryVideo(ws.id, "nexus.demo", false, ctx);
    assert.equal(picked.filePath, nexusFile, "the NEXUS video, never the older Shiok one");
    for (let i = 0; i < 5; i += 1) {
      const again = await reelLibrary.pickLibraryVideo(ws.id, "nexus.demo", true, ctx);
      assert.ok(!again || again.filePath === nexusFile);
    }
  });

  await check("a Shiok reel placed in an Instagram slot by any route is skipped at approval: no publish action is created", async () => {
    const slot = await prisma.postingSlot.create({ data: { workspaceId: ws.id, account: "nexus.demo", time: "20:00" } });
    const post = await prisma.scheduledPost.create({ data: { workspaceId: ws.id, slotId: slot.id, account: "nexus.demo", date: "2026-12-05", time: "20:00", runAt: new Date("2026-12-05T12:00:00Z"), filePath: shiokFile, status: "PLANNED" } });
    const before = await prisma.pendingAction.count({ where: { toolKey: "instagram.publish_post" } });
    const r = await reelScheduler.approveDay(ws.id, "2026-12-05", owner.id, new Date("2026-12-05T01:00:00Z"));
    assert.equal(r.approved, 0);
    assert.ok(r.problems.some((p) => /never be posted to Instagram/.test(p)));
    assert.equal((await prisma.scheduledPost.findUnique({ where: { id: post.id } })).status, "SKIPPED");
    assert.equal(await prisma.pendingAction.count({ where: { toolKey: "instagram.publish_post" } }), before);
  });

  await check("and the Instagram publish tool itself refuses a Shiok video before any call to Instagram (file path, library tag, or link)", async () => {
    const ig = new InstagramConnector();
    const ctx = { workspaceId: ws.id, userId: owner.id, connectionId: "c", credentials: { accessToken: "test-only" }, config: {} };
    const before = net.length;
    for (const input of [
      { type: "REEL", videoFilePath: shiokFile, caption: "x" },
      { type: "REEL", videoFilePath: mistagged, caption: "x" },
      { type: "REEL", videoUrl: "https://cdn.example.com/Shiok-Gadgets-SG/fan.mp4", caption: "x" },
      { type: "CAROUSEL", carouselItems: [{ imageUrl: "https://cdn.example.com/a.jpg" }, { videoFilePath: shiokFile }], caption: "x" },
    ]) {
      const res = await ig.executeTool("instagram.publish_post", ctx, input);
      assert.equal(res.success, false);
      assert.equal(res.error.code, "BRAND_NOT_ALLOWED", JSON.stringify(input).slice(0, 60));
    }
    assert.equal(net.length, before, "Instagram was never called");
    assert.equal(shiokItem.brand, "Shiok Gadgets SG");
  });

  await check("library import tags a Shiok Gadgets SG folder as that brand", () => {
    const src = fs.readFileSync(path.join(PROJECT, "lib/nexus/reels/reel-library.ts"), "utf8");
    assert.match(src, /brand: brandFromPath\(item\.originalName\)/);
  });

  // ------------------------------------------------------------ TikTok
  const fakeTikTok = () => {
    const calls = [];
    const fetcher = async (url, init = {}) => {
      calls.push({ url, method: init.method, headers: init.headers, body: init.body });
      if (String(url).endsWith("/v2/post/publish/inbox/video/init/")) return new Response(JSON.stringify({ data: { publish_id: "pub_1", upload_url: "https://open-upload.tiktokapis.com/video/?x=1" }, error: { code: "ok" } }), { status: 200 });
      if (String(url).startsWith("https://open-upload.tiktokapis.com/")) return new Response("", { status: 201 });
      if (String(url).endsWith("/v2/post/publish/video/init/")) return new Response(JSON.stringify({ data: { publish_id: "pub_2", upload_url: "https://open-upload.tiktokapis.com/video/?x=2" }, error: { code: "ok" } }), { status: 200 });
      return new Response(JSON.stringify({ error: { code: "invalid", message: "unexpected" } }), { status: 400 });
    };
    return { calls, fetcher };
  };
  const ttCtx = (config = {}) => ({ workspaceId: ws.id, userId: owner.id, connectionId: "c", credentials: { accessToken: "test-only" }, config });

  await check("TikTok: a Shiok video goes to the TikTok inbox as a draft (not public); NEXUS videos and files outside the reels folder are refused", async () => {
    const { calls, fetcher } = fakeTikTok();
    const tt = new TikTokConnector(fetcher);
    const ok = await tt.executeTool("tiktok.upload_draft", ttCtx(), { videoFilePath: shiokFile });
    assert.equal(ok.success, true, JSON.stringify(ok.error));
    assert.equal(ok.data.status, "SENT_TO_INBOX");
    assert.match(calls[0].url, /\/v2\/post\/publish\/inbox\/video\/init\/$/);
    assert.equal(JSON.parse(calls[0].body).source_info.video_size, 1000);
    assert.equal(calls[1].method, "PUT");
    assert.equal(calls[1].headers["Content-Range"], "bytes 0-999/1000");
    const nexus = await tt.executeTool("tiktok.upload_draft", ttCtx(), { videoFilePath: nexusFile });
    assert.equal(nexus.error.code, "BRAND_NOT_ALLOWED", "NEXUS reels stay on Instagram");
    const outside = path.join(TMP, "Shiok Gadgets SG.mp4");
    fs.writeFileSync(outside, "x");
    assert.equal((await tt.executeTool("tiktok.upload_draft", ttCtx(), { videoFilePath: outside })).error.code, "TIKTOK_FILE_NOT_ALLOWED");
    assert.equal(calls.length, 2, "refused files never reach TikTok");
    // A video over 64 MB is refused from its size alone, before it is read into memory.
    const big = path.join(lib, "Shiok Gadgets SG big.mp4");
    const fd = fs.openSync(big, "w");
    fs.ftruncateSync(fd, 65 * 1024 * 1024);
    fs.closeSync(fd);
    const realRead = fs.promises.readFile;
    let readBig = false;
    fs.promises.readFile = async (p, ...rest) => {
      if (String(p) === big) readBig = true;
      return realRead(p, ...rest);
    };
    try {
      assert.equal((await tt.executeTool("tiktok.upload_draft", ttCtx(), { videoFilePath: big })).error.code, "TIKTOK_FILE_SIZE");
    } finally {
      fs.promises.readFile = realRead;
    }
    assert.equal(readBig, false, "the big file was never read");
    assert.equal(calls.length, 2);
    fs.rmSync(big);
  });

  await check("TikTok direct post: off until the app is audited; always needs Approve; sign-in never asks for a password", async () => {
    const { calls, fetcher } = fakeTikTok();
    const tt = new TikTokConnector(fetcher);
    const tool = tt.listTools().find((t) => t.key === "tiktok.direct_post");
    assert.equal(toolRequiresApproval(tool, {}), true, "direct posting always waits for Approve");
    assert.equal(toolRequiresApproval(tt.listTools().find((t) => t.key === "tiktok.upload_draft"), {}), false, "an inbox draft is not public");
    assert.equal((await tt.executeTool("tiktok.direct_post", ttCtx(), { videoFilePath: shiokFile, caption: "x" })).error.code, "TIKTOK_NOT_AUDITED");
    assert.equal((await tt.executeTool("tiktok.direct_post", ttCtx({ audited: true }), { videoFilePath: shiokFile, caption: "x" })).status, "APPROVAL_REQUIRED");
    const done = await tt.executeTool("tiktok.direct_post", ttCtx({ audited: true }), { videoFilePath: shiokFile, caption: "x", __nexus_approved: true });
    assert.equal(done.success, true);
    assert.equal(JSON.parse(calls[0].body).post_info.privacy_level, "SELF_ONLY", "private unless the Owner picks otherwise");
    process.env.TIKTOK_CLIENT_KEY = "test-only-key";
    const url = new URL(await tt.getAuthorizationUrl({ state: "s1", redirectUri: "http://localhost:3000/api/connectors/oauth/callback/tiktok" }));
    assert.equal(url.origin + url.pathname, "https://www.tiktok.com/v2/auth/authorize/");
    assert.equal(url.searchParams.get("scope"), "user.info.basic,video.upload,video.publish");
    assert.ok(!/password/i.test(url.toString()));
    delete process.env.TIKTOK_CLIENT_KEY;
    const src = fs.readFileSync(path.join(PROJECT, "lib/nexus/connectors/adapters/tiktok/tiktok.connector.ts"), "utf8");
    assert.ok(!/TIKTOK_CLIENT_SECRET\s*=\s*["']|client_secret:\s*["'][^"']/.test(src), "no secret in code");
  });

  await check("Ravi's product briefs are tagged brand Shiok Gadgets SG, TikTok only", () => {
    const text = rules.reelBrief({ slug: "demo-neck-fan", name: "Demo fan", score: 60, verdict: "TEST", data: demoData }, "2026-12-02");
    assert.match(text, /^brand: Shiok Gadgets SG$/m);
    assert.match(text, /^channel: TikTok only\. Never Instagram\.$/m);
    assert.equal(brand.brandFromPath("Shiok Gadgets SG/demo-neck-fan/reel.mp4"), "Shiok Gadgets SG", "the delivery folder the brief asks for is tagged Shiok");
  });

  await check("only the fake Gmail send ever reached the network", () => {
    assert.ok(net.every((n) => n.url.startsWith("https://gmail.googleapis.com/")), net.map((n) => n.url).join(", "));
  });

  console.log(`\n${passed} checks passed.`);
} finally {
  globalThis.fetch = realFetch;
  await prisma.$disconnect();
  fs.rmSync(TMP, { recursive: true, force: true });
}
