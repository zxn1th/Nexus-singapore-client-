// Credit-free checks for the online-shop cart connector: Shopify and WooCommerce detection,
// product search, cart links, address safety. fetch is faked; no network calls.
//   npm run test:shop-cart
import assert from "node:assert/strict";
import { ShopCartConnector, setShopFetchForTests, shopOrigin, cartLinks } from "../lib/nexus/connectors/adapters/shop/shop-cart.connector.ts";
import { connectorRegistry } from "../lib/nexus/connectors/registry.ts";
import { filterConnectorToolKeysForRole } from "../lib/nexus/connectors/agent-tool-access.ts";
import { CONNECTOR_DOCS } from "../lib/nexus/connectors/docs/connector-docs.ts";

const ctx = { workspaceId: "w", userId: "u", connectionId: "public_virtual", credentials: {} };
const shop = new ShopCartConnector();

const SHOPIFY = {
  products: [
    { id: 1, title: "House Blend Coffee", handle: "house-blend", product_type: "Coffee", tags: ["beans"], variants: [{ id: 111, title: "250g", price: "18.00", available: true }, { id: 112, title: "1kg", price: "60.00", available: false }] },
    { id: 2, title: "Oat Milk 1L", handle: "oat-milk", product_type: "Milk", tags: [], variants: [{ id: 221, title: "Default Title", price: "4.50", available: true }] },
  ],
};
const WOO = [
  { id: 77, name: "Oat Milk Barista 1L", permalink: "https://woo.example/product/oat-milk", prices: { price: "550", currency_code: "SGD", currency_minor_unit: 2 }, is_in_stock: true },
];

function fakeShop({ shopify = false, woo = false, down = false } = {}) {
  const calls = [];
  setShopFetchForTests(async (url) => {
    calls.push(String(url));
    if (down) throw new TypeError("fetch failed");
    const u = new URL(url);
    const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    if (u.pathname === "/products.json") return shopify ? json(SHOPIFY) : new Response("<html>not found</html>", { status: 404, headers: { "content-type": "text/html" } });
    if (u.pathname === "/wp-json/wc/store/v1/products") return woo ? json(WOO) : new Response("<html>", { status: 404, headers: { "content-type": "text/html" } });
    return new Response("<html>", { status: 200, headers: { "content-type": "text/html" } });
  });
  return calls;
}

let passed = 0;
async function check(name, fn) {
  try {
    await fn();
  } finally {
    setShopFetchForTests(null);
  }
  passed += 1;
  console.log(`ok - ${name}`);
}

await check("shop addresses: https only, no local or private hosts, bare domains accepted", () => {
  assert.equal(shopOrigin("example-shop.com/collections/all"), "https://example-shop.com");
  assert.equal(shopOrigin("https://Shop.Example.SG/"), "https://shop.example.sg");
  for (const bad of ["http://example.com", "https://localhost:3000", "https://127.0.0.1", "https://10.0.0.5", "https://[::1]", "https://intranet", "https://box.local", ""]) {
    assert.throws(() => shopOrigin(bad), new RegExp("public shop|https|required|web address"), bad);
  }
});

await check("Shopify: detected from /products.json, search matches words, one cart link with all variants", async () => {
  const calls = fakeShop({ shopify: true });
  const found = await shop.executeTool("shop.find_products", ctx, { store: "https://beans.example", query: "coffee" });
  assert.equal(found.success, true, JSON.stringify(found.error));
  assert.equal(found.data.platform, "shopify");
  assert.deepEqual(found.data.products.map((p) => [p.id, p.title, p.variant, p.price, p.available]), [["111", "House Blend Coffee", "250g", 18, true], ["112", "House Blend Coffee", "1kg", 60, false]]);
  assert.equal(found.data.products[0].url, "https://beans.example/products/house-blend?variant=111");
  assert.equal(found.data.canPlaceOrder, false);

  const link = await shop.executeTool("shop.cart_link", ctx, { store: "beans.example", items: [{ id: "111", quantity: 2 }, { id: "221" }] });
  assert.equal(link.success, true);
  assert.equal(link.data.links.length, 1);
  assert.equal(link.data.links[0].url, "https://beans.example/cart/111:2,221:1");
  assert.equal(calls.filter((c) => c.includes("limit=1")).length, 1, "platform detection is remembered between calls");

  const all = await shop.executeTool("shop.find_products", ctx, { store: "https://beans.example" });
  assert.equal(all.data.totalMatches, 3, "no query lists every variant");
});

