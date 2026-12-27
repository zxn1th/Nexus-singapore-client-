import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { deleteSession, getSession, recordOutcome } from "@/lib/nexus/boardroom/store";
import { OutcomeSchema } from "@/lib/nexus/boardroom/rules";

export const runtime = "nodejs";

const MANAGERS = ["OWNER", "ADMIN"] as const;
type Props = { params: Promise<{ workspaceId: string; sessionId: string }> };

export async function GET(_request: Request, props: Props) {
  try {
    const user = await apiUser();
    const { workspaceId, sessionId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, [...MANAGERS]);
    return json({ session: await getSession(workspaceId, sessionId) });
  } catch (error) {
    return failure(error);
  }
}

/** Records the 7-day test result: keep, change or stop, and what really happened. */
export async function PATCH(request: Request, props: Props) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId, sessionId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, [...MANAGERS]);
    const body = OutcomeSchema.parse(await readJson(request));
    return json({ session: await recordOutcome(workspaceId, sessionId, body.outcome, body.note) });
  } catch (error) {
    return failure(error);
  }
}

/** Deletes one session from this PC. */
export async function DELETE(request: Request, props: Props) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId, sessionId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, [...MANAGERS]);
    await deleteSession(workspaceId, sessionId);
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
