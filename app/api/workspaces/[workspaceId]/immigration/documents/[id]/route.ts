import {
  staff,
  handle,
  attachment,
  suffix,
  type Params,
} from "@/lib/nexus/immigration/http";
import { documentRead } from "@/lib/nexus/immigration/pack";
export const runtime = "nodejs";
export const GET = (req: Request, ctx: Params<{ id: string }>) =>
  handle(req, async () => {
    const { workspaceId, id } = await ctx.params;
    const page = new URL(req.url).searchParams.get("page");
    const doc = await documentRead(
      workspaceId,
      (await staff(workspaceId)).userId,
      id,
      page === null ? undefined : Number(page),
    );
    return doc.data
      ? attachment(doc.data, doc.mime, "original-" + id + suffix(doc.mime))
      : doc;
  });
