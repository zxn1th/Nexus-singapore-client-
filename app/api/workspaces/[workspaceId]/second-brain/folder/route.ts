import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceAccess, requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { getFolderStatus, syncFolder, updateFolderSettings } from "@/lib/nexus/brain-folder/sync";
import { brainFolderAvailable } from "@/lib/nexus/brain-folder/rules";

export const runtime = "nodejs";

const Body = z.object({
  enabled: z.boolean().optional(),
  folderPath: z.string().max(500).nullable().optional(),
  syncNow: z.boolean().optional(),
});

/** The watched NEXUS Brain folder: path, files synced, last sync and per-file problems. */
export async function GET(_request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);
    return json({ ...(await getFolderStatus(workspaceId)), available: brainFolderAvailable() });
  } catch (error) {
    return failure(error);
  }
}

/**
 * Owners and admins switch watching on or off, change the folder, or sync now.
 * Only NEXUS running on this PC can watch one of its folders.
 */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);
    if (!brainFolderAvailable()) return json({ error: "The NEXUS Brain folder works in the NEXUS desktop app on your PC." }, 400);
    const body = Body.parse(await readJson(request));
    if (body.enabled !== undefined || body.folderPath !== undefined) {
      await updateFolderSettings(workspaceId, user.id, { enabled: body.enabled, folderPath: body.folderPath });
    } else if (body.syncNow) {
      await syncFolder(workspaceId);
    }
    return json({ ...(await getFolderStatus(workspaceId)), available: true });
  } catch (error) {
    return failure(error);
  }
}
