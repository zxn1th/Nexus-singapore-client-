import { z } from "zod";
import { body, handle, limit, staff, type Params } from "@/lib/nexus/immigration/http";
import { reviewEmployment } from "@/lib/nexus/immigration/employment-review";
import { interpretQuestion } from "@/lib/nexus/immigration/assistant-model";

export const runtime = "nodejs";
export const POST = (req: Request, ctx: Params) => handle(req, async () => {
  const actor = await staff((await ctx.params).workspaceId);
  limit("ask-" + actor.userId, 15);
  const input = z.union([
    z.object({ question: z.string().trim().min(2).max(300) }).strict(),
    z.object({ caseId: z.string().min(1).max(120), revision: z.number().int().positive() }).strict(),
  ]).parse(await body(req));
  if ("question" in input) return interpretQuestion(input.question);
  return reviewEmployment(actor, input.caseId, input.revision);
});
