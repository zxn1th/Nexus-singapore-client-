import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { pendingActions } from "@/lib/nexus/connectors/pending-actions";

export const runtime = "nodejs";

const DecisionSchema = z.object({ decision: z.enum(["APPROVE", "REJECT"]) });

/** Approve (runs the stored action once) or reject a pending connector action. Owners and admins only. */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string; actionId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId, actionId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);

    const { decision } = DecisionSchema.parse(await readJson(request));
    const action =
      decision === "APPROVE"
        ? await pendingActions.approveAndExecute({ id: actionId, workspaceId, userId: user.id })
        : await pendingActions.reject({ id: actionId, workspaceId, userId: user.id });
    return json({ action });
  } catch (error) {
    return failure(error);
  }
}
