import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { revertSystem, saveSystem } from "@/lib/nexus/systems/service";

export const runtime = "nodejs";

const Body = z.union([z.object({ revert: z.literal(true) }), z.object({ text: z.unknown() })]);

/** "Edit this system" > Save, or "Go back to NEXUS's draft". Owner or admin. Text only. */
export async function PATCH(request: Request, props: { params: Promise<{ workspaceId: string; systemKey: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId, systemKey } = await props.params;
    const body = Body.parse(await readJson(request));
    const text = "revert" in body ? await revertSystem(user.id, workspaceId, systemKey) : await saveSystem(user.id, workspaceId, systemKey, body.text);
    return json({ text });
  } catch (error) {
    return failure(error);
  }
}
