import { z } from "zod";
import { SHOPEE_SG_FEES, profitAfterFees, shopeeFees, type FeeLine, type ShippingTier } from "./fees";

/**
 * Winning Product Finder: pure rules, no server imports, so the pages, the API and the tests share them.
 * The 11 factors and their weights (total 100), the score and verdict, filters, the research seed
 * format, what goes to Business Systems, the supplier message and the reel brief for Ravi.
 *
 * The hard rule (Owner, 1 Dec 2026): every number shows its source, or "estimate", or "not checked".
 * Prices, supplier costs and links only ever come from a source (the researcher's seed file or a
 * public page NEXUS was allowed to read). The AI gives judgement only (factor scores, audience,
 * angles, hooks), and all of that is labelled "estimate".
 *   npm run test:product-finder
 */

// ---------------------------------------------------------------- factors and score

export const FACTORS = [
  { key: "demand", label: "Demand", weight: 12 },
  { key: "problem_solving", label: "Problem-solving", weight: 8 },
  { key: "perceived_value", label: "Perceived value", weight: 8 },
  { key: "margin", label: "Margin", weight: 14 },
  { key: "marketing_potential", label: "Marketing potential", weight: 8 },
  { key: "competition", label: "Competition", weight: 10 },
  { key: "saturation", label: "Saturation", weight: 8 },
  { key: "trend_momentum", label: "Trend momentum", weight: 8 },
  { key: "audience_size", label: "Audience size", weight: 8 },
  { key: "content_potential", label: "Content potential", weight: 8 },
  { key: "ease_of_sourcing", label: "Ease of sourcing", weight: 8 },
] as const;
export type FactorKey = (typeof FACTORS)[number]["key"];
export const FACTOR_KEYS = FACTORS.map((f) => f.key) as FactorKey[];
/** For these two, a higher score means less crowded. */
export const LESS_CROWDED_IS_HIGHER: FactorKey[] = ["competition", "saturation"];

/** observed = seen on the page; search_snippet_only = seen in a search result, page not opened. */
export const BASES = ["observed", "search_snippet_only", "estimate", "not_checked"] as const;
export type Basis = (typeof BASES)[number];
export const BASIS_LABEL: Record<Basis, string> = {
  observed: "Source",
  search_snippet_only: "Search result only",
  estimate: "Estimate",
  not_checked: "Not checked",
};

