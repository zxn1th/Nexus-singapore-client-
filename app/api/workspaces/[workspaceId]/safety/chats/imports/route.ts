import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { UPLOAD_PIECE_BYTES, createImport } from "@/lib/nexus/chat-reader/imports";

export const runtime = "nodejs";

const Body = z.object({
  fileName: z.string().min(1).max(260),
  size: z.coerce.number().int().positive(),
  groupName: z.string().min(1).max(200),
  confirmNewGroup: z.boolean().optional(),
});

/** Starts an import for one chosen export file. The file itself follows in pieces. Owner only. */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER"]);
    const row = await createImport(workspaceId, user.id, Body.parse(await readJson(request)));
    return json({ importId: row.id, pieceBytes: UPLOAD_PIECE_BYTES }, 201);
  } catch (error) {
    return failure(error);
  }
}
