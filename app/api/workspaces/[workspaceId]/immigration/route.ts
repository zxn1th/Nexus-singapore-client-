import { staff, body, handle, type Params } from "@/lib/nexus/immigration/http";
import { dashboard, command } from "@/lib/nexus/immigration/service";
export const runtime = "nodejs";
export const GET = (req: Request, ctx: Params) =>
  handle(req, async () =>
    dashboard(
      await staff((await ctx.params).workspaceId, true),
      new URL(req.url).searchParams.get("caseId") ?? undefined,
    ),
  );
export const POST = (req: Request, ctx: Params) =>
  handle(req, async () =>
    command(await staff((await ctx.params).workspaceId, true), await body(req)),
  );
