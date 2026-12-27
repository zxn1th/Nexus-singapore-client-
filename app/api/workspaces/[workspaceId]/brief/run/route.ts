import { apiUser, assertOrigin, failure, json } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { generateBrief } from "@/lib/nexus/brief/service";
import { checkWindowRateLimit, rateLimitMessage } from "@/lib/nexus/rate-limit";

export const runtime = "nodejs";

/** "Write it now": writes (or rewrites) today's brief and, if "Also send it to my Telegram" is on, sends it. */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);
    // Each run reads Stripe, Instagram and the calendar and may call the AI, so keep it to a few an hour.
    const limit = checkWindowRateLimit(`brief-run:${user.id}`, 6, 60 * 60 * 1000);
    if (!limit.allowed) return json({ error: rateLimitMessage(limit.retryAfterMs) }, 429);
    const brief = await generateBrief(workspaceId, { userId: user.id, sendTelegram: true, resend: true });
    return json({ brief });
  } catch (error) {
    return failure(error);
  }
}
