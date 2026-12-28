import { z } from "zod";
import {
  NexusConnector,
  ConnectorToolDefinition,
  ConnectorExecutionContext,
  ConnectorToolResult,
  ConnectorConnectionTestResult,
} from "../../core/types";
import { connectorFetch } from "../../core/http-client";
import { errorMessage } from "@/lib/error-message";

/**
 * Online shop cart links. For shops built on Shopify or WooCommerce, NEXUS reads the shop's
 * public product list and builds a link that opens the shop with the cart already filled.
 * The user signs in (if needed), checks the price and pays on the shop's own site. NEXUS
 * never logs in, never types card details and never places the order.
 *
 * Shopify: GET /products.json (public) and cart permalinks /cart/{variantId}:{qty},...
 * WooCommerce: GET /wp-json/wc/store/v1/products (public Store API) and ?add-to-cart={id}&quantity={qty}
 */

const MAX_ITEMS = 10;
const MAX_QUANTITY = 20;
const MAX_RESULTS = 12;
const DETECT_CACHE_MS = 10 * 60 * 1000;
const FETCH_TIMEOUT_MS = 12000;
const NOTE = "NEXUS only prepares the cart. You sign in, check the price and pay on the shop's own site.";

export type ShopPlatform = "shopify" | "woocommerce";

export interface ShopProduct {
  id: string; // what cart_link expects: Shopify variant id, WooCommerce product/variation id
  productId: string;
  title: string;
  variant: string | null;
  price: number | null;
  currency: string | null;
  available: boolean;
  url: string;
}

/** Test hook: replaces the HTTP client (tests use a fake shop). */
let fetchImpl: typeof connectorFetch = connectorFetch;
export function setShopFetchForTests(fn: typeof connectorFetch | null): void {
  fetchImpl = fn || connectorFetch;
  detected.clear();
}

const detected = new Map<string, { platform: ShopPlatform; at: number }>();

/** The shop's origin, https only, never a private or local address. */
export function shopOrigin(input: unknown): string {
  const raw = String(input || "").trim();
  if (!raw) throw new Error("store is required, e.g. https://example-shop.com");
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    throw new Error("store must be a web address, e.g. https://example-shop.com");
  }
  if (url.protocol !== "https:") throw new Error("Only https shops are supported.");
  const host = url.hostname.toLowerCase();
  const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":");
  const local = host === "localhost" || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost") || !host.includes(".");
  if (isIp || local) throw new Error("That address is not a public shop.");
  return url.origin;
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetchImpl(url, { method: "GET", headers: { Accept: "application/json" }, timeoutMs: FETCH_TIMEOUT_MS, maxRetries: 1 });
  if (!res.ok) return null;
  const type = res.headers.get("content-type") || "";
  if (!/json/i.test(type)) return null;
  return res.json().catch(() => null);
}

interface ShopifyProduct {
  id?: string | number;
  title?: string;
  handle?: string;
  product_type?: string;
  vendor?: string;
  tags?: string[];
  variants?: { id?: string | number; title?: string; price?: string | number; available?: boolean }[];
}
interface WooProduct {
  id?: string | number;
  name?: string;
  prices?: { currency_minor_unit?: number; price?: string | number; currency_code?: string };
  is_in_stock?: boolean;
  permalink?: string;
}

/** Shopify or WooCommerce, by asking the shop's public product endpoints; remembered for ten minutes. */
export async function detectPlatform(origin: string): Promise<ShopPlatform | null> {
  const hit = detected.get(origin);
  if (hit && Date.now() - hit.at < DETECT_CACHE_MS) return hit.platform;
  const shopify = await getJson(`${origin}/products.json?limit=1`);
  let platform: ShopPlatform | null = shopify && typeof shopify === "object" && "products" in shopify && Array.isArray(shopify.products) ? "shopify" : null;
  if (!platform) {
    const woo = await getJson(`${origin}/wp-json/wc/store/v1/products?per_page=1`);
    if (Array.isArray(woo)) platform = "woocommerce";
  }
  if (platform) detected.set(origin, { platform, at: Date.now() });
  return platform;
}

