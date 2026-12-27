import { apiUser, assertOrigin, failure, json } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { UPLOAD_PIECE_BYTES, appendPiece } from "@/lib/nexus/chat-reader/imports";

export const runtime = "nodejs";

/** One piece of the export file (raw bytes, ?offset=N). Each piece is under the app's 10 MB request limit. Owner only. */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string; importId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId, importId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER"]);
    // A declared length is required: it bounds what is read into memory (a body without one could be any size).
    const declared = Number(request.headers.get("content-length") || "0");
    if (!Number.isInteger(declared) || declared <= 0) return json({ error: "Invalid request." }, 411);
    if (declared > UPLOAD_PIECE_BYTES) return json({ error: "A piece of the file was too big. Choose the file again." }, 413);
    const offset = Number(new URL(request.url).searchParams.get("offset"));
    if (!Number.isInteger(offset) || offset < 0) return json({ error: "Invalid request." }, 400);
    const piece = Buffer.from(await request.arrayBuffer());
    const row = await appendPiece(workspaceId, importId, offset, piece);
    return json({ bytesReceived: row.bytesReceived, status: row.status });
  } catch (error) {
    return failure(error);
  }
}