export interface FactorScore {
  key: FactorKey;
  label: string;
  weight: number;
  /** 0 to 10, a judgement from the evidence. */
  score: number;
  points: number;
  reason: string;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** points = weight x score / 10. The total is out of 100. Null unless all 11 factors have a 0 to 10 score. */
export function computeScore(scores: Partial<Record<FactorKey, number>>): { total: number; factors: Array<{ key: FactorKey; weight: number; score: number; points: number }> } | null {
  const factors = [];
  for (const f of FACTORS) {
    const s = scores[f.key];
    if (typeof s !== "number" || !Number.isFinite(s) || s < 0 || s > 10) return null;
    factors.push({ key: f.key, weight: f.weight, score: s, points: round1((f.weight * s) / 10) });
  }
  const sum = FACTORS.reduce((acc, f) => acc + (f.weight * (scores[f.key] as number)) / 10, 0);
  return { total: Math.round(sum), factors };
}

export const VERDICTS = ["GO", "TEST", "HOLD", "SKIP"] as const;
export type Verdict = (typeof VERDICTS)[number];
export const VERDICT_LABEL: Record<Verdict, string> = { GO: "Strong pick", TEST: "Test small", HOLD: "Hold", SKIP: "Skip" };
export const VERDICT_PLAIN: Record<Verdict, string> = {
  GO: "Scores well on most factors. Worth ordering samples.",
  TEST: "Worth a small test with a clear angle.",
  HOLD: "Weak on something important. Wait or change the plan.",
  SKIP: "Too many weak factors. Look elsewhere.",
};
export function verdictFor(score: number): Verdict {
  if (score >= 75) return "GO";
  if (score >= 60) return "TEST";
  if (score >= 45) return "HOLD";
  return "SKIP";
}

// ---------------------------------------------------------------- product card data

export interface SourcedText {
  text: string;
  basis: Basis;
  url?: string | null;
}
export interface RetailPrice {
  platform: string;
  status: "checked" | "partial" | "not_checked";
  checkedOn: string | null;
  url: string | null;
  sampleSize: number | null;
  min: number | null;
  median: number | null;
  max: number | null;
  note: string | null;
}
export interface SupplierOffer {
  source: string;
  title: string | null;
  priceSgd: number | null;
  /** The top of a price range ("14.49-15.69" in the source). Null for a single price. */
  priceSgdHigh?: number | null;
  priceOriginal: number | null;
  priceOriginalHigh?: number | null;
  currency: string | null;
  moq: number | null;
  soldLabel: string | null;
  url: string | null;
  status: "seen_on_page" | "search_snippet_only" | "not_checked";
  note: string | null;
  checkedOn: string | null;
}
export interface MoneyLine {
  value: number | null;
  basis: Basis;
  note?: string | null;
}
export interface MarginView {
  sellPrice: MoneyLine;
  unitCost: MoneyLine & { source?: string | null };
  shipping: MoneyLine;
  feePct: number | null;
  fee: MoneyLine;
  /** Shopee SG fee lines from the fee config, each with its rate and source page. Null when not worked out. */
  fees: { lines: FeeLine[]; tier: string; checkedOn: string; note: string } | null;
  packaging: MoneyLine;
  profit: MoneyLine;
  marginPct: MoneyLine;
  /** The same sale in a new seller's first 120 days (0% commission). */
  newSeller: { profit: number; marginPct: number; fees: number } | null;
  excludes: string[];
  working: string | null;
}
export interface ProductData {
  factors: Array<FactorScore & { basis: Basis }>;
  scoreNote: string;
  verdictText: { summary: string; whyItCouldWin?: string; whoBuys?: string; mainRisk?: string } | null;
  audience: string[];
  angles: string[];
  hooks: string[];
  /** A rule the marketing must follow (e.g. no health claims). */
  guardrail: string | null;
  priceBand: { low: number; high: number; basis: Basis; note: string | null } | null;
  retail: RetailPrice[];
  suppliers: SupplierOffer[];
  supplierSearchUrl: string | null;
  margin: MarginView | null;
  demandSignals: SourcedText[];
  trend: SourcedText | null;
  saturationNote: SourcedText | null;
  risks: Array<SourcedText & { severity: string }>;
  notChecked: string[];
  /** Where this card came from, in plain words. */
  sourceLine: string;
  checkedOn: string | null;
}

export const EMPTY_DATA: ProductData = {
  factors: [],
  scoreNote: "",
  verdictText: null,
  audience: [],
  angles: [],
  hooks: [],
  guardrail: null,
  priceBand: null,
  retail: [],
  suppliers: [],
  supplierSearchUrl: null,
  margin: null,
  demandSignals: [],
  trend: null,
  saturationNote: null,
  risks: [],
  notChecked: [],
  sourceLine: "",
  checkedOn: null,
};

/** A link NEXUS may show: plain http(s), no login details in it. Anything else is dropped. */
export function cleanLink(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 600) return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function slugify(text: string): string {
  const s = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return s || "product";
}

export function sgd(n: number | null | undefined): string {
  if (typeof n !== "number" || !Number.isFinite(n)) return "Not checked";
  const abs = Math.abs(n).toFixed(2);
  return n < 0 ? `minus S$${abs}` : `S$${abs}`;
}

// ---------------------------------------------------------------- filters and ranking

export const SATURATIONS = ["low", "medium", "high"] as const;
export type Saturation = (typeof SATURATIONS)[number];

export const Filters = z
  .object({
    q: z.string().trim().max(80).optional(),
    niche: z.string().trim().max(60).optional(),
    minPrice: z.number().min(0).max(100000).optional(),
    maxPrice: z.number().min(0).max(100000).optional(),
    saturation: z.enum(SATURATIONS).optional(),
    minScore: z.number().int().min(0).max(100).optional(),
  })
  .strict();
export type FiltersValue = z.infer<typeof Filters>;

/** Reads the search box and filters from a URL query (?q=&niche=&minPrice=&maxPrice=&saturation=&minScore=). */
export function filtersFromQuery(params: URLSearchParams): FiltersValue {
  const num = (k: string) => {
    const v = params.get(k);
    if (v === null || v.trim() === "") return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? n : NaN;
  };
  const str = (k: string) => {
    const v = params.get(k);
    return v && v.trim() ? v.trim() : undefined;
  };
  const raw: Record<string, unknown> = {
    q: str("q"),
    niche: str("niche"),
    minPrice: num("minPrice"),
    maxPrice: num("maxPrice"),
    saturation: str("saturation"),
    minScore: num("minScore"),
  };
  for (const k of Object.keys(raw)) if (raw[k] === undefined) delete raw[k];
  return Filters.parse(raw);
}

export interface ProductRowLike {
  id: string;
  name: string;
  niche: string;
  status: string;
  score: number | null;
  saturation: string | null;
  priceLow: number | null;
  priceHigh: number | null;
}

/** Ready products by score (highest first), then research-pending ones. */
export function rankProducts<T extends ProductRowLike>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    const pa = a.status === "READY" && a.score !== null ? 0 : 1;
    const pb = b.status === "READY" && b.score !== null ? 0 : 1;
    if (pa !== pb) return pa - pb;
    if ((b.score ?? -1) !== (a.score ?? -1)) return (b.score ?? -1) - (a.score ?? -1);
    return a.name.localeCompare(b.name);
  });
}

export const DASHBOARD_SIZE = 10;

/**
 * A price filter only matches a price that came from a source. Products with no checked price are
 * left out and counted, so the page can say so instead of guessing.
 */
export function applyFilters<T extends ProductRowLike>(rows: T[], f: FiltersValue): { items: T[]; hiddenNoPrice: number; hiddenPending: number } {
  let hiddenNoPrice = 0;
  let hiddenPending = 0;
  const q = f.q?.toLowerCase();
  const niche = f.niche?.toLowerCase();
  const priced = f.minPrice !== undefined || f.maxPrice !== undefined;
  const items = rows.filter((r) => {
    if (q && !`${r.name} ${r.niche}`.toLowerCase().includes(q)) return false;
    if (niche && !r.niche.toLowerCase().includes(niche)) return false;
    if ((f.minScore !== undefined || f.saturation || priced) && r.status !== "READY") {
      hiddenPending += 1;
      return false;
    }
    if (f.minScore !== undefined && (r.score === null || r.score < f.minScore)) return false;
    if (f.saturation && r.saturation !== f.saturation) return false;
    if (priced) {
      if (r.priceLow === null || r.priceHigh === null) {
        hiddenNoPrice += 1;
        return false;
      }
      if (f.minPrice !== undefined && r.priceHigh < f.minPrice) return false;
      if (f.maxPrice !== undefined && r.priceLow > f.maxPrice) return false;
    }
    return true;
  });
  return { items: rankProducts(items), hiddenNoPrice, hiddenPending };
}

