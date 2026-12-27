import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { setCheck } from "@/lib/nexus/systems/service";

export const runtime = "nodejs";

const Body = z.object({
  systemKey: z.string().min(1).max(20),
  itemId: z.string().min(1).max(20),
  list: z.enum(["week", "pdpa"]),
  done: z.boolean(),
});

/** Tick or untick a checklist item. Any member of the workspace. */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    return json(await setCheck(user.id, workspaceId, Body.parse(await readJson(request))));
  } catch (error) {
    return failure(error);
  }
}
