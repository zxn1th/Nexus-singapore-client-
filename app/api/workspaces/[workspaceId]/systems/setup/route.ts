import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { checkWindowRateLimit, rateLimitMessage } from "@/lib/nexus/rate-limit";
import { getSystemsPage, saveAnswers } from "@/lib/nexus/systems/service";
import { runSetup } from "@/lib/nexus/systems/setup";

export const runtime = "nodejs";

const Body = z.object({ answers: z.unknown(), draft: z.boolean() });

/**
 * The 4 setup questions. draft=false saves the answers so far (after each step). draft=true asks
 * the user's own connected AI to draft the 8 parts; nothing else is sent anywhere. Owner or admin.
 */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    const body = Body.parse(await readJson(request));
    if (!body.draft) {
      await saveAnswers(user.id, workspaceId, body.answers);
      return json({ view: await getSystemsPage(user.id, workspaceId) });
    }
    const limit = checkWindowRateLimit(`systems-setup:${user.id}`, 10, 60 * 60 * 1000);
    if (!limit.allowed) return json({ error: rateLimitMessage(limit.retryAfterMs) }, 429);
    return json(await runSetup(user.id, workspaceId, body.answers));
  } catch (error) {
    return failure(error);
  }
}
