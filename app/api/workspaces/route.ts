import { apiUserWithSubscription, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { createBusinessWorkspace, getUserWorkspaces } from "@/lib/workspaces/workspace.service";
import type { CreateWorkspaceInput } from "@/lib/workspaces/types";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    assertOrigin(request);
    const user = await apiUserWithSubscription();
    const workspaces = await getUserWorkspaces(user.id);
    return json({ workspaces });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    assertOrigin(request);
    const user = await apiUserWithSubscription();
    const body = await readJson<CreateWorkspaceInput>(request);
    const workspace = await createBusinessWorkspace(user.id, body);
    return json({ workspace }, 201);
  } catch (error) {
    return failure(error);
  }
}
