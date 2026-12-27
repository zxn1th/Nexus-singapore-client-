import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { Filters, filtersFromQuery } from "@/lib/nexus/product-finder/rules";
import { listProducts, listSaved } from "@/lib/nexus/product-finder/service";
import { findProducts } from "@/lib/nexus/product-finder/research";
import { exportForShopee } from "@/lib/nexus/shop/export";
import { checkWindowRateLimit, rateLimitMessage } from "@/lib/nexus/rate-limit";

export const runtime = "nodejs";

/**
 * Product Finder (owner-only test feature). GET: the dashboard (top 10), a search (?q=&niche=&minPrice=
 * &maxPrice=&saturation=&minScore=) or the saved list (?view=saved).
 */
export async function GET(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    const params = new URL(request.url).searchParams;
    if (params.get("view") === "saved") return json({ items: await listSaved(user, workspaceId) });
    params.delete("view");
    return json(await listProducts(user, workspaceId, filtersFromQuery(params)));
  } catch (error) {
    return failure(error);
  }
}

const Post = z.discriminatedUnion("action", [
  z.object({ action: z.literal("find"), filters: Filters.optional() }),
  z.object({ action: z.literal("exportShopee"), productIds: z.array(z.string().min(1).max(40)).min(1).max(200) }),
]);

/** "Find products": the user's own AI suggests up to 10, NEXUS checks public prices where it may. */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    const body = Post.parse(await readJson(request));
    // "Export for Shopee" for several products (e.g. the saved list). A file only; NEXUS never uploads.
    if (body.action === "exportShopee") return json(await exportForShopee(user, workspaceId, body.productIds));
    const limit = checkWindowRateLimit(`product-finder:${user.id}`, 6, 60 * 60 * 1000);
    if (!limit.allowed) return json({ error: rateLimitMessage(limit.retryAfterMs) }, 429);
    const result = await findProducts(user, workspaceId, body.filters || {});
    return json({ result, list: await listProducts(user, workspaceId, {}) });
  } catch (error) {
    return failure(error);
  }
}
