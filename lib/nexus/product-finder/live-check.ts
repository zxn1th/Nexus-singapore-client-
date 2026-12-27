import { safePublicFetch } from "../connectors/core/safe-url";
import { searchLinks, type LiveCheck, type RetailPrice, type SupplierOffer } from "./rules";

/**
 * The live price check for a product the AI found. Rules (Owner, 1 Dec 2026):
 * - Public pages only, logged out. robots.txt is read first and obeyed. Nothing behind a login.
 * - No paid APIs, no Firecrawl, no reader proxies: NEXUS fetches the page itself (safePublicFetch
 *   blocks private addresses and re-checks every redirect).
 * - A price is only kept when the page states it in SGD in a form NEXUS can read (structured data).
 *   Anything else is "not checked", never a guess. Most marketplace pages load prices in the
 *   browser, so "not checked" is the normal result; the page says so.
 */

export const USER_AGENT = "Mozilla/5.0 (compatible; NEXUS-ProductFinder/1.0; +https://nexusaios.space)";
const ROBOTS_AGENT = "nexus-productfinder";
const TIMEOUT_MS = 8000;
const MAX_PAGE_CHARS = 2_000_000;
const MIN_PRICES = 3;

export interface FetchedText {
  status: number;
  text: string;
}
export interface LiveDeps {
  /** GET a public page. Null when it could not be fetched at all. */
  fetchText: (url: string) => Promise<FetchedText | null>;
  today: string;
}

export async function defaultFetchText(url: string): Promise<FetchedText | null> {
  try {
    const res = await safePublicFetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "text/html,text/plain" }, timeoutMs: TIMEOUT_MS, maxRetries: 0 });
    const text = (await res.text()).slice(0, MAX_PAGE_CHARS);
    return { status: res.status, text };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- robots.txt

interface RobotsGroup {
  agents: string[];
  rules: Array<{ allow: boolean; path: string }>;
}

export function parseRobots(text: string): RobotsGroup[] {
  const groups: RobotsGroup[] = [];
  let current: RobotsGroup | null = null;
  let lastWasAgent = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const field = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (field === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if (field === "allow" || field === "disallow") {
      lastWasAgent = false;
      if (!current) continue;
      // An empty Disallow allows everything.
      if (value === "") continue;
      current.rules.push({ allow: field === "allow", path: value });
    } else {
      lastWasAgent = false;
    }
  }
  return groups;
}