/** From the saturation factor (an estimate) when no source gave a level. */
export function saturationFromScore(score: number): Saturation {
  if (score >= 7) return "low";
  if (score >= 4) return "medium";
  return "high";
}

// ---------------------------------------------------------------- margin

export interface MarginInput {
  sell: number;
  cost: number;
  /** Inbound shipping from the supplier. */
  shipping: number;
  packaging: number;
  tier?: ShippingTier;
}
const FEE_NOTE = `Shopee SG rates for a local non-Mall seller, not on Promo Xtra, read on Shopee's Seller Education Hub on ${SHOPEE_SG_FEES.checkedOn}. Live rates in Seller Centre not checked. The category and weight tier are estimates.`;
/**
 * profit = sell - supplier cost - inbound shipping - packaging - Shopee fees (commission, transaction
 * fee, seller-paid shipping), from the fee config. Margin % = profit / sell x 100.
 */
export function marginFor(m: MarginInput) {
  const fees = shopeeFees(m.sell, { tier: m.tier });
  const after = profitAfterFees({ sell: m.sell, cost: m.cost, inbound: m.shipping, packaging: m.packaging }, fees);
  const newFees = shopeeFees(m.sell, { tier: m.tier, newSeller: true });
  const fresh = profitAfterFees({ sell: m.sell, cost: m.cost, inbound: m.shipping, packaging: m.packaging }, newFees);
  return {
    fees,
    fee: fees.total,
    feePct: fees.pctOfSell,
    profit: after.profit,
    marginPct: after.marginPct,
    newSeller: { profit: fresh.profit, marginPct: fresh.marginPct, fees: newFees.total },
    view: { lines: fees.lines, tier: fees.tier, checkedOn: SHOPEE_SG_FEES.checkedOn, note: FEE_NOTE },
  };
}
const TIER_FROM_SEED: Record<string, ShippingTier> = { "< 1 kg": "under 1 kg", "1 - 5 kg": "1 to 5 kg", "5 - 10 kg": "5 to 10 kg" };

// ---------------------------------------------------------------- the researcher's seed file

const num = z.number().finite();
const optNum = num.nullable().optional();
const optStr = z.string().max(2000).nullable().optional();
/** A price as a number, or a range written "11.22-12.15" (kept as low and high, never averaged). */
const priceOrRange = z
  .union([num, z.string().regex(/^\s*\d+(\.\d+)?\s*-\s*\d+(\.\d+)?\s*$/)])
  .transform((v) => {
    if (typeof v === "number") return { low: v, high: null as number | null };
    const [a, b] = v.split("-").map((x) => Number(x.trim()));
    return { low: Math.min(a, b), high: Math.max(a, b) };
  })
  .nullable()
  .optional();
const label = z
  .preprocess((v) => (v === "official_rates" || v === "computed_from_official_rates" ? "observed" : v), z.enum(BASES))
  .catch("estimate");

const SeedRetail = z
  .object({
    platform: z.string().max(60),
    status: z.enum(["checked", "partial", "not_checked"]),
    checked_on: optStr,
    url: optStr,
    sample_size: optNum,
    price_min_sgd: optNum,
    price_median_sgd: optNum,
    price_max_sgd: optNum,
    reason: optStr,
    note: optStr,
  })
  .passthrough();
const SeedSupplier = z
  .object({
    source: z.string().max(60),
    title: optStr,
    price_original: priceOrRange,
    currency: optStr,
    price_sgd: priceOrRange,
    sold_label: optStr,
    moq: optNum,
    url: optStr,
    price_note: optStr,
    reason: optStr,
    status: z.enum(["seen_on_page", "search_snippet_only", "not_checked"]),
    checked_on: optStr,
  })
  .passthrough();
