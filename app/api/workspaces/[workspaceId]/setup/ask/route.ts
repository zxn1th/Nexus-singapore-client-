import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { checkWindowRateLimit, rateLimitMessage } from "@/lib/nexus/rate-limit";
import { secondBrainRetrieval } from "@/lib/nexus/second-brain/retrieval";
import { askTourAi, resolveTourAi } from "@/lib/ai/setup-ai.server";
import {
  ASK_SNIPPET_LIMIT,
  MAX_ASK_QUESTION,
  NOT_IN_FILES_ANSWER,
  buildGroundedAnswerMessages,
  uniqueSourceTitles,
} from "@/lib/ai/setup-help";
import { AI_NOT_CONFIGURED_MESSAGE } from "@/lib/ai/connection.service";

export const runtime = "nodejs";

const AskSchema = z.object({ question: z.string().trim().min(1, "Type a question first.").max(MAX_ASK_QUESTION) });

/**
 * "Ask your Second Brain a question": finds the best-matching snippets, then has the
 * user's own AI answer only from them, naming the documents. No match, no AI call.
 */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN", "MANAGER", "MEMBER"]);
    const limit = checkWindowRateLimit(`setup-ask:${user.id}`, 20, 60 * 1000);
    if (!limit.allowed) return json({ error: rateLimitMessage(limit.retryAfterMs) }, 429);
    const { question } = AskSchema.parse(await readJson(request));

    const results = await secondBrainRetrieval.search({ workspaceId, userId: user.id, query: question, limit: ASK_SNIPPET_LIMIT });
    if (results.length === 0) {
      return json({ answer: NOT_IN_FILES_ANSWER, sources: [], foundInFiles: false });
    }

    const ai = await resolveTourAi(workspaceId, user.id);
    if (!ai) return json({ code: "AI_NOT_CONFIGURED", error: AI_NOT_CONFIGURED_MESSAGE }, 409);

    const reply = await askTourAi(ai, buildGroundedAnswerMessages(question, results));
    if (!reply.ok) return json({ error: reply.error.title, nextStep: reply.error.nextStep, kind: reply.error.kind }, 502);

    return json({ answer: reply.text, sources: uniqueSourceTitles(results), foundInFiles: true });
  } catch (error) {
    return failure(error);
  }
}
