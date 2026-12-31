import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { workBoard, doWork } from "@/lib/nexus/customer-work/service";
import { checkWindowRateLimit, rateLimitMessage } from "@/lib/nexus/rate-limit";

export const runtime = "nodejs";
type Context = { params: Promise<{ workspaceId: string }> };

export async function GET(request: Request, context: Context) {
  try {
    const user = await apiUser();
    const { workspaceId } = await context.params;
    const params = new URL(request.url).searchParams;
    const page = Number(params.get("page"));
    if (!Number.isSafeInteger(page) || page < 0 || page > 100000) return json({ error: "Invalid page." }, 400);
    return json(await workBoard({ userId: user.id, workspaceId }, (params.get("q") || "").trim().slice(0, 100), page, params.get("closed") === "1"));
  } catch (error) { return failure(error); }
}

export async function POST(request: Request, context: Context) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await context.params;
    const limit = checkWindowRateLimit("customer-work:" + user.id, 60, 60000);
    if (!limit.allowed) return json({ error: rateLimitMessage(limit.retryAfterMs) }, 429);
    return json(await doWork({ userId: user.id, workspaceId }, await readJson(request), request.signal));
  } catch (error) { return failure(error); }
}