const SeedFactor = z.object({ key: z.string(), score_0_10: num.min(0).max(10), reason: z.string().max(300).optional().default("") }).passthrough();
const SeedProduct = z
  .object({
    id: z.string().min(1).max(80),
    name: z.string().min(1).max(120),
    niche: z.string().max(80),
    checked_on: z.string().max(20),
    price_band_sgd: z.object({ low: num, high: num, label, basis: optStr }).passthrough().nullable().optional(),
    saturation_level: z.enum(SATURATIONS).nullable().optional(),
    retail_prices: z.array(SeedRetail).default([]),
    supplier_costs: z.array(SeedSupplier).default([]),
    supplier_search_url: optStr,
    margin: z
      .object({
        target_sell_price_sgd: num,
        target_sell_price_label: label.optional(),
        unit_cost_sgd: num,
        unit_cost_label: label.optional(),
        unit_cost_source: optStr,
        inbound_shipping_sgd: num,
        inbound_shipping_label: label.optional(),
        marketplace_fee_pct: num,
        marketplace_fee_sgd: num,
        marketplace_fee_label: label.optional(),
        packaging_sgd: num,
        packaging_label: label.optional(),
        profit_per_unit_sgd: num,
        margin_pct: num,
        margin_label: label.optional(),
        marketplace_fees: z.object({ seller_shipping_tier: z.string().max(20).optional() }).passthrough().nullable().optional(),
        excludes: z.array(z.string().max(120)).default([]),
        working: optStr,
      })
      .passthrough()
      .nullable()
      .optional(),
    demand: z
      .object({
        signals: z.array(z.object({ signal: z.string().max(400), url: optStr, label }).passthrough()).default([]),
        trend_momentum: z.object({ summary: z.string().max(600), label }).passthrough().nullable().optional(),
        saturation: z.object({ summary: z.string().max(600), label }).passthrough().nullable().optional(),
        amazon_signals: z.array(z.object({ signal: z.string().max(400), url: optStr, label }).passthrough()).default([]),
      })
      .passthrough()
      .nullable()
      .optional(),
    audience_sg: z.array(z.string().max(200)).default([]),
    marketing_angles: z.array(z.string().max(300)).default([]),
    video_hooks: z.array(z.string().max(300)).default([]),
    marketing_guardrail: optStr,
    score: z.object({ total: num, factors: z.array(SeedFactor) }).passthrough(),
    verdict: z
      .object({ summary: z.string().max(400), why_it_could_win: optStr, who_buys: optStr, main_risk: optStr })
      .passthrough()
      .nullable()
      .optional(),
    risks: z.array(z.object({ severity: z.string().max(20), risk: z.string().max(800), label, source_url: optStr }).passthrough()).default([]),
  })
  .passthrough();
const SeedFile = z
  .object({
    products: z.array(z.unknown()),
    methodology: z.object({ not_checked_sources: z.array(z.string().max(200)).optional() }).passthrough().optional(),
  })
  .passthrough();

export interface ProductDraft {
  slug: string;
  name: string;
  niche: string;
  status: "READY" | "PENDING";
  score: number | null;
  verdict: Verdict | null;
  saturation: Saturation | null;
  priceLow: number | null;
  priceHigh: number | null;
  data: ProductData;
  checkedAt: Date | null;
}

/** The three examples the Owner named. Shown as "research pending" until real research is loaded. */
export const EXAMPLES: Array<{ slug: string; name: string; niche: string }> = [
  { slug: "portable-neck-fan", name: "Portable neck fan", niche: "Gadgets / personal cooling" },
  { slug: "galaxy-star-projector", name: "Galaxy cloud projector", niche: "Home / bedroom lighting" },
  { slug: "foldable-red-light-panel", name: "Foldable red-light panel", niche: "Wellness gadgets" },
];

export function pendingDraft(ex: { slug: string; name: string; niche: string }): ProductDraft {
  return {
    ...ex,
    status: "PENDING",
    score: null,
    verdict: null,
    saturation: null,
    priceLow: null,
    priceHigh: null,
    data: { ...EMPTY_DATA, sourceLine: "Research pending. No numbers are shown until real research is loaded." },
    checkedAt: null,
  };
}

const sentenceDate = (d: string | null | undefined) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null);

