import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { checkWindowRateLimit, rateLimitMessage } from "@/lib/nexus/rate-limit";
import { askTourAi, resolveTourAi } from "@/lib/ai/setup-ai.server";
import { MAX_HELP_HISTORY, MAX_HELP_QUESTION, buildHelpMessages } from "@/lib/ai/setup-help";
import { AI_NOT_CONFIGURED_MESSAGE } from "@/lib/ai/connection.service";

export const runtime = "nodejs";

const HelpSchema = z.object({
  question: z.string().trim().min(1, "Type a question first.").max(MAX_HELP_QUESTION),
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(1500) }))
    .max(MAX_HELP_HISTORY * 2)
    .optional(),
});

/** The Getting started "Help" chat: answers how-do-I questions from the built-in help text, using the user's AI. */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN", "MANAGER", "MEMBER"]);
    const limit = checkWindowRateLimit(`setup-help:${user.id}`, 30, 60 * 1000);
    if (!limit.allowed) return json({ error: rateLimitMessage(limit.retryAfterMs) }, 429);
    const { question, history } = HelpSchema.parse(await readJson(request));

    const ai = await resolveTourAi(workspaceId, user.id);
    if (!ai) return json({ code: "AI_NOT_CONFIGURED", error: AI_NOT_CONFIGURED_MESSAGE }, 409);

    const reply = await askTourAi(ai, buildHelpMessages(question, history));
    if (!reply.ok) return json({ error: reply.error.title, nextStep: reply.error.nextStep, kind: reply.error.kind }, 502);
    return json({ answer: reply.text });
  } catch (error) {
    return failure(error);
  }
}