const words = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1);

function matches(haystack: string, query: string): boolean {
  const h = haystack.toLowerCase();
  const q = words(query);
  return q.length === 0 || q.every((w) => h.includes(w));
}

async function shopifyProducts(origin: string, query: string): Promise<ShopProduct[]> {
  const body = (await getJson(`${origin}/products.json?limit=250`)) as { products?: ShopifyProduct[] } | null;
  const out: ShopProduct[] = [];
  for (const p of (body && body.products) || []) {
    const text = [p.title, p.handle, p.product_type, p.vendor, ...(Array.isArray(p.tags) ? p.tags : [])].filter(Boolean).join(" ");
    if (!matches(text, query)) continue;
    for (const v of p.variants || []) {
      out.push({
        id: String(v.id),
        productId: String(p.id),
        title: String(p.title || ""),
        variant: v.title && v.title !== "Default Title" ? String(v.title) : null,
        price: v.price != null && Number.isFinite(Number(v.price)) ? Number(v.price) : null,
        currency: null, // products.json carries no currency; the shop page shows it
        available: v.available !== false,
        url: `${origin}/products/${p.handle}${v.id ? `?variant=${v.id}` : ""}`,
      });
    }
  }
  return out;
}

async function wooProducts(origin: string, query: string): Promise<ShopProduct[]> {
  const body = (await getJson(`${origin}/wp-json/wc/store/v1/products?search=${encodeURIComponent(query)}&per_page=${MAX_RESULTS * 2}`)) as WooProduct[] | null;
  const out: ShopProduct[] = [];
  for (const p of Array.isArray(body) ? body : []) {
    const minor = Number(p.prices?.currency_minor_unit ?? 2);
    const raw = p.prices?.price;
    out.push({
      id: String(p.id),
      productId: String(p.id),
      title: String(p.name || ""),
      variant: null,
      price: raw != null && Number.isFinite(Number(raw)) ? Number(raw) / 10 ** minor : null,
      currency: p.prices?.currency_code ? String(p.prices.currency_code) : null,
      available: p.is_in_stock !== false,
      url: String(p.permalink || origin),
    });
  }
  return out;
}

export interface CartItem {
  id: string;
  quantity: number;
}

/** The link(s) that open the shop with the items in the cart. */
export function cartLinks(platform: ShopPlatform, origin: string, items: CartItem[]): Array<{ provider: string; url: string; howToUse: string }> {
  if (platform === "shopify") {
    const path = items.map((i) => `${encodeURIComponent(i.id)}:${i.quantity}`).join(",");
    return [{ provider: "Shop cart", url: `${origin}/cart/${path}`, howToUse: "Opens the shop with these items in the cart. Check the total, then sign in and pay there." }];
  }
  // WooCommerce adds one product per link; later links keep what earlier ones added.
  return items.map((i, n) => ({
    provider: `Shop cart (item ${n + 1} of ${items.length})`,
    url: `${origin}/?add-to-cart=${encodeURIComponent(i.id)}&quantity=${i.quantity}`,
    howToUse: items.length === 1 ? "Opens the shop with this item in the cart. Check the total, then sign in and pay there." : `Open the links in order; each adds one item to the same cart. Pay on the shop's site after the last one.`,
  }));
}

export class ShopCartConnector implements NexusConnector {
  readonly key = "shop_cart";
  readonly name = "Online Shops (Shopify & WooCommerce carts)";
  readonly category = "COMMERCE" as const;
  readonly description =
    "For shops built on Shopify or WooCommerce: finds products from the shop's public catalogue and builds a link that opens the shop with the cart already filled. You sign in and pay on the shop's own site.";
  readonly authType = "NO_AUTH" as const;
  readonly status = "ACTIVE" as const;
  readonly supportsWebhooks = false;
  readonly iconKey = "shopping-cart";

  async testConnection(): Promise<ConnectorConnectionTestResult> {
    return { success: true, status: "CONNECTED", accountIdentifier: "Cart links (no account needed)", latencyMs: 0, message: NOTE };
  }