await check("WooCommerce: detected from the Store API, prices in major units, one link per item in order", async () => {
  fakeShop({ woo: true });
  const found = await shop.executeTool("shop.find_products", ctx, { store: "https://woo.example", query: "oat milk" });
  assert.equal(found.data.platform, "woocommerce");
  assert.deepEqual(found.data.products[0], { id: "77", productId: "77", title: "Oat Milk Barista 1L", variant: null, price: 5.5, currency: "SGD", available: true, url: "https://woo.example/product/oat-milk" });
  const link = await shop.executeTool("shop.cart_link", ctx, { store: "https://woo.example", items: [{ id: "77", quantity: 3 }, { id: "78", quantity: 1 }] });
  assert.deepEqual(link.data.links.map((l) => l.url), ["https://woo.example/?add-to-cart=77&quantity=3", "https://woo.example/?add-to-cart=78&quantity=1"]);
  assert.match(link.data.links[0].howToUse, /in order/);
});

await check("unsupported shop and unreachable shop fail in plain words; bad ids and quantities are cleaned", async () => {
  fakeShop({});
  const none = await shop.executeTool("shop.find_products", ctx, { store: "https://custom.example", query: "x" });
  assert.equal(none.success, false);
  assert.equal(none.error.code, "SHOP_NOT_SUPPORTED");
  assert.match(none.error.message, /not built on Shopify or WooCommerce/);

  fakeShop({ down: true });
  const down = await shop.executeTool("shop.cart_link", ctx, { store: "https://gone.example", items: [{ id: "1" }] });
  assert.equal(down.error.code, "SHOP_UNREACHABLE");

  fakeShop({ shopify: true });
  const bad = await shop.executeTool("shop.cart_link", ctx, { store: "https://beans.example", items: [{ id: "../../admin", quantity: 1 }] });
  assert.equal(bad.error.code, "INVALID_INPUT");
  const clamp = await shop.executeTool("shop.cart_link", ctx, { store: "https://beans.example", items: [{ id: "111", quantity: 999 }] });
  assert.equal(clamp.data.items[0].quantity, 20);
  const unknown = await shop.executeTool("shop.nope", ctx, { store: "https://beans.example" });
  assert.equal(unknown.error.code, "UNKNOWN_TOOL");
  assert.deepEqual(cartLinks("shopify", "https://s.example", [{ id: "9", quantity: 1 }])[0].url, "https://s.example/cart/9:1");
});

await check("registered as a public no-auth connector with docs; daily-life and general agents get the tools, finance does not", () => {
  const def = connectorRegistry.get("shop_cart");
  assert.ok(def, "shop_cart registered");
  assert.equal(def.authType, "NO_AUTH");
  assert.deepEqual(def.listTools().map((t) => t.key), ["shop.find_products", "shop.cart_link"]);
  assert.ok(def.listTools().every((t) => t.actionClass === "READ_EXTERNAL" && t.riskLevel === "LOW"), "links only, nothing is bought");
  assert.ok(CONNECTOR_DOCS.shop_cart && /never logs in or pays/.test(CONNECTOR_DOCS.shop_cart.overview));
  const keys = ["shop.find_products", "shop.cart_link"];
  assert.deepEqual(filterConnectorToolKeysForRole("daily_life", keys), keys);
  assert.deepEqual(filterConnectorToolKeysForRole("general", keys), keys);
  assert.deepEqual(filterConnectorToolKeysForRole("finance", keys), []);
});

console.log(`\n${passed} checks passed`);
