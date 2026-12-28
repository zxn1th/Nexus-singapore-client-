import { apiUser, assertOrigin, failure, json } from "@/lib/auth/http";
import { requireWorkspaceAccess, requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { addLibraryItem, listLibrary } from "@/lib/nexus/reels/reel-library";
import { INSTAGRAM_REEL_MAX_BYTES } from "@/lib/nexus/media/temp-upload";
import { errorMessage } from "@/lib/error-message";

export const runtime = "nodejs";

const USER_FACING = /MP4|MOV|300 MB|video|upload/i;

/** Every video in the Second Brain reels library, with where NEXUS has planned or posted it. */
export async function GET(_request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);
    return json({ items: await listLibrary(workspaceId) });
  } catch (error) {
    return failure(error);
  }
}

function header(request: Request, name: string): string | undefined {
  try {
    return decodeURIComponent(request.headers.get(name) || "") || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Adds one video to the library. The raw file is the request body (streamed to
 * disk); name (its path in the chosen folder), size, title, series, episode and
 * hold are query parameters; the caption is in the x-reel-caption header (URI-encoded).
 */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);

    const url = new URL(request.url);
    const name = (url.searchParams.get("name") || "").replace(/\\/g, "/").slice(0, 400);
    const size = Number(url.searchParams.get("size"));
    if (!name) return json({ error: "The video has no name." }, 400);
    if (!Number.isInteger(size) || size <= 0) return json({ error: "The video size is missing." }, 400);
    if (size > INSTAGRAM_REEL_MAX_BYTES) return json({ error: "Video is larger than Instagram's 300 MB reel limit." }, 400);
    if (!request.body) return json({ error: "No video was sent." }, 400);
    const episodeParam = url.searchParams.get("episode");
    const episode = episodeParam ? Number(episodeParam) : null;

    const result = await addLibraryItem({
      workspaceId,
      originalName: name,
      expectedSize: size,
      title: url.searchParams.get("title") || name.split("/").pop() || "Reel",
      caption: header(request, "x-reel-caption"),
      series: url.searchParams.get("series") || null,
      episode: episode !== null && Number.isInteger(episode) && episode >= 0 && episode < 10000 ? episode : null,
      onHold: url.searchParams.get("hold") === "true",
      body: request.body,
    });
    return json(result);
  } catch (error) {
    if (errorMessage(error, "") && USER_FACING.test(errorMessage(error, ""))) return json({ error: errorMessage(error, "") }, 400);
    return failure(error);
  }
}