  listTools(): ConnectorToolDefinition[] {
    return [
      {
        key: "shop.find_products",
        name: "Find Products in an Online Shop",
        description:
          "Search a Shopify or WooCommerce shop's public catalogue by shop address and words. Returns products with the id to use in shop.cart_link, price, availability and a product link. Works for the shop the user names; big marketplaces (Shopee, Lazada, Amazon) and delivery apps are not supported here.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          store: z.string().describe("The shop's web address, e.g. https://example-shop.com"),
          query: z.string().optional().describe("Words to look for, e.g. 'oat milk 1L'"),
        }),
      },
      {
        key: "shop.cart_link",
        name: "Build a Filled-Cart Link",
        description:
          "Build the link that opens a Shopify or WooCommerce shop with the given items already in the cart (ids from shop.find_products). Nothing is ordered or paid: the user opens the link, checks the total and pays on the shop's site.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          store: z.string().describe("The shop's web address"),
          items: z
            .array(z.object({ id: z.string().describe("Product or variant id from shop.find_products"), quantity: z.number().int().min(1).max(MAX_QUANTITY).default(1) }))
            .min(1)
            .max(MAX_ITEMS),
        }),
      },
    ];
  }

  async executeTool(toolKey: string, _context: ConnectorExecutionContext, input: Record<string, unknown>): Promise<ConnectorToolResult> {
    const fetchedAt = new Date().toISOString();
    const fail = (code: string, message: string, recoverable = true): ConnectorToolResult => ({ success: false, status: "FAILED", error: { code, message, recoverable }, fetchedAt, isLive: false });
    let origin: string;
    try {
      origin = shopOrigin(input?.store);
    } catch (err) {
      return fail("INVALID_INPUT", errorMessage(err, "Invalid shop address."));
    }
    let platform: ShopPlatform | null;
    try {
      platform = await detectPlatform(origin);
    } catch (err) {
      return fail("SHOP_UNREACHABLE", `The shop could not be reached (${errorMessage(err, "network error")}).`);
    }
    if (!platform) {
      return fail(
        "SHOP_NOT_SUPPORTED",
        "This shop is not built on Shopify or WooCommerce (or hides its catalogue), so NEXUS cannot prepare a cart. Open the shop and add the items yourself.",
        false
      );
    }
    if (toolKey === "shop.find_products") {
      const query = String(input?.query || "").trim().slice(0, 120);
      let products: ShopProduct[];
      try {
        products = platform === "shopify" ? await shopifyProducts(origin, query) : await wooProducts(origin, query);
      } catch (err) {
        return fail("SHOP_UNREACHABLE", `The shop's catalogue could not be read (${errorMessage(err, "network error")}).`);
      }
      return {
        success: true,
        status: "SUCCESS",
        data: { store: origin, platform, query: query || null, products: products.slice(0, MAX_RESULTS), totalMatches: products.length, canPlaceOrder: false, note: NOTE },
        fetchedAt,
        isLive: true,
      };
    }
    if (toolKey === "shop.cart_link") {
      const raw: unknown[] = Array.isArray(input?.items) ? input.items : [];
      const items: CartItem[] = raw
        .flatMap(item => {
          if (!item || typeof item !== "object" || !("id" in item)) return [];
          const id = String(item.id || "").trim().slice(0, 40);
          const requested = "quantity" in item ? Number(item.quantity) : 1;
          const quantity = Math.min(MAX_QUANTITY, Math.max(1, Math.round(requested || 1)));
          return [{ id, quantity }];
        })
        .filter((i) => /^[A-Za-z0-9_-]+$/.test(i.id))
        .slice(0, MAX_ITEMS);
      if (items.length === 0) return fail("INVALID_INPUT", "items needs at least one product id from shop.find_products.");
      return {
        success: true,
        status: "SUCCESS",
        data: { store: origin, platform, items, links: cartLinks(platform, origin, items), canPlaceOrder: false, note: NOTE },
        fetchedAt,
        isLive: false,
      };
    }
    return fail("UNKNOWN_TOOL", `Tool ${toolKey} is not supported by ${this.name}.`, false);
  }
}
