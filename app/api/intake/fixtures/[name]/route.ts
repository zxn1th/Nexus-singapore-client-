import {
  handle,
  attachment,
  uploadSession,
  limit,
} from "@/lib/nexus/immigration/http";
import { checkSession } from "@/lib/nexus/immigration/intake";
import { ensure, fixtureMode } from "@/lib/nexus/immigration/policy";
import { syntheticFixtures } from "@/lib/nexus/immigration/evidence";
import { prisma } from "@/lib/prisma";
export const runtime = "nodejs";
export const GET = (req: Request, ctx: { params: Promise<{ name: string }> }) =>
  handle(req, async () => {
    limit("samples", 140);
    ensure(fixtureMode());
    ensure(!(await checkSession(prisma, await uploadSession())).questionnaire);
    const { name } = await ctx.params;
    const files = syntheticFixtures();
    ensure(Object.hasOwn(files, name));
    return attachment(
      files[name],
      name.endsWith("pdf")
        ? "application/pdf"
        : name.endsWith("jpg")
          ? "image/jpeg"
          : "image/png",
      name,
    );
  });
