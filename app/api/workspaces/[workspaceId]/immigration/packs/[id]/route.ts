import {
  staff,
  handle,
  attachment,
  type Params,
} from "@/lib/nexus/immigration/http";
import { downloadPack } from "@/lib/nexus/immigration/pack";
export const runtime = "nodejs";
export const GET = (req: Request, ctx: Params<{ id: string }>) =>
  handle(req, async () => {
    const { workspaceId, id } = await ctx.params;
    const { bytes, revision } = await downloadPack(
      workspaceId,
      (await staff(workspaceId)).userId,
      id,
    );
    return attachment(
      bytes,
      "application/zip",
      "review-r" + revision + "-" + id + ".zip",
    );
  });
