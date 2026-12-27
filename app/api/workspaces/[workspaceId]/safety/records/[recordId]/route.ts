import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { deleteSafetyRecord, updateSafetyRecord, withFlag } from "@/lib/nexus/safety/registers";

export const runtime = "nodejs";

const Body = z.object({ changes: z.record(z.string(), z.any()) });

/** Changes some fields of a record (close a permit, mark an incident reported, move a date). */
export async function PATCH(request: Request, props: { params: Promise<{ workspaceId: string; recordId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId, recordId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);
    const { changes } = Body.parse(await readJson(request));
    return json({ record: withFlag(await updateSafetyRecord(workspaceId, recordId, changes)) });
  } catch (error) {
    return failure(error);
  }
}

/** Deletes a record. */
export async function DELETE(request: Request, props: { params: Promise<{ workspaceId: string; recordId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId, recordId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);
    return json({ deleted: await deleteSafetyRecord(workspaceId, recordId) });
  } catch (error) {
    return failure(error);
  }
}
