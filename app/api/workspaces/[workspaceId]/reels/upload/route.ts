import { apiUser, assertOrigin, failure, json } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { connectedInstagramAccounts } from "@/lib/nexus/reels/accounts";
import { normaliseAccount, saveUploadedReel } from "@/lib/nexus/reels/library";
import { errorMessage } from "@/lib/error-message";

export const runtime = "nodejs";

const USER_FACING = /MP4|MOV|300 MB|video|username/i;

/**
 * Adds one video to an account's reels queue. The raw file is the request body
 * (streamed to disk, never held in memory); account, trial and name are query
 * parameters, an optional caption is in the x-reel-caption header (URI-encoded).
 */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);

    const url = new URL(request.url);
    const account = normaliseAccount(url.searchParams.get("account") || "");
    if (!(await connectedInstagramAccounts(workspaceId)).includes(account)) {
      return json({ error: `@${account} is not a connected Instagram account.` }, 400);
    }
    if (!request.body) return json({ error: "No video was sent." }, 400);
    let caption: string | undefined;
    try {
      caption = decodeURIComponent(request.headers.get("x-reel-caption") || "") || undefined;
    } catch {
      caption = undefined;
    }
    const reel = await saveUploadedReel({
      account,
      trial: url.searchParams.get("trial") === "true",
      fileName: url.searchParams.get("name") || "reel.mp4",
      body: request.body,
      caption,
    });
    return json({ reel });
  } catch (error) {
    if (errorMessage(error, "") && USER_FACING.test(errorMessage(error, ""))) return json({ error: errorMessage(error, "") }, 400);
    return failure(error);
  }
}
