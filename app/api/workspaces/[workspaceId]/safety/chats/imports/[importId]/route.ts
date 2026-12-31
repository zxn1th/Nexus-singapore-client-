import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { discardImport, previewImport } from "@/lib/nexus/chat-reader/imports";
import { defaultChatDeps, requestStop, runImport } from "@/lib/nexus/chat-reader/process";
import { ChatReaderError, getImport } from "@/lib/nexus/chat-reader/store";
import { sendChatHeadline } from "@/lib/nexus/brief/service";

export const runtime = "nodejs";

const Body = z.object({
  action: z.enum(["preview", "go", "stop", "discard"]),
  week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/** How an import is going: counts and status only, never chat text. Owner only. */
export async function GET(_request: Request, props: { params: Promise<{ workspaceId: string; importId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId, importId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER"]);
    const row = await getImport(workspaceId, importId);
    const counts = { ...row, stopRequested: undefined, createdByUserId: undefined };
    return json({ import: counts });
  } catch (error) {
    return failure(error);
  }
}

/**
 * preview: read the file on this PC and show what would be sent (optionally for another week).
 * go: send the week to the connected AI (runs in the background; poll GET). stop: stop after the
 * current part. discard: delete the file without reading it.
 */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string; importId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId, importId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER"]);
    const { action, week } = Body.parse(await readJson(request));
    if (action === "preview") return json({ preview: await previewImport(workspaceId, importId, week) });
    if (action === "stop") {
      await requestStop(workspaceId, importId);
      return json({ ok: true });
    }
    if (action === "discard") {
      await discardImport(workspaceId, importId);
      return json({ ok: true });
    }
    const row = await getImport(workspaceId, importId);
    if (row.status !== "READY" || !row.layout) throw new ChatReaderError("Look at the preview first.", 409);
    const deps = { ...defaultChatDeps(), afterRun: async (ws: string, w: string) => void (await sendChatHeadline(ws, w)) };
    void runImport(workspaceId, importId, user.id, deps);
    return json({ ok: true }, 202);
  } catch (error) {
    return failure(error);
  }
}
