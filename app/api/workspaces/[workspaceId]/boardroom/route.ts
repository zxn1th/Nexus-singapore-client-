import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { checkWindowRateLimit, rateLimitMessage } from "@/lib/nexus/rate-limit";
import { resolveTourAi } from "@/lib/ai/setup-ai.server";
import { AI_NOT_CONFIGURED_MESSAGE } from "@/lib/ai/connection.service";
import { boardroomNumbers } from "@/lib/nexus/boardroom/numbers";
import { listSessions, startSession } from "@/lib/nexus/boardroom/store";
import { askWith } from "@/lib/nexus/boardroom/ai";
import { StartSchema } from "@/lib/nexus/boardroom/rules";

export const runtime = "nodejs";
export const maxDuration = 300;

/** Owner and admins only: the Boardroom reads the business's invoices and money numbers. */
const MANAGERS = ["OWNER", "ADMIN"] as const;
const COUNCILS_PER_HOUR = 10;

/** Past sessions, plus the NEXUS numbers a new session would use. Read only. */
export async function GET(_request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, [...MANAGERS]);
    const [sessions, numbers, ai] = await Promise.all([listSessions(workspaceId), boardroomNumbers(workspaceId), resolveTourAi(workspaceId, user.id)]);
    return json({ sessions, numbers, aiConnected: Boolean(ai) });
  } catch (error) {
    return failure(error);
  }
}

/**
 * Runs one council on the user's own AI (2 calls quick, 3 full) and saves it. It only advises:
 * nothing is sent, posted, paid or changed.
 */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, [...MANAGERS]);
    const body = StartSchema.parse(await readJson(request));
    const ai = await resolveTourAi(workspaceId, user.id);
    if (!ai) return json({ code: "AI_NOT_CONFIGURED", error: AI_NOT_CONFIGURED_MESSAGE }, 409);
    const limit = checkWindowRateLimit(`boardroom:${user.id}`, COUNCILS_PER_HOUR, 60 * 60 * 1000);
    if (!limit.allowed) return json({ error: rateLimitMessage(limit.retryAfterMs) }, 429);
    const { mode, lenses, ...brief } = body;
    const session = await startSession(workspaceId, user.id, { brief, mode, lenses }, askWith(ai));
    return json({ session });
  } catch (error) {
    return failure(error);
  }
}