/** One seed product to a card. Null when it is not usable (problems says why). */
export function seedProductToDraft(raw: unknown, notCheckedSources: string[], problems: string[]): ProductDraft | null {
  const parsed = SeedProduct.safeParse(raw);
  if (!parsed.success) {
    const id = (raw as { id?: unknown })?.id;
    problems.push(`Seed product ${typeof id === "string" ? id : "(no id)"} has the wrong format: ${parsed.error.issues[0]?.path.join(".")} ${parsed.error.issues[0]?.message}`);
    return null;
  }
  const p = parsed.data;
  const scores: Partial<Record<FactorKey, number>> = {};
  const reasons: Partial<Record<FactorKey, string>> = {};
  for (const f of p.score.factors) {
    if ((FACTOR_KEYS as string[]).includes(f.key)) {
      scores[f.key as FactorKey] = f.score_0_10;
      reasons[f.key as FactorKey] = f.reason || "";
    }
  }
  const computed = computeScore(scores);
  if (!computed) {
    problems.push(`Seed product ${p.id} does not score all 11 factors from 0 to 10.`);
    return null;
  }
  if (Math.abs(computed.total - p.score.total) > 1) {
    problems.push(`Seed product ${p.id}: the file says ${p.score.total}, but the 11 factors add up to ${computed.total}. NEXUS shows ${computed.total}.`);
  }
  const checkedOn = sentenceDate(p.checked_on);
  const m = p.margin;
  // Fees always come from the fee config (never a flat percentage). The researcher's numbers are cross-checked.
  const mm = m
    ? marginFor({ sell: m.target_sell_price_sgd, cost: m.unit_cost_sgd, shipping: m.inbound_shipping_sgd, packaging: m.packaging_sgd, tier: TIER_FROM_SEED[m.marketplace_fees?.seller_shipping_tier || ""] })
    : null;
  if (m && mm && Math.abs(mm.profit - m.profit_per_unit_sgd) > 0.02) {
    problems.push(`Seed product ${p.id}: the file's profit is ${m.profit_per_unit_sgd}, but with Shopee's fees it works out to ${mm.profit}. NEXUS shows ${mm.profit}.`);
  }
  const data: ProductData = {
    factors: FACTORS.map((f) => ({
      key: f.key,
      label: f.label,
      weight: f.weight,
      score: scores[f.key] as number,
      points: computed.factors.find((x) => x.key === f.key)!.points,
      reason: reasons[f.key] || "",
      basis: "estimate" as Basis,
    })),
    scoreNote: "Each factor is a 0 to 10 judgement from the evidence on this page (estimate), weighted to a total out of 100.",
    verdictText: p.verdict
      ? {
          summary: p.verdict.summary,
          whyItCouldWin: p.verdict.why_it_could_win || undefined,
          whoBuys: p.verdict.who_buys || undefined,
          mainRisk: p.verdict.main_risk || undefined,
        }
      : null,
    audience: p.audience_sg.slice(0, 6),
    angles: p.marketing_angles.slice(0, 3),
    hooks: p.video_hooks.slice(0, 3),
    guardrail: p.marketing_guardrail || null,
    priceBand: p.price_band_sgd ? { low: p.price_band_sgd.low, high: p.price_band_sgd.high, basis: p.price_band_sgd.label, note: p.price_band_sgd.basis || null } : null,
    retail: p.retail_prices.map((r) => ({
      platform: r.platform,
      status: r.status,
      checkedOn: sentenceDate(r.checked_on),
      url: cleanLink(r.url),
      sampleSize: r.sample_size ?? null,
      min: r.price_min_sgd ?? null,
      median: r.price_median_sgd ?? null,
      max: r.price_max_sgd ?? null,
      note: r.reason || r.note || null,
    })),
    suppliers: p.supplier_costs.map((s) => ({
      source: s.source,
      title: s.title || null,
      priceSgd: s.status === "not_checked" ? null : (s.price_sgd?.low ?? null),
      priceSgdHigh: s.status === "not_checked" ? null : (s.price_sgd?.high ?? null),
      priceOriginal: s.price_original?.low ?? null,
      priceOriginalHigh: s.price_original?.high ?? null,
      currency: s.currency || null,
      moq: s.moq ?? null,
      soldLabel: s.sold_label || null,
      url: cleanLink(s.url),
      status: s.status,
      note: s.price_note || s.reason || null,
      checkedOn: sentenceDate(s.checked_on),
    })),
    supplierSearchUrl: cleanLink(p.supplier_search_url),
    margin: m
      ? {
          sellPrice: { value: m.target_sell_price_sgd, basis: m.target_sell_price_label || "estimate" },
          unitCost: { value: m.unit_cost_sgd, basis: m.unit_cost_label || "estimate", source: m.unit_cost_source || null },
          shipping: { value: m.inbound_shipping_sgd, basis: m.inbound_shipping_label || "estimate" },
          feePct: mm!.feePct,
          fee: { value: mm!.fee, basis: "observed", note: "Shopee fees worked out from the official rates." },
          fees: mm!.view,
          packaging: { value: m.packaging_sgd, basis: m.packaging_label || "estimate" },
          profit: { value: mm!.profit, basis: "estimate", note: "Uses estimates for the selling price, inbound shipping and packaging." },
          marginPct: { value: mm!.marginPct, basis: "estimate" },
          newSeller: mm!.newSeller,
          excludes: m.excludes,
          working: `${sgd(m.target_sell_price_sgd)} sell - ${sgd(m.unit_cost_sgd)} supplier - ${sgd(m.inbound_shipping_sgd)} inbound shipping - ${sgd(m.packaging_sgd)} packaging - ${sgd(mm!.fee)} Shopee fees = ${sgd(mm!.profit)} per unit (${mm!.marginPct}%).`,
        }
      : null,
    demandSignals: [...(p.demand?.signals || []), ...(p.demand?.amazon_signals || [])].map((s) => ({ text: s.signal, basis: s.label, url: cleanLink(s.url) })),
    trend: p.demand?.trend_momentum ? { text: p.demand.trend_momentum.summary, basis: p.demand.trend_momentum.label } : null,
    saturationNote: p.demand?.saturation ? { text: p.demand.saturation.summary, basis: p.demand.saturation.label } : null,
    risks: p.risks.map((r) => ({ text: r.risk, basis: r.label, url: cleanLink(r.source_url), severity: r.severity })),
    notChecked: notCheckedSources.slice(0, 12),
    sourceLine: `Researched from public pages, logged out${checkedOn ? `, checked ${checkedOn}` : ""}.`,
    checkedOn,
  };
  const band = p.price_band_sgd;
  return {
    slug: slugify(p.id),
    name: p.name,
    niche: p.niche,
    status: "READY",
    score: computed.total,
    verdict: verdictFor(computed.total),
    saturation: p.saturation_level ?? saturationFromScore(scores.saturation as number),
    // The price filter uses the band only when it came from real prices (the seed's band is drawn from listed prices).
    priceLow: band ? band.low : null,
    priceHigh: band ? band.high : null,
    data,
    checkedAt: checkedOn ? new Date(`${checkedOn}T00:00:00+08:00`) : null,
  };
}

/** The whole seed file. Unreadable or wrong: no products and a problem line (the page shows research pending). */
export function parseSeed(raw: unknown): { drafts: ProductDraft[]; problems: string[] } {
  const problems: string[] = [];
  const file = SeedFile.safeParse(raw);
  if (!file.success) return { drafts: [], problems: ["The research file is not in the expected format."] };
  const notChecked = file.data.methodology?.not_checked_sources || [];
  const drafts = file.data.products.map((p) => seedProductToDraft(p, notChecked, problems)).filter((d): d is ProductDraft => Boolean(d));
  return { drafts, problems };
}

// ---------------------------------------------------------------- the AI's part

