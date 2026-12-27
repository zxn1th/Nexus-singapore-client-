import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceAccess, requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { safetySummary, setSafetySettings } from "@/lib/nexus/safety/registers";

export const runtime = "nodejs";

const Body = z.object({ enabled: z.boolean().optional(), siteName: z.string().max(120).optional() });

/** Whether the Site Safety pack is on, how many records each register holds, and what needs attention. */
export async function GET(_request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);
    return json(await safetySummary(workspaceId));
  } catch (error) {
    return failure(error);
  }
}

/** Switches the pack on or off, or sets the site name printed on exports. Owners, admins and managers. */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN", "MANAGER"]);
    await setSafetySettings(workspaceId, user.id, Body.parse(await readJson(request)));
    return json(await safetySummary(workspaceId));
  } catch (error) {
    return failure(error);
  }
}
