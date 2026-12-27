import { apiUser, assertOrigin, failure, json } from "@/lib/auth/http";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { openFolder } from "@/lib/nexus/brain-folder/sync";
import { brainFolderAvailable } from "@/lib/nexus/brain-folder/rules";

export const runtime = "nodejs";

/** Opens the watched folder in Explorer on this PC (only the saved folder, never a path from the request). */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);
    if (!brainFolderAvailable()) return json({ error: "Open the folder from the NEXUS desktop app on your PC." }, 400);
    await openFolder(workspaceId);
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