/** Prices, money or health claims in AI text are dropped: the AI must not invent numbers or claims. */
const MONEY_IN_TEXT = /(S\$|SGD|US\$|USD|RMB|CNY|\$\s?\d|\d+(\.\d+)?\s?(dollars?|cents?)\b|\d+\s?%)/i;
const HEALTH_CLAIM = /\b(cure[sd]?|curing|treat(s|ed|ment)?|heal(s|ed|ing)?|reliev(e|es|ed|ing)|prevent(s|ed)?|clinically|medical(ly)?|FDA|HSA[- ]approved)\b/i;
export function aiLineAllowed(text: string): boolean {
  return !MONEY_IN_TEXT.test(text) && !HEALTH_CLAIM.test(text);
}

const AiFactor = z.object({ score: z.number().int().min(0).max(10), reason: z.string().trim().min(1).max(160) });
export const AiProduct = z.object({
  name: z.string().trim().min(3).max(80),
  niche: z.string().trim().min(2).max(60),
  audience: z.array(z.string().trim().min(3).max(140)).min(1).max(4),
  factors: z.object(Object.fromEntries(FACTOR_KEYS.map((k) => [k, AiFactor])) as Record<FactorKey, typeof AiFactor>),
  angles: z.array(z.string().trim().min(5).max(180)).min(3).max(5),
  hooks: z.array(z.string().trim().min(5).max(180)).min(3).max(5),
  searchTerm: z.string().trim().min(2).max(60),
});
export type AiProductValue = z.infer<typeof AiProduct>;

/** The first {...} block in the AI's reply, parsed. Null when there is none. */
export function parseAiJson(text: string): Record<string, unknown> | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const v = JSON.parse(text.slice(start, end + 1));
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Checks each product on its own: one bad product never breaks the others. Lines with prices or health claims are dropped. */
export function checkAiProducts(raw: Record<string, unknown> | null, max = DASHBOARD_SIZE): { products: AiProductValue[]; dropped: number } {
  const list = raw && Array.isArray(raw.products) ? raw.products : [];
  const products: AiProductValue[] = [];
  let dropped = 0;
  for (const item of list.slice(0, max + 5)) {
    const parsed = AiProduct.safeParse(item);
    if (!parsed.success) {
      dropped += 1;
      continue;
    }
    const v = parsed.data;
    const angles = v.angles.filter(aiLineAllowed).slice(0, 3);
    const hooks = v.hooks.filter(aiLineAllowed).slice(0, 3);
    const audience = v.audience.filter(aiLineAllowed);
    if (!aiLineAllowed(v.name) || angles.length < 3 || hooks.length < 3 || audience.length === 0) {
      dropped += 1;
      continue;
    }
    if (products.some((p) => slugify(p.name) === slugify(v.name))) continue;
    products.push({ ...v, angles, hooks, audience });
    if (products.length >= max) break;
  }
  return { products, dropped };
}

export interface LiveCheck {
  retail: RetailPrice[];
  suppliers: SupplierOffer[];
}

/** Public search pages for a term. Links to a search page, never a made-up product page. */
export function searchLinks(term: string): { lazada: string; aliexpress: string } {
  const q = term.trim().toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  return {
    lazada: `https://www.lazada.sg/catalog/?q=${encodeURIComponent(q).replace(/%20/g, "+")}`,
    aliexpress: `https://www.aliexpress.com/w/wholesale-${q.replace(/ /g, "-")}.html`,
  };
}

/** An AI-found product to a card. Scores and words are the AI's judgement (estimate); money only from the live check. */
export function aiProductToDraft(v: AiProductValue, live: LiveCheck, today: string): ProductDraft {
  const scores = Object.fromEntries(FACTOR_KEYS.map((k) => [k, v.factors[k].score])) as Record<FactorKey, number>;
  const computed = computeScore(scores)!;
  const prices = live.retail.filter((r) => r.status === "checked" && r.min !== null && r.max !== null);
  const low = prices.length ? Math.min(...prices.map((r) => r.min as number)) : null;
  const high = prices.length ? Math.max(...prices.map((r) => r.max as number)) : null;
  const median = prices.find((r) => r.median !== null)?.median ?? null;
  const cost = live.suppliers.filter((s) => s.status === "seen_on_page" && s.priceSgd !== null).map((s) => s.priceSgd as number);
  const unitCost = cost.length ? Math.min(...cost) : null;
  const links = searchLinks(v.searchTerm);
  const notChecked = [
    ...live.retail.filter((r) => r.status === "not_checked").map((r) => `${r.platform}: ${r.note || "not checked"}`),
    ...live.suppliers.filter((s) => s.status === "not_checked").map((s) => `${s.source}: ${s.note || "not checked"}`),
  ];
  // Inbound shipping and packaging are unknown for an AI-found product: counted as 0 and listed as not included.
  const am = median !== null && unitCost !== null ? marginFor({ sell: median, cost: unitCost, shipping: 0, packaging: 0 }) : null;
  const margin: MarginView | null =
    median !== null && unitCost !== null && am
      ? {
          sellPrice: { value: median, basis: "observed", note: "Median listed price on the page NEXUS read." },
          unitCost: { value: unitCost, basis: "observed", source: "Lowest supplier price NEXUS read" },
          shipping: { value: null, basis: "not_checked" },
          feePct: am.feePct,
          fee: { value: am.fee, basis: "observed", note: "Shopee fees worked out from the official rates." },
          fees: am.view,
          packaging: { value: null, basis: "not_checked" },
          profit: { value: am.profit, basis: "estimate", note: "Before inbound shipping and packaging (not checked)." },
          marginPct: { value: am.marginPct, basis: "estimate" },
          newSeller: am.newSeller,
          excludes: ["inbound shipping", "packaging", "ad spend", "returns and refunds"],
          working: null,
        }
      : null;
  return {
    slug: slugify(v.name),
    name: v.name,
    niche: v.niche,
    status: "READY",
    score: computed.total,
    verdict: verdictFor(computed.total),
    saturation: saturationFromScore(scores.saturation),
    priceLow: low,
    priceHigh: high,
    data: {
      ...EMPTY_DATA,
      factors: FACTORS.map((f) => ({
        key: f.key,
        label: f.label,
        weight: f.weight,
        score: scores[f.key],
        points: computed.factors.find((x) => x.key === f.key)!.points,
        reason: v.factors[f.key].reason,
        basis: "estimate" as Basis,
      })),
      scoreNote: "Each factor is your AI's 0 to 10 judgement (estimate). It did not check sales numbers. NEXUS works out the total.",
      audience: v.audience,
      angles: v.angles,
      hooks: v.hooks,
      priceBand: low !== null && high !== null ? { low, high, basis: "observed", note: "Lowest and highest listed price on the page NEXUS read." } : null,
      retail: live.retail,
      suppliers: live.suppliers,
      supplierSearchUrl: links.aliexpress,
      margin,
      saturationNote: { text: `From the saturation score (${scores.saturation}/10). Not counted from listings.`, basis: "estimate" },
      notChecked,
      sourceLine: `Found by your AI on ${today}. Scores, audience, angles and hooks are its judgement (estimate). Prices only appear when NEXUS could read them on a public page.`,
      checkedOn: today,
    },
    checkedAt: new Date(`${today}T00:00:00+08:00`),
  };
}

