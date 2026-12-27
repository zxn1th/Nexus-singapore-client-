// Checks Winning Product Finder: the 11 factors and score, the verdict, filters, saved products, the
// researcher's seed (real file when present, plus a missing and a broken one), the AI's part (no
// prices, links or health claims get through), the robots-obeying live check, the owner-only switch,
// "Send to Business Systems", the reel brief, and that a supplier email only ever waits in Approvals.
// Throwaway database, fake AI, fake web pages, network blocked. People and shops here are SYNTHETIC.
// Run: npm run test:product-finder
import "./lib/test-db.mjs"; // throwaway database and test-only secrets; must load first
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PROJECT = process.cwd();
const BRIEFS = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-pf-briefs-"));
process.env.NEXUS_PRODUCT_BRIEFS_DIR = BRIEFS;
process.env.NEXUS_OWNER_IDS = "pf_owner";

// No test may reach the internet: every fetch fails loudly.
const realFetch = globalThis.fetch;
let netCalls = 0;
globalThis.fetch = async (url) => {
  netCalls += 1;
  throw new Error(`network blocked in tests: ${String(url).slice(0, 80)}`);
};

const { prisma } = await import("../lib/prisma.ts");
const { encryptSecret } = await import("../lib/ai/crypto.ts");
const rules = await import("../lib/nexus/product-finder/rules.ts");
const live = await import("../lib/nexus/product-finder/live-check.ts");
const service = await import("../lib/nexus/product-finder/service.ts");
const research = await import("../lib/nexus/product-finder/research.ts");
const systems = await import("../lib/nexus/systems/service.ts");
const { connectorService } = await import("../lib/nexus/connectors/service.ts");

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

const SEED_PATH = path.join(os.homedir(), "Projects", "saik-jarvis", "research", "nexus-next", "product-finder-seed.json");
const realSeed = fs.existsSync(SEED_PATH) ? JSON.parse(fs.readFileSync(SEED_PATH, "utf8")) : null;
const seedDeps = (value) => ({ readSeed: async () => value });
// The research file's own totals (the researcher may re-score; tests follow the file, not fixed numbers).
const seedTotals = realSeed ? realSeed.products.map((p) => [p.id, p.score.total]) : [];

// Users. The desktop app makes every customer an admin of their own PC, so "admin" is not "Owner".
const trialEndsAt = new Date(Date.now() + 30 * 24 * 3600 * 1000);
const mkUser = (id, extra) =>
  prisma.user.create({ data: { id, firebaseUid: `fb_${id}`, email: `${id}@nexus.test`, accessStatus: "ACTIVE", trialStartedAt: new Date(), trialEndsAt, ...extra } });
await mkUser("pf_owner", { isAdmin: true });
await prisma.$executeRawUnsafe(`UPDATE "User" SET username = 'KarthikNexusAIOS' WHERE id = 'pf_owner'`);
await mkUser("pf_customer", { isAdmin: true });
await prisma.$executeRawUnsafe(`UPDATE "User" SET username = 'demo_shop_owner' WHERE id = 'pf_customer'`);
await mkUser("pf_plain", { isAdmin: false });
const owner = { id: "pf_owner", isAdmin: true, username: "KarthikNexusAIOS", email: "pf_owner@nexus.test" };
const customer = { id: "pf_customer", isAdmin: true, username: "demo_shop_owner", email: "pf_customer@nexus.test" };
const plain = { id: "pf_plain", isAdmin: false, username: null, email: "pf_plain@nexus.test" };

const ws = await prisma.workspace.create({ data: { name: "Demo Gadget Shop", slug: "demo-gadget-pf", type: "BUSINESS", ownerId: owner.id } });
const personal = await prisma.workspace.create({ data: { name: "Home", slug: "home-pf", type: "PERSONAL", ownerId: owner.id } });
const custWs = await prisma.workspace.create({ data: { name: "Customer Shop", slug: "cust-pf", type: "BUSINESS", ownerId: customer.id } });
for (const w of [ws, personal]) await prisma.workspaceMember.create({ data: { workspaceId: w.id, userId: owner.id, role: "OWNER", status: "ACTIVE" } });
await prisma.workspaceMember.create({ data: { workspaceId: custWs.id, userId: customer.id, role: "OWNER", status: "ACTIVE" } });
await prisma.workspaceMember.create({ data: { workspaceId: ws.id, userId: plain.id, role: "MEMBER", status: "ACTIVE" } });

