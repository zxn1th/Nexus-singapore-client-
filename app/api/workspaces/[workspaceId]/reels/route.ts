import { apiUser, failure, json } from "@/lib/auth/http";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { connectedInstagramAccounts } from "@/lib/nexus/reels/accounts";
import { listQueued, countPosted, reelsFolder } from "@/lib/nexus/reels/library";

export const runtime = "nodejs";

/** Reels waiting to be posted, per connected Instagram account (regular and trial). */
export async function GET(_request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);
    const accounts = await connectedInstagramAccounts(workspaceId);
    const queues = [];
    for (const account of accounts) {
      for (const trial of [false, true]) {
        queues.push({
          account,
          trial,
          folder: reelsFolder(account, trial),
          queued: await listQueued(account, trial),
          posted: await countPosted(account, trial),
        });
      }
    }
    return json({ accounts, queues });
  } catch (error) {
    return failure(error);
  }
}