// ---------------------------------------------------------------- Business Systems hand-off

export const HANDOFF_SYSTEMS = ["marketing", "operations", "finance"] as const;
export type HandoffSystem = (typeof HANDOFF_SYSTEMS)[number];
export interface HandoffItem {
  label: string;
  text: string;
  basis?: Basis;
  url?: string | null;
}
export interface Handoff {
  systemKey: HandoffSystem;
  title: string;
  items: HandoffItem[];
}

const basisWord = (b: Basis) => BASIS_LABEL[b].toLowerCase();

/** Marketing gets the angles and hooks; Operations the suppliers and sourcing; Finance the price and margin. */
export function handoffsFor(name: string, data: ProductData): Handoff[] {
  const title = `Product Finder: ${name}`;
  const marketing: HandoffItem[] = [
    ...data.angles.map((text, i) => ({ label: `Angle ${i + 1}`, text, basis: "estimate" as Basis })),
    ...data.hooks.map((text, i) => ({ label: `Video hook ${i + 1}`, text, basis: "estimate" as Basis })),
    ...(data.guardrail ? [{ label: "Rule", text: data.guardrail }] : []),
  ];
  const operations: HandoffItem[] = [
    ...data.suppliers
      .filter((s) => s.status !== "not_checked")
      .map((s) => ({
        label: s.source,
        text: [s.title, s.priceSgd !== null ? (s.priceSgdHigh ? `${sgd(s.priceSgd)} to ${sgd(s.priceSgdHigh)}` : sgd(s.priceSgd)) : null, s.moq ? `MOQ ${s.moq}` : null, s.soldLabel, s.status === "search_snippet_only" ? "search result only" : null]
          .filter(Boolean)
          .join(" · "),
        basis: (s.status === "seen_on_page" ? "observed" : "search_snippet_only") as Basis,
        url: s.url,
      })),
    ...(data.supplierSearchUrl ? [{ label: "Supplier search", text: "Search page for more suppliers", url: data.supplierSearchUrl }] : []),
    ...data.risks
      .filter((r) => r.severity !== "low")
      .map((r) => ({ label: `Risk (${r.severity})`, text: r.text, basis: r.basis, url: r.url })),
  ];
  const m = data.margin;
  const finance: HandoffItem[] = [
    ...(data.priceBand ? [{ label: "Typical SG price", text: `${sgd(data.priceBand.low)} to ${sgd(data.priceBand.high)}`, basis: data.priceBand.basis }] : []),
    ...(m
      ? [
          { label: "Selling price", text: sgd(m.sellPrice.value), basis: m.sellPrice.basis },
          { label: "Supplier cost", text: sgd(m.unitCost.value), basis: m.unitCost.basis },
          { label: "Profit per unit", text: sgd(m.profit.value), basis: m.profit.basis },
          { label: "Margin", text: m.marginPct.value !== null ? `${m.marginPct.value}%` : "Not checked", basis: m.marginPct.basis },
          ...(m.working ? [{ label: "Working", text: m.working }] : []),
          ...(m.excludes.length ? [{ label: "Not included", text: m.excludes.join(", ") }] : []),
        ]
      : [{ label: "Margin", text: "Not checked. NEXUS could not read a price and a supplier cost.", basis: "not_checked" as Basis }]),
  ];
  return [
    { systemKey: "marketing", title, items: marketing },
    { systemKey: "operations", title, items: operations.length ? operations : [{ label: "Suppliers", text: "Not checked yet.", basis: "not_checked" }] },
    { systemKey: "finance", title, items: finance },
  ];
}

// ---------------------------------------------------------------- supplier message

