import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { body, handle, limit, uploadSession } from "@/lib/nexus/immigration/http";
import { ensure } from "@/lib/nexus/immigration/policy";
import { checkSession } from "@/lib/nexus/immigration/intake";
import { submitProfile } from "@/lib/nexus/immigration/service";
import { suggestProfile } from "@/lib/nexus/immigration/assistant-model";

export const runtime = "nodejs";
export const POST = (req: Request) => handle(req, async () => {
  limit("profile", 80);
  const cookie = await uploadSession();
  const { g, questionnaire } = await checkSession(prisma, cookie);
  ensure(questionnaire);
  limit("profile-" + g.id, 10);
  const data = z.union([
    z.object({ notes: z.string().trim().min(5).max(500) }).strict(),
    z.object({ profile: z.unknown() }).strict(),
  ]).parse(await body(req));
  if ("notes" in data) return suggestProfile(data.notes);
  return submitProfile(cookie, data.profile);
});