const fakeAiProduct = (name, over = {}) => ({
  name,
  niche: "Home gadgets",
  audience: ["Young families in HDB flats"],
  factors: Object.fromEntries(rules.FACTOR_KEYS.map((k) => [k, { score: 7, reason: "Looks good from what is known." }])),
  angles: ["Keeps the room tidy in seconds.", "Small enough for any HDB corner.", "A gift that gets used every day."],
  hooks: ["Watch this mess vanish.", "I tried this for a week.", "The thing my mum asked about."],
  searchTerm: "cable organiser box",
  ...over,
});
const fakeAi = (reply) => ({
  resolveProvider: async () => ({ providerType: "ANTHROPIC", config: {}, adapter: { generate: async () => ({ text: typeof reply === "string" ? reply : JSON.stringify(reply) }) } }),
  fetchText: async (url) => (url.endsWith("/robots.txt") ? { status: 200, text: "User-agent: *\nDisallow:\n" } : { status: 200, text: "<html>prices load in the browser</html>" }),
  now: new Date("2026-12-01T02:00:00Z"),
});

try {
  // ------------------------------------------------------------ scoring
  await check("11 factors in the Owner's order, weights add up to 100", () => {
    assert.deepEqual(rules.FACTORS.map((f) => f.key), [
      "demand", "problem_solving", "perceived_value", "margin", "marketing_potential", "competition",
      "saturation", "trend_momentum", "audience_size", "content_potential", "ease_of_sourcing",
    ]);
    assert.equal(rules.FACTORS.reduce((a, f) => a + f.weight, 0), 100);
  });

  await check("score: points = weight x score / 10, total rounded; all 10s = 100, all 0s = 0; missing or out of range = no score", () => {
    const all = (n) => Object.fromEntries(rules.FACTOR_KEYS.map((k) => [k, n]));
    assert.equal(rules.computeScore(all(10)).total, 100);
    assert.equal(rules.computeScore(all(0)).total, 0);
    assert.equal(rules.computeScore(all(5)).total, 50);
    const neck = { demand: 8, problem_solving: 8, perceived_value: 6, margin: 5, marketing_potential: 7, competition: 3, saturation: 3, trend_momentum: 4, audience_size: 8, content_potential: 7, ease_of_sourcing: 9 };
    const s = rules.computeScore(neck);
    assert.equal(s.total, 61);
    assert.equal(s.factors.find((f) => f.key === "margin").points, 7);
    const missing = { ...neck };
    delete missing.margin;
    assert.equal(rules.computeScore(missing), null);
    assert.equal(rules.computeScore({ ...neck, demand: 11 }), null);
    assert.equal(rules.computeScore({ ...neck, demand: -1 }), null);
  });

  await check("verdict bands: 75+ Strong pick, 60+ Test small, 45+ Hold, else Skip", () => {
    assert.deepEqual([90, 75, 74, 60, 59, 45, 44, 0].map(rules.verdictFor), ["GO", "GO", "TEST", "TEST", "HOLD", "HOLD", "SKIP", "SKIP"]);
    assert.equal(rules.VERDICT_LABEL.TEST, "Test small");
  });

  await check("Shopee SG fees from the fee config match the fee file's worked example (S$19.90: fees S$5.84, profit S$3.61, 18.1%)", async () => {
    const fees = (await import("../lib/nexus/product-finder/fees.ts"));
    const f = fees.shopeeFees(19.9);
    assert.deepEqual(f.lines.map((l) => l.amount), [2.82, 0.72, 2.3], "commission, transaction fee (rounded up), SPX under 1 kg");
    assert.equal(f.total, 5.84);
    assert.ok(f.lines.every((l) => l.url.startsWith("https://seller.shopee.sg/edu/article/")), "every fee line links to Shopee's own page");
    assert.equal(fees.SHOPEE_SG_FEES.checkedOn, "2026-12-01");
    assert.equal(fees.shopeeFees(19.9, { newSeller: true }).total, 3.02, "0% commission in the first 120 days");
    assert.equal(fees.shopeeFees(1000, { electronicsCap: true }).lines[0].amount, 60, "electronics commission capped at S$60");
    assert.equal(fees.shopeeFees(19.9, { tier: "1 to 5 kg" }).lines[2].amount, 3.21);
    const m = rules.marginFor({ sell: 19.9, cost: 7.95, shipping: 2, packaging: 0.5 });
    assert.equal(m.profit, 3.61);
    assert.equal(m.marginPct, 18.1);
    assert.equal(m.newSeller.profit, 6.43);
    assert.equal(m.newSeller.marginPct, 32.3);
    assert.ok(!fs.readFileSync(path.join(PROJECT, "lib/nexus/product-finder/rules.ts"), "utf8").includes("feePct: 15"), "no flat 15% left");
    assert.equal(rules.sgd(-8.59), "minus S$8.59");
    assert.equal(rules.sgd(null), "Not checked");
  });

  // ------------------------------------------------------------ seed
  await check("the researcher's real seed file loads: 3 products, scores match the file's own totals, labels kept", async () => {
    if (!realSeed) {
      console.log("   (real seed file not on this PC: checked with the missing-file test below instead)");
      return;
    }
    const { drafts, problems } = rules.parseSeed(realSeed);
    assert.deepEqual(problems, [], "no problems in the real file");
    assert.deepEqual(drafts.map((d) => [d.slug, d.score]), seedTotals);
    const neck = drafts[0];
    assert.equal(neck.verdict, rules.verdictFor(neck.score));
    assert.equal(neck.data.factors.length, 11);
    assert.ok(neck.data.factors.every((f) => f.basis === "estimate"), "factor scores are labelled estimate");
    assert.ok(neck.data.retail.some((r) => r.status === "checked" && r.url?.startsWith("https://www.lazada.sg/")), "a checked Lazada price with its link");
    assert.ok(neck.data.retail.some((r) => r.status === "not_checked"), "a not-checked source stays not checked");
    assert.ok(neck.data.suppliers.some((s) => s.status === "seen_on_page" && s.priceSgd > 0 && s.url));
    assert.ok(neck.data.suppliers.filter((s) => s.status === "not_checked").every((s) => s.priceSgd === null), "no price on a not-checked supplier");
    assert.equal(neck.data.margin.profit.value, 3.61, "real Shopee fees, not a flat 15%");
    assert.equal(neck.data.margin.fee.value, 5.84);
    assert.equal(neck.data.margin.fees.lines.length, 3);
    assert.equal(neck.data.margin.shipping.basis, "estimate");
    assert.equal(neck.data.angles.length, 3);
    assert.equal(neck.data.hooks.length, 3);
    assert.ok(drafts[2].data.guardrail, "red-light panel keeps its health-claim rule");
    assert.equal(drafts[2].data.margin.profit.value < 0, true, "a loss stays a loss");
    assert.ok(neck.data.notChecked.length > 0, "sources not checked are listed");
  });

  await check("seed missing: the 3 examples show as research pending, with no numbers at all", async () => {
    const r = await service.loadSeed(ws.id, seedDeps(null));
    assert.equal(r.seedFound, false);
    const rows = await prisma.finderProduct.findMany({ where: { workspaceId: ws.id } });
    assert.equal(rows.length, 3);
    for (const row of rows) {
      assert.equal(row.status, "PENDING");
      assert.equal(row.score, null);
      assert.equal(row.priceLow, null);
      const d = JSON.parse(row.dataJson);
      assert.equal(d.margin, null);
      assert.deepEqual(d.suppliers, []);
      assert.deepEqual(d.factors, []);
    }
  });

  await check("seed broken: problems are reported, nothing is invented; a total that does not add up is corrected", async () => {
    assert.deepEqual(rules.parseSeed({ nope: 1 }).drafts, []);
    if (!realSeed) return;
    const copy = structuredClone(realSeed);
    copy.products[0].score.total = 80;
    copy.products[1].score.factors = copy.products[1].score.factors.slice(0, 5);
    const r = rules.parseSeed(copy);
    assert.equal(r.drafts.length, 2, "the product with 5 factors is left out");
    assert.equal(r.drafts[0].score, seedTotals[0][1], "NEXUS shows the real sum, not the file's 80");
    assert.equal(r.problems.length, 2);
  });

  await check("seed found: pending examples are replaced by the real research", async () => {
    if (!realSeed) return;
    const r = await service.loadSeed(ws.id, seedDeps(realSeed));
    assert.equal(r.loaded, 3);
    const rows = await prisma.finderProduct.findMany({ where: { workspaceId: ws.id }, orderBy: { score: "desc" } });
    assert.deepEqual(rows.map((x) => [x.status, x.score]), [...seedTotals].sort((a, b) => b[1] - a[1]).map(([, s]) => ["READY", s]));
    // A later missing file keeps the last real research (it does not go back to pending).
    await service.loadSeed(ws.id, seedDeps(null));
    assert.equal((await prisma.finderProduct.count({ where: { workspaceId: ws.id, status: "READY" } })), 3);
  });

  // ------------------------------------------------------------ switch
  await check("switch: the Owner sees it; a desktop customer (admin of their own PC) and a plain user do not", async () => {
    assert.equal(rules.isNexusOwner(owner), false, "reserved names cannot grant privileges");
    assert.equal(rules.isNexusOwner(owner, [owner.id]), true);
    assert.equal(rules.isNexusOwner(customer), false, "admin alone is not the Owner");
    assert.equal(rules.isNexusOwner({ ...owner, isAdmin: false }, [owner.id]), false, "the Owner's name without admin is not enough");
    assert.equal(rules.isNexusOwner({ isAdmin: true, email: "SKAIORG24@gmail.com" }), false);
    assert.equal(rules.isNexusOwner(customer, rules.ownerIdsFrom("pf_customer, x")), true, "NEXUS_OWNER_IDS can add an id");
    assert.deepEqual(await service.finderAccess(owner), { allowed: true, mode: "OWNER", canSwitch: true });
    assert.deepEqual(await service.finderAccess(customer), { allowed: false, mode: "OWNER", canSwitch: false });
    await rejects(service.listProducts(customer, custWs.id, {}, seedDeps(null)), 404, "customer");
    await rejects(service.listProducts(plain, ws.id, {}, seedDeps(null)), 404, "plain member");
    await rejects(service.setFinderMode(customer, "OWNER"), 404, "customer cannot switch");
    assert.equal(await prisma.featureSwitch.count(), 0, "nothing written");
  });

  await check("switch OFF hides it from the Owner too; ON brings it back; the customer stays off", async () => {
    assert.equal((await service.setFinderMode(owner, "OFF")).allowed, false);
    await rejects(service.listProducts(owner, ws.id, {}, seedDeps(null)), 403, "owner while off");
    assert.equal((await service.setFinderMode(owner, "OWNER")).allowed, true);
    assert.equal((await service.finderAccess(customer)).allowed, false);
  });

  await check("the API never tells a non-owner about the switch, and the pages return not found", () => {
    const access = fs.readFileSync(path.join(PROJECT, "app/api/product-finder/access/route.ts"), "utf8");
    assert.match(access, /access\.canSwitch \? access : \{ allowed: false, mode: null, canSwitch: false \}/);
    for (const p of ["app/app/w/[workspaceId]/product-finder/page.tsx", "app/app/w/[workspaceId]/product-finder/[productId]/page.tsx"]) {
      assert.match(fs.readFileSync(path.join(PROJECT, p), "utf8"), /notFound\(\)/, p);
    }
    const nav = fs.readFileSync(path.join(PROJECT, "components/nexus/WorkspaceSubpageHeader.tsx"), "utf8");
    assert.match(nav, /finderVisible/);
  });

  // ------------------------------------------------------------ filters, dashboard, saved
  const extra = [
    { slug: "demo-a", name: "Demo cable box", niche: "Home gadgets", score: 70, saturation: "low", priceLow: 10, priceHigh: 20 },
    { slug: "demo-b", name: "Demo pet brush", niche: "Pets", score: 40, saturation: "high", priceLow: null, priceHigh: null },
  ];
  for (const e of extra) {
    await prisma.finderProduct.create({ data: { workspaceId: ws.id, origin: "AI", status: "READY", verdict: rules.verdictFor(e.score), dataJson: "{}", ...e } });
  }
  const pend = await prisma.finderProduct.create({ data: { workspaceId: ws.id, origin: "SEED", status: "PENDING", slug: "demo-pending", name: "Demo pending lamp", niche: "Home gadgets", dataJson: "{}" } });

  await check("dashboard: at most 10, best score first, research-pending last", async () => {
    const v = await service.listProducts(owner, ws.id, {}, seedDeps(realSeed));
    assert.ok(v.items.length <= 10);
    const scores = v.items.filter((i) => i.status === "READY").map((i) => i.score);
    assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
    assert.equal(v.items.at(-1).status, "PENDING");
    for (let i = 0; i < 12; i += 1) {
      await prisma.finderProduct.create({ data: { workspaceId: ws.id, origin: "AI", status: "READY", slug: `bulk-${i}`, name: `Demo bulk ${i}`, niche: "Bulk", score: 30 + i, verdict: "SKIP", dataJson: "{}" } });
    }
    assert.equal((await service.listProducts(owner, ws.id, {}, seedDeps(realSeed))).items.length, 10);
  });

  await check("filters: text, niche, saturation, min score; a price filter never matches a price that was not checked", async () => {
    const f = async (x) => (await service.listProducts(owner, ws.id, x, seedDeps(realSeed)));
    assert.deepEqual((await f({ q: "cable" })).items.map((i) => i.slug), ["demo-a"]);
    assert.deepEqual((await f({ niche: "pets" })).items.map((i) => i.slug), ["demo-b"]);
    assert.ok((await f({ minScore: 60 })).items.every((i) => i.score >= 60));
    assert.deepEqual((await f({ saturation: "low", niche: "home" })).items.map((i) => i.slug), ["demo-a"]);
    const priced = await f({ minPrice: 5, maxPrice: 25 });
    assert.ok(priced.items.every((i) => i.priceLow !== null), "only checked prices");
    assert.ok(!priced.items.some((i) => i.slug === "demo-b"));
    assert.ok(priced.hiddenNoPrice >= 13, "unpriced ones are counted, not guessed");
    assert.ok(priced.hiddenPending >= 1, "pending ones are counted");
    assert.ok(priced.items.some((i) => i.slug === "demo-a"));
    assert.ok(!(await f({ minPrice: 21 })).items.some((i) => i.slug === "demo-a"), "range 10 to 20 does not match 21+");
    assert.throws(() => rules.Filters.parse({ minScore: 101 }));
    assert.throws(() => rules.Filters.parse({ saturation: "huge" }));
    assert.throws(() => rules.Filters.parse({ sneaky: 1 }), "unknown filters are refused");
    const q = rules.filtersFromQuery(new URLSearchParams("q=fan&minPrice=10&saturation=low&minScore="));
    assert.deepEqual(q, { q: "fan", minPrice: 10, saturation: "low" });
  });

  await check("saved: per person, save twice is one row, unsave removes it, another workspace's product is refused", async () => {
    const a = await prisma.finderProduct.findFirst({ where: { workspaceId: ws.id, slug: "demo-a" } });
    await service.setSaved(owner, ws.id, a.id, true);
    await service.setSaved(owner, ws.id, a.id, true);
    assert.equal(await prisma.finderSaved.count({ where: { productId: a.id } }), 1);
    assert.deepEqual((await service.listSaved(owner, ws.id)).map((p) => p.slug), ["demo-a"]);
    assert.equal((await service.listProducts(owner, ws.id, { q: "cable" }, seedDeps(null))).items[0].saved, true);
    await service.setSaved(owner, ws.id, a.id, false);
    assert.deepEqual(await service.listSaved(owner, ws.id), []);
    await rejects(service.setSaved(owner, personal.id, a.id, true), 404, "product from another workspace");
  });

  // ------------------------------------------------------------ AI part
  await check("AI lines with prices, money, percentages or health claims are dropped; a product left with fewer than 3 is dropped", () => {
    assert.equal(rules.aiLineAllowed("Arrive at work dry."), true);
    for (const bad of ["Only S$19.90!", "Costs $5 to make", "50% margin", "Relieves back pain", "Treats acne fast", "SGD 20 each"]) assert.equal(rules.aiLineAllowed(bad), false, bad);
    const raw = {
      products: [
        fakeAiProduct("Demo good one"),
        fakeAiProduct("Demo pricey", { angles: ["Only S$9.90", "Good", "Fine angle here", "Another fine angle"] }),
        fakeAiProduct("Demo health", { hooks: ["It heals joints", "x hook one", "x hook two"] }),
        { name: "broken" },
      ],
    };
    const { products, dropped } = rules.checkAiProducts(raw);
    assert.deepEqual(products.map((p) => p.name), ["Demo good one"], "price and health lines leave too few angles or hooks");
    assert.equal(dropped, 3);
    const kept = rules.checkAiProducts({ products: [fakeAiProduct("Demo kept", { angles: ["Only S$9.90 today", "Angle one is fine", "Angle two is fine", "Angle three is fine"] })] }).products[0];
    assert.deepEqual(kept.angles, ["Angle one is fine", "Angle two is fine", "Angle three is fine"], "the price line is dropped, the rest kept");
    assert.equal(rules.checkAiProducts(null).products.length, 0);
    assert.deepEqual(rules.parseAiJson('here: {"products":[]} thanks'), { products: [] });
  });

  await check("an AI product has no price, cost, margin or product link unless the live check read one", () => {
    const v = rules.checkAiProducts({ products: [fakeAiProduct("Demo cable tidy")] }).products[0];
    const empty = { retail: [{ platform: "Lazada SG", status: "not_checked", checkedOn: "2026-12-01", url: null, sampleSize: null, min: null, median: null, max: null, note: "x" }], suppliers: [] };
    const d = rules.aiProductToDraft(v, empty, "2026-12-01");
    assert.equal(d.priceLow, null);
    assert.equal(d.data.margin, null);
    assert.equal(d.data.priceBand, null);
    assert.ok(d.data.factors.every((f) => f.basis === "estimate"));
    assert.equal(d.score, 70);
    assert.match(d.data.supplierSearchUrl, /^https:\/\/www\.aliexpress\.com\/w\/wholesale-cable-organiser-box\.html$/, "a search page, not a made-up product page");
    const withPrices = rules.aiProductToDraft(v, {
      retail: [{ platform: "Lazada SG", status: "checked", checkedOn: "2026-12-01", url: "https://www.lazada.sg/catalog/?q=x", sampleSize: 3, min: 8, median: 12, max: 20, note: null }],
      suppliers: [{ source: "AliExpress", title: "t", priceSgd: 3, priceOriginal: 3, currency: "SGD", moq: null, soldLabel: null, url: "https://www.aliexpress.com/w/wholesale-x.html", status: "seen_on_page", note: null, checkedOn: "2026-12-01" }],
    }, "2026-12-01");
    assert.deepEqual([withPrices.priceLow, withPrices.priceHigh], [8, 20]);
    assert.equal(withPrices.data.margin.profit.value, 4.54, "S$12 - S$3 - Shopee fees S$4.46");
    assert.equal(withPrices.data.margin.fees.lines.length, 3, "real Shopee fee lines");
    assert.equal(withPrices.data.margin.shipping.basis, "not_checked", "inbound shipping not guessed");
  });

  await check("Find products: no AI connected = nothing added; a bad answer = nothing added; a good one is stored, seed never overwritten", async () => {
    const before = await prisma.finderProduct.count({ where: { workspaceId: ws.id } });
    const noAi = await research.findProducts(owner, ws.id, {}, { ...fakeAi({}), resolveProvider: async () => { throw new Error("none"); } });
    assert.equal(noAi.outcome, "NO_AI");
    const det = await research.findProducts(owner, ws.id, {}, { ...fakeAi({}), resolveProvider: async () => ({ providerType: "DETERMINISTIC", adapter: {}, config: {} }) });
    assert.equal(det.outcome, "NO_AI", "the built-in template engine is not an AI");
    assert.equal((await research.findProducts(owner, ws.id, {}, fakeAi("sorry, no JSON"))).outcome, "AI_FAILED");
    assert.equal(await prisma.finderProduct.count({ where: { workspaceId: ws.id } }), before);
    const seedName = realSeed ? "Portable neck fan (bladeless, rechargeable)" : "Demo skip";
    const found = await research.findProducts(owner, ws.id, { niche: "Home" }, fakeAi({ products: [fakeAiProduct("Demo desk fan clip"), fakeAiProduct(seedName)] }));
    assert.equal(found.outcome, "FOUND");
    const row = await prisma.finderProduct.findUnique({ where: { id: found.productIds[0] } });
    assert.equal(row.origin, "AI");
    assert.equal(row.priceLow, null, "page showed no prices: not checked");
    const d = JSON.parse(row.dataJson);
    assert.equal(d.retail.find((r) => r.platform === "Lazada SG").status, "not_checked");
    assert.ok(d.retail.find((r) => r.platform === "Shopee SG").note.includes("login"));
    if (realSeed) {
      const seedRow = await prisma.finderProduct.findFirst({ where: { workspaceId: ws.id, slug: "portable-neck-fan-bladeless-rechargeable" } });
      const neck = await prisma.finderProduct.findFirst({ where: { workspaceId: ws.id, slug: "portable-neck-fan" } });
      assert.equal(neck.origin, "SEED", "seed product unchanged");
      assert.equal(neck.score, seedTotals[0][1]);
      assert.ok(seedRow === null || seedRow.origin === "AI");
    }
    assert.equal((await prisma.finderSearch.count({ where: { workspaceId: ws.id } })), 4);
    await rejects(research.findProducts(customer, custWs.id, {}, fakeAi({ products: [] })), 404, "customer cannot run it");
  });

  // ------------------------------------------------------------ live check
  await check("robots.txt: our group or *, longest rule wins, wildcards; AliExpress-style /wholesale* is blocked", () => {
    const robots = "User-agent: *\nDisallow: /wholesale*\nDisallow: /private/\nAllow: /private/ok\n\nUser-agent: BadBot\nDisallow: /\n";
    assert.equal(live.robotsAllows(robots, "https://x.test/w/wholesale-fan.html"), true);
    assert.equal(live.robotsAllows(robots, "https://x.test/wholesale-fan.html"), false);
    assert.equal(live.robotsAllows(robots, "https://x.test/private/a"), false);
    assert.equal(live.robotsAllows(robots, "https://x.test/private/ok"), true);
    assert.equal(live.robotsAllows("User-agent: nexus-productfinder\nDisallow: /\nUser-agent: *\nAllow: /", "https://x.test/a"), false, "a rule naming us wins");
    assert.equal(live.robotsAllows("User-agent: *\nDisallow: /*.json$", "https://x.test/a.json"), false);
    assert.equal(live.robotsAllows("User-agent: *\nDisallow: /*.json$", "https://x.test/a.json5"), true);
    assert.equal(live.robotsAllows("", "https://x.test/a"), true);
  });

  await check("live check: blocked by robots, unreachable, or no readable prices = not checked; SGD structured data = checked", async () => {
    const jsonLd = (prices) => `<script type="application/ld+json">${JSON.stringify({ "@type": "ItemList", itemListElement: prices.map((p) => ({ "@type": "Product", offers: { "@type": "Offer", price: String(p), priceCurrency: "SGD" } })) })}</script>`;
    const pages = (robots, page) => async (url) => (url.endsWith("/robots.txt") ? robots : page);
    const run = (fetchText) => live.liveCheck("neck fan", { fetchText, today: "2026-12-01" });
    let r = await run(pages({ status: 200, text: "User-agent: *\nDisallow: /catalog\n" }, { status: 200, text: jsonLd([1, 2, 3]) }));
    assert.equal(r.retail[0].status, "not_checked");
    assert.match(r.retail[0].note, /robots\.txt/);
    r = await run(pages(null, null));
    assert.equal(r.retail[0].status, "not_checked", "robots unreachable: do not guess");
    r = await run(pages({ status: 404, text: "" }, { status: 200, text: "<div>S$9.90</div>" }));
    assert.equal(r.retail[0].status, "not_checked", "a price in plain text is not read");
    r = await run(pages({ status: 200, text: "" }, { status: 200, text: jsonLd([12.9, 19.33, 28.9, 59]) }));
    assert.equal(r.retail[0].status, "checked");
    assert.deepEqual([r.retail[0].min, r.retail[0].median, r.retail[0].max], [12.9, 24.12, 59]);
    assert.equal(r.suppliers[0].status, "seen_on_page");
    const usd = `<script type="application/ld+json">${JSON.stringify({ offers: [{ price: "5", priceCurrency: "USD" }, { price: "6", priceCurrency: "USD" }, { price: "7", priceCurrency: "USD" }] })}</script>`;
    r = await run(pages({ status: 200, text: "" }, { status: 200, text: usd }));
    assert.equal(r.retail[0].status, "not_checked", "other currencies are not converted by guess");
    for (const site of ["Shopee SG", "TikTok Shop SG", "Amazon"]) assert.equal(r.retail.find((x) => x.platform === site).status, "not_checked");
    for (const site of ["1688", "Alibaba"]) assert.equal(r.suppliers.find((x) => x.source === site).status, "not_checked");
  });

  await check("cleanLink keeps only plain http(s) links", () => {
    assert.equal(rules.cleanLink("javascript:alert(1)"), null);
    assert.equal(rules.cleanLink("https://user:pw@x.test/"), null);
    assert.equal(rules.cleanLink("file:///c:/x"), null);
    assert.equal(rules.cleanLink("https://www.lazada.sg/products/pdp-i1.html"), "https://www.lazada.sg/products/pdp-i1.html");
  });

  // ------------------------------------------------------------ supplier email: approval only
  const neckOrDemo = await prisma.finderProduct.findFirst({ where: { workspaceId: ws.id, status: "READY", origin: realSeed ? "SEED" : "AI" }, orderBy: { score: "desc" } });
  const message = { to: "supplier@example.com", subject: "Enquiry: samples", body: "Hello, could you send your price for 50 and 100 pieces? Thank you." };

  await check("supplier draft asks for numbers and states none; drafting sends nothing", async () => {
    const before = await prisma.pendingAction.count();
    const d = await service.draftSupplierMessage(owner, ws.id, neckOrDemo.id);
    assert.equal(d.status, "DRAFT");
    assert.match(d.body, /price per piece for 50, 100 and 300 pieces/);
    assert.ok(!/S\$|\$\d|USD/.test(d.body), "no prices in the draft");
    assert.match(d.body, /Demo Gadget Shop/);
    assert.equal(await prisma.pendingAction.count(), before);
  });

  await check("Send for approval without Gmail connected: refused, nothing queued or recorded", async () => {
    let called = 0;
    await rejects(service.queueSupplierEmail(owner, ws.id, neckOrDemo.id, message, { executeTool: async () => { called += 1; } }), 409, "no gmail");
    assert.equal(called, 0);
    assert.equal(await prisma.finderSupplierMessage.count({ where: { status: "WAITING_APPROVAL" } }), 0);
  });

  const gmailDef = await prisma.connectorDefinition.create({ data: { key: "google_gmail", name: "Gmail (Google Workspace)", description: "test", category: "PRODUCTIVITY", authType: "OAUTH2", status: "ACTIVE" } });
  const gmail = await prisma.connectorConnection.create({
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

  await check("Send for approval through the REAL connector service: queued as a PENDING Gmail send, no network call, nothing sent", async () => {
    const calls = [];
    const netBefore = netCalls;
    const res = await service.queueSupplierEmail(owner, ws.id, neckOrDemo.id, message, {
      executeTool: (call) => {
        calls.push(call);
        return connectorService.executeTool(call);
      },
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].toolKey, "gmail.send_message");
    assert.equal(calls[0].connectionId, gmail.id);
    assert.equal(calls[0].approvedActionId, undefined, "Product Finder never passes an approval");
    const pa = await prisma.pendingAction.findUnique({ where: { id: res.pendingActionId } });
    assert.equal(pa.status, "PENDING");
    assert.equal(pa.toolKey, "gmail.send_message");
    assert.deepEqual(JSON.parse(pa.inputJson), { to: message.to, subject: message.subject, bodyText: message.body });
    assert.equal(netCalls, netBefore, "Gmail was never called");
    const row = await prisma.finderSupplierMessage.findFirst({ where: { pendingActionId: pa.id } });
    assert.equal(row.status, "WAITING_APPROVAL");
  });

  await check("if the send tool ever came back without an approval ticket, NEXUS reports a failure and records nothing", async () => {
    const before = await prisma.finderSupplierMessage.count();
    await rejects(
      service.queueSupplierEmail(owner, ws.id, neckOrDemo.id, message, { executeTool: async () => ({ success: true, status: "SUCCESS", data: {} }) }),
      502,
      "no ticket"
    );
    assert.equal(await prisma.finderSupplierMessage.count(), before);
    await assert.rejects(service.queueSupplierEmail(owner, ws.id, neckOrDemo.id, { ...message, to: "not-an-email" }, { executeTool: async () => ({}) }));
  });

  await check("the route only ever calls executeTool without an approval id", () => {
    const route = fs.readFileSync(path.join(PROJECT, "app/api/workspaces/[workspaceId]/product-finder/[productId]/route.ts"), "utf8");
    assert.match(route, /executeTool: \(call\) => connectorService\.executeTool\(call\)/);
    assert.ok(!/approvedActionId/.test(route));
    const svc = fs.readFileSync(path.join(PROJECT, "lib/nexus/product-finder/service.ts"), "utf8");
    assert.ok(!/approvedActionId|__nexus_approved/.test(svc));
  });

  // ------------------------------------------------------------ Business Systems and the reel brief
  await check("Send to Business Systems: angles and hooks to Marketing, suppliers to Operations, price and margin to Finance; shown on the cards", async () => {
    const r = await service.sendToSystems(owner, ws.id, neckOrDemo.id);
    assert.deepEqual(r.sent.map((x) => x.systemKey), ["marketing", "operations", "finance"]);
    await service.sendToSystems(owner, ws.id, neckOrDemo.id);
    assert.equal(await prisma.finderHandoff.count({ where: { productId: neckOrDemo.id } }), 3, "sending again updates, no duplicates");
    await systems.applyStandardVersion(owner.id, ws.id);
    const page = await systems.getSystemsPage(owner.id, ws.id);
    const card = (k) => page.systems.find((x) => x.key === k).fromFinder;
    assert.equal(card("marketing").length, 1);
    assert.equal(card("marketing")[0].items.filter((i) => i.label.startsWith("Angle")).length, 3);
    assert.equal(card("marketing")[0].items.filter((i) => i.label.startsWith("Video hook")).length, 3);
    assert.ok(card("finance")[0].items.some((i) => i.label === "Margin"));
    assert.ok(card("operations")[0].items.length > 0);
    assert.equal(card("sales").length, 0);
    assert.equal(card("hr").length, 0);
    await rejects(service.sendToSystems(owner, ws.id, pend.id), 409, "pending product");
  });

  await check("red-light panel: the health-claim rule travels to Marketing and into the brief", async () => {
    if (!realSeed) return;
    const red = await prisma.finderProduct.findFirst({ where: { workspaceId: ws.id, slug: "foldable-red-light-panel" } });
    const h = rules.handoffsFor(red.name, JSON.parse(red.dataJson));
    assert.ok(h[0].items.some((i) => i.label === "Rule"));
    const brief = rules.reelBrief({ ...red, data: JSON.parse(red.dataJson) }, "2026-12-01");
    assert.match(brief, /Any health or medical claim/);
  });

  await check("Make videos: writes PRODUCT-BRIEFS/<slug>/brief.md for Ravi (a brief, not a video); pending products are refused", async () => {
    const r = await service.writeReelBrief(owner, ws.id, neckOrDemo.id, { dir: BRIEFS, now: new Date("2026-12-01T02:00:00Z") });
    assert.equal(r.path, path.join(BRIEFS, neckOrDemo.slug, "brief.md"));
    const text = fs.readFileSync(r.path, "utf8");
    assert.match(text, /This is a brief only\. No video has been made\./);
    assert.match(text, /## Video hooks/);
    assert.match(text, /\r\n/, "CRLF like the rest of the Owner's files");
    assert.equal(service.briefPathFor("../../evil"), path.join(BRIEFS, "evil", "brief.md"), "no way out of the briefs folder");
    await rejects(service.writeReelBrief(owner, ws.id, pend.id, { dir: BRIEFS }), 409, "pending");
    assert.equal(fs.readdirSync(BRIEFS).length, 1);
  });

  await check("detail view: sources, labels, sent-to list, waiting supplier email, Gmail state", async () => {
    const d = await service.getProduct(owner, ws.id, neckOrDemo.id);
    assert.equal(d.sentTo.length, 3);
    assert.equal(d.gmailConnected, true);
    assert.ok(d.supplierMessages.some((m) => m.status === "WAITING_APPROVAL"));
    await rejects(service.getProduct(owner, personal.id, neckOrDemo.id), 404, "other workspace");
  });

  await check("words: no em-dash in anything a user reads; every source file is CRLF", () => {
    const files = [
      "lib/nexus/product-finder/rules.ts",
      "lib/nexus/product-finder/service.ts",
      "lib/nexus/product-finder/research.ts",
      "lib/nexus/product-finder/live-check.ts",
      "components/nexus/product-finder/parts.tsx",
      "components/nexus/product-finder/finder.module.css",
      "app/app/w/[workspaceId]/product-finder/ProductFinderClient.tsx",
      "app/app/w/[workspaceId]/product-finder/[productId]/ProductDetailClient.tsx",
    ];
    for (const f of files) {
      const t = fs.readFileSync(path.join(PROJECT, f), "utf8");
      assert.ok(!t.includes("\u2014"), `${f}: no em-dash`);
      assert.ok(!/[^\r]\n/.test(t), `${f}: CRLF`);
    }
  });

  assert.equal(netCalls, 0, "no test reached the network");
  console.log(`\n${passed} checks passed.`);
} finally {
  globalThis.fetch = realFetch;
  await prisma.$disconnect();
  fs.rmSync(BRIEFS, { recursive: true, force: true });
}