export const SupplierSend = z.object({
  to: z.string().trim().email().max(254),
  subject: z.string().trim().min(3).max(150),
  body: z.string().trim().min(20).max(4000),
});

/** A polite enquiry. It asks for numbers; it never states any. */
export function supplierMessage(name: string, opts: { businessName?: string | null; senderName?: string | null } = {}): { subject: string; body: string } {
  const who = opts.businessName ? `${opts.businessName}, a small online shop in Singapore` : "a small online shop in Singapore";
  return {
    subject: `Enquiry: ${name}, samples and prices for Singapore`,
    body: [
      "Hello,",
      "",
      `I run ${who}. I am interested in your ${name}.`,
      "",
      "Could you please tell me:",
      "1. Your price per piece for 50, 100 and 300 pieces.",
      "2. Your minimum order quantity.",
      "3. The cost of 1 or 2 samples, with shipping to Singapore.",
      "4. Shipping options and time to Singapore. If there is a battery inside, can you ship it?",
      "5. Any safety certificates you have for this product (for example CE or FCC).",
      "6. Whether you can add my own logo or packaging, and at what quantity.",
      "",
      "Thank you. I look forward to your reply.",
      "",
      opts.senderName || "Best regards",
    ].join("\n"),
  };
}

// ---------------------------------------------------------------- reel brief for Ravi

/** Product videos are for the Owner's shop brand, which posts to TikTok only (Owner, 1 Dec 2026). */
export const BRIEF_BRAND = "Shiok Gadgets SG";

/** The brief file for Ravi's reel workflow. It lists facts with their labels; it is not a video. */
export function reelBrief(p: { slug: string; name: string; score: number | null; verdict: Verdict | null; data: ProductData }, today: string): string {
  const d = p.data;
  const line = (t: SourcedText) => `- ${t.text} (${basisWord(t.basis)}${t.url ? `: ${t.url}` : ""})`;
  const out: string[] = [
    `# Product video brief: ${p.name}`,
    "",
    `brand: ${BRIEF_BRAND}`,
    "channel: TikTok only. Never Instagram.",
    "",
    `Made by NEXUS Product Finder on ${today}. This is a brief only. No video has been made.`,
    "",
    `Deliver the finished video in a folder named "${BRIEF_BRAND}" (for example Shiok Gadgets SG/${p.slug}/reel.mp4), so NEXUS tags it ${BRIEF_BRAND} and only ever sends it to TikTok.`,
    "",
    "For Ravi: make the product videos through the reel workflow in the reel session, following the Reel Machine pack. Show only what this brief says. No numbers, prices or claims that are not listed below with a label.",
    "",
    "## The product",
    "",
    `- Name: ${p.name}`,
    `- Score: ${p.score !== null ? `${p.score}/100 (factor scores are estimates)` : "research pending"}`,
    `- Verdict: ${p.verdict ? VERDICT_LABEL[p.verdict] : "research pending"}${d.verdictText ? `. ${d.verdictText.summary}` : ""}`,
    "",
  ];
  if (d.guardrail) out.push("## Rule (must follow)", "", d.guardrail, "");
  out.push("## Who it is for", "", ...(d.audience.length ? d.audience.map((a) => `- ${a}`) : ["- Not checked"]), "");
  out.push("## Video hooks (estimate: ideas, not facts)", "", ...(d.hooks.length ? d.hooks.map((h, i) => `${i + 1}. ${h}`) : ["- None yet"]), "");
  out.push("## Marketing angles (estimate: ideas, not facts)", "", ...(d.angles.length ? d.angles.map((a, i) => `${i + 1}. ${a}`) : ["- None yet"]), "");
  out.push("## Facts you may show (each with its label)", "");
  const facts: string[] = [];
  if (d.priceBand) facts.push(`- Typical SG price: ${sgd(d.priceBand.low)} to ${sgd(d.priceBand.high)} (${basisWord(d.priceBand.basis)})`);
  facts.push(...d.demandSignals.filter((s) => s.basis === "observed").slice(0, 4).map(line));
  out.push(...(facts.length ? facts : ["- None checked yet. Do not show any numbers."]), "");
  out.push("## Do not say", "", "- Any price, sales number or review count that is not in the list above.", "- That NEXUS made, sells or ships this product.");
  if (d.guardrail) out.push("- Any health or medical claim.");
  out.push("");
  return out.join("\n");
}

// ---------------------------------------------------------------- who can see it (test feature)

export const FINDER_SWITCH_KEY = "product_finder";
export const FINDER_MODES = ["OWNER", "OFF"] as const;
export type FinderMode = (typeof FINDER_MODES)[number];
/** No row yet: on for the Owner only. Customers get it later (Owner, 1 Dec 2026). */
export const DEFAULT_FINDER_MODE: FinderMode = "OWNER";

/** Owner-only features require a provisioned administrator and an explicit, immutable
 * database User.id. Never trust a display name, mutable mailbox or reserved username. */
export function ownerIdsFrom(envValue: string | undefined | null): string[] {
  return (envValue || "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 2 && s.length < 255);
}
export function isNexusOwner(user: { id?: string; isAdmin?: boolean | null } | null | undefined, ownerIds: string[] = []): boolean {
  return user?.isAdmin === true && Boolean(user.id && ownerIds.includes(user.id));
}
export function finderAllowed(mode: FinderMode, owner: boolean): boolean {
  return mode === "OWNER" && owner;
}