function ruleMatches(rulePath: string, path: string): boolean {
  const anchored = rulePath.endsWith("$");
  const body = anchored ? rulePath.slice(0, -1) : rulePath;
  const pattern = body
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${pattern}${anchored ? "$" : ""}`).test(path);
}

/** Standard robots rules: our own group if named, else "*"; the longest matching rule wins; Allow wins a tie. */
export function robotsAllows(robotsText: string, url: string, agent = ROBOTS_AGENT): boolean {
  const groups = parseRobots(robotsText);
  const mine = groups.filter((g) => g.agents.some((a) => a !== "*" && agent.includes(a)));
  const chosen = mine.length ? mine : groups.filter((g) => g.agents.includes("*"));
  const u = new URL(url);
  const path = `${u.pathname}${u.search}`;
  let best: { allow: boolean; len: number } | null = null;
  for (const g of chosen) {
    for (const r of g.rules) {
      if (!ruleMatches(r.path, path)) continue;
      const len = r.path.length;
      if (!best || len > best.len || (len === best.len && r.allow)) best = { allow: r.allow, len };
    }
  }
  return best ? best.allow : true;
}

/**
 * robots.txt for the page's site. A missing file (4xx) allows; a site that could not be reached or
 * answered with a server error is treated as "not allowed" (we do not guess).
 */
export async function siteAllows(url: string, deps: LiveDeps, cache: Map<string, string | null>): Promise<boolean> {
  const origin = new URL(url).origin;
  if (!cache.has(origin)) {
    const res = await deps.fetchText(`${origin}/robots.txt`);
    if (!res || res.status >= 500) cache.set(origin, null);
    else if (res.status >= 400) cache.set(origin, "");
    else cache.set(origin, res.text);
  }
  const robots = cache.get(origin);
  if (robots === null || robots === undefined) return false;
  return robotsAllows(robots, url);
}

// ---------------------------------------------------------------- reading prices

/** SGD prices stated in JSON-LD (schema.org Offer / AggregateOffer). Nothing else counts. */
export function sgdPricesFromJsonLd(html: string): number[] {
  const out: number[] = [];
  const blocks = html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== "object") return;
    const o = node as Record<string, unknown>;
    const currency = typeof o.priceCurrency === "string" ? o.priceCurrency.toUpperCase() : null;
    if (currency === "SGD") {
      for (const key of ["price", "lowPrice", "highPrice"]) {
        const v = Number(o[key]);
        if (Number.isFinite(v) && v > 0 && v < 100000) out.push(Math.round(v * 100) / 100);
      }
    }
    for (const value of Object.values(o)) if (value && typeof value === "object") visit(value);
  };
  for (const block of blocks) {
    const body = block.replace(/^<script[^>]*>/i, "").replace(/<\/script>$/i, "");
    try {
      visit(JSON.parse(body));
    } catch {
      // A broken block is skipped.
    }
  }
  return out;
}

function stats(prices: number[]): { min: number; median: number; max: number } {
  const s = [...prices].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const median = s.length % 2 ? s[mid] : Math.round(((s[mid - 1] + s[mid]) / 2) * 100) / 100;
  return { min: s[0], median, max: s[s.length - 1] };
}

const NO_PRICES = "The page did not show prices NEXUS can read (they load in a browser). Open the link to check.";
const BLOCKED = "This site's robots.txt does not allow NEXUS to read this page.";
const UNREACHABLE = "NEXUS could not open this page.";

async function readSgdPrices(url: string, deps: LiveDeps, robots: Map<string, string | null>): Promise<{ prices: number[] } | { reason: string }> {
  if (!(await siteAllows(url, deps, robots))) return { reason: BLOCKED };
  const page = await deps.fetchText(url);
  if (!page || page.status >= 400) return { reason: UNREACHABLE };
  const prices = sgdPricesFromJsonLd(page.text);
  return prices.length >= MIN_PRICES ? { prices } : { reason: NO_PRICES };
}

/** Sites NEXUS never reads automatically. Their reason is shown as "not checked". */
export const NOT_READ_SITES: Array<{ name: string; kind: "retail" | "supplier"; reason: string }> = [
  { name: "Shopee SG", kind: "retail", reason: "Search needs a login. NEXUS does not read pages behind a login." },
  { name: "TikTok Shop SG", kind: "retail", reason: "No public, logged-out search page." },
  { name: "Amazon", kind: "retail", reason: "Not read automatically." },
  { name: "1688", kind: "supplier", reason: "Needs a login. NEXUS does not read pages behind a login." },
  { name: "Alibaba", kind: "supplier", reason: "Pages show a bot check. NEXUS does not get around bot checks." },
];

/** One product: Lazada SG for the selling price, AliExpress for the supplier cost. Everything else is listed as not checked. */
export async function liveCheck(term: string, deps: LiveDeps, robots = new Map<string, string | null>()): Promise<LiveCheck> {
  const links = searchLinks(term);
  const lazada = await readSgdPrices(links.lazada, deps, robots);
  const retail: RetailPrice[] = [
    "prices" in lazada
      ? { platform: "Lazada SG", status: "checked", checkedOn: deps.today, url: links.lazada, sampleSize: lazada.prices.length, ...stats(lazada.prices), note: "Listed prices on the public search page." }
      : { platform: "Lazada SG", status: "not_checked", checkedOn: deps.today, url: links.lazada, sampleSize: null, min: null, median: null, max: null, note: lazada.reason },
    ...NOT_READ_SITES.filter((s) => s.kind === "retail").map((s) => ({ platform: s.name, status: "not_checked" as const, checkedOn: null, url: null, sampleSize: null, min: null, median: null, max: null, note: s.reason })),
  ];
  const ali = await readSgdPrices(links.aliexpress, deps, robots);
  const suppliers: SupplierOffer[] = [
    "prices" in ali
      ? { source: "AliExpress", title: `Lowest of ${ali.prices.length} prices on the search page`, priceSgd: Math.min(...ali.prices), priceOriginal: Math.min(...ali.prices), currency: "SGD", moq: null, soldLabel: null, url: links.aliexpress, status: "seen_on_page", note: "Shipping not included.", checkedOn: deps.today }
      : { source: "AliExpress", title: null, priceSgd: null, priceOriginal: null, currency: null, moq: null, soldLabel: null, url: links.aliexpress, status: "not_checked", note: ali.reason, checkedOn: deps.today },
    ...NOT_READ_SITES.filter((s) => s.kind === "supplier").map((s) => ({ source: s.name, title: null, priceSgd: null, priceOriginal: null, currency: null, moq: null, soldLabel: null, url: null, status: "not_checked" as const, note: s.reason, checkedOn: null })),
  ];
  return { retail, suppliers };
}
