import { z } from "zod";
import {
  NexusConnector,
  ConnectorToolDefinition,
  ConnectorExecutionContext,
  ConnectorToolResult,
  ConnectorConnectionTestResult,
} from "../../core/types";
import { connectorFetch, ConnectorHttpError } from "../../core/http-client";

export class ShopifyConnector implements NexusConnector {
  readonly key = "shopify";
  readonly name = "Shopify";
  readonly category = "COMMERCE" as const;
  readonly authType = "API_KEY" as const;
  readonly status = "ACTIVE" as const;
  readonly description =
    "E-commerce intelligence and storefront catalog. Inspect live inventory, query customer orders, product variants, and fulfillment statuses.";
  readonly docsUrl = "https://shopify.dev/docs/api/admin-rest";
  readonly iconKey = "shopify";
  readonly supportsWebhooks = true;

  private static API_VERSION = "2024-01";

  private getShopDomain(credentials: Record<string, any>, config?: Record<string, any>): string {
    const raw = config?.shopDomain || credentials.shopDomain || credentials.domain || "";
    if (!raw) throw new Error("Shopify store domain (e.g. 'my-store.myshopify.com') is required.");
    return raw.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  }

  private getAuthHeaders(credentials: Record<string, any>) {
    const token = credentials.apiKey || credentials.accessToken || credentials.token;
    if (!token) throw new Error("Shopify Admin API access token (shpat_...) required.");
    return {
      "X-Shopify-Access-Token": token,
      "Content-Type": "application/json",
      "User-Agent": "NEXUS-AIOS",
    };
  }

  async testConnection(
    credentials: Record<string, any>,
    config?: Record<string, any>
  ): Promise<ConnectorConnectionTestResult> {
    const startTime = Date.now();
    try {
      const domain = this.getShopDomain(credentials, config);
      const headers = this.getAuthHeaders(credentials);

      const res = await connectorFetch(
        `https://${domain}/admin/api/${ShopifyConnector.API_VERSION}/shop.json`,
        { headers }
      );

      if (!res.ok) {
        return {
          success: false,
          status: res.status === 401 ? "EXPIRED" : "ERROR",
          latencyMs: Date.now() - startTime,
          error: `Shopify check returned HTTP ${res.status}`,
        };
      }

      const data = (await res.json()) as any;
      const shop = data.shop || {};
      return {
        success: true,
        status: "CONNECTED",
        accountIdentifier: `${shop.name || domain} (${shop.currency || "SGD"})`,
        latencyMs: Date.now() - startTime,
        message: `Verified Shopify store '${shop.name}' (${shop.domain}).`,
      };
    } catch (err: any) {
      return {
        success: false,
        status: "ERROR",
        latencyMs: Date.now() - startTime,
        error: err.message,
      };
    }
  }

  listTools(): ConnectorToolDefinition[] {
    return [
      {
        key: "shopify.list_products",
        name: "List Store Products",
        description: "Retrieve products in Shopify catalog with titles, status, vendor, and variants.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          limit: z.number().int().min(1).max(50).default(15),
          status: z.enum(["active", "archived", "draft"]).default("active"),
        }),
      },
      {
        key: "shopify.get_product",
        name: "Get Product Details",
        description: "Retrieve detailed description, price variants, inventory quantity, and tags for a product.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          productId: z.string().describe("Shopify Product ID"),
        }),
      },
      {
        key: "shopify.list_orders",
        name: "List Customer Orders",
        description: "List recent storefront orders with total price, currency, financial status, and fulfillment state.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          limit: z.number().int().min(1).max(30).default(15),
          status: z.enum(["open", "closed", "any"]).default("open"),
        }),
      },
      {
        key: "shopify.list_customers",
        name: "List Store Customers",
        description: "Query registered shoppers, total order counts, and lifetime customer spend.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          limit: z.number().int().min(1).max(30).default(15),
        }),
      },
    ];
  }

  async executeTool(
    toolKey: string,
    context: ConnectorExecutionContext,
    input: Record<string, any>
  ): Promise<ConnectorToolResult> {
    try {
      const domain = this.getShopDomain(context.credentials, context.config);
      const headers = this.getAuthHeaders(context.credentials);
      const baseUrl = `https://${domain}/admin/api/${ShopifyConnector.API_VERSION}`;

      switch (toolKey) {
        case "shopify.list_products": {
          const limit = Math.min(input.limit || 15, 50);
          const res = await connectorFetch(
            `${baseUrl}/products.json?limit=${limit}&status=${input.status || "active"}`,
            { headers }
          );
          if (!res.ok) throw new ConnectorHttpError(res.status, "SHOPIFY_PRODUCTS_FAILED", "Failed to list products.");

          const data = (await res.json()) as any;
          const products = (data.products || []).map((p: any) => ({
            id: p.id,
            title: p.title,
            vendor: p.vendor,
            productType: p.product_type,
            status: p.status,
            variantsCount: p.variants?.length || 0,
            price: p.variants?.[0]?.price,
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { count: products.length, products },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "shopify.get_product": {
          const res = await connectorFetch(`${baseUrl}/products/${encodeURIComponent(input.productId)}.json`, {
            headers,
          });
          if (!res.ok) throw new ConnectorHttpError(res.status, "NOT_FOUND", `Product ${input.productId} not found.`);

          const data = (await res.json()) as any;
          const p = data.product || {};
          return {
            success: true,
            status: "SUCCESS",
            data: {
              id: p.id,
              title: p.title,
              description: p.body_html?.replace(/<[^>]+>/g, "").slice(0, 1000),
              vendor: p.vendor,
              status: p.status,
              variants: (p.variants || []).map((v: any) => ({
                id: v.id,
                title: v.title,
                price: v.price,
                inventoryQuantity: v.inventory_quantity,
              })),
              isUntrustedExternalData: true,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "shopify.list_orders": {
          const limit = Math.min(input.limit || 15, 30);
          const res = await connectorFetch(
            `${baseUrl}/orders.json?limit=${limit}&status=${input.status || "open"}`,
            { headers }
          );
          if (!res.ok) throw new ConnectorHttpError(res.status, "ORDERS_FAILED", "Failed to list orders.");

          const data = (await res.json()) as any;
          const orders = (data.orders || []).map((o: any) => ({
            id: o.id,
            name: o.name,
            totalPrice: o.total_price,
            currency: o.currency,
            financialStatus: o.financial_status,
            fulfillmentStatus: o.fulfillment_status,
            customerEmail: o.customer?.email,
            createdAt: o.created_at,
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { count: orders.length, orders },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "shopify.list_customers": {
          const limit = Math.min(input.limit || 15, 30);
          const res = await connectorFetch(`${baseUrl}/customers.json?limit=${limit}`, { headers });
          if (!res.ok) throw new ConnectorHttpError(res.status, "CUSTOMERS_FAILED", "Failed to list customers.");

          const data = (await res.json()) as any;
          const customers = (data.customers || []).map((c: any) => ({
            id: c.id,
            email: c.email,
            firstName: c.first_name,
            lastName: c.last_name,
            ordersCount: c.orders_count,
            totalSpent: c.total_spent,
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { count: customers.length, customers },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        default:
          return {
            success: false,
            status: "FAILED",
            error: { code: "UNKNOWN_TOOL", message: `Tool ${toolKey} not supported by Shopify connector.` },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
      }
    } catch (err: any) {
      return {
        success: false,
        status: "FAILED",
        error: {
          code: err.code || "CONNECTOR_ERROR",
          message: err.message || "Shopify error.",
          retryAfterMs: err.retryAfterMs,
        },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }
  }
}
