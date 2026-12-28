import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { hasActiveAgentAccess } from "@/lib/workspaces/agent.service";
import { deploymentInput, publicAgentSettings, storedAgentSettings } from "@/lib/workspaces/agent-settings";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ workspaceId: string; deploymentId: string }> }
) {
  try {
    assertOrigin(req);
    const user = await apiUser();
    const { workspaceId, deploymentId } = await params;
    const { workspace } = await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);
    if (workspace.status !== "ACTIVE") return json({ error: "Restore the workspace before editing agents." }, 409);
    const body = deploymentInput.parse(await readJson(req));
    if (!body.configuration && !body.displayName) return json({ error: "Enter an agent name or settings." }, 400);

    const deployment = await prisma.agentDeployment.findFirst({
      where: { id: deploymentId, workspaceId },
      include: { agentDefinition: true, entitlement: true },
    });
    if (!deployment) return json({ error: "Agent deployment not found" }, 404);
    if (!hasActiveAgentAccess(deployment)) return json({ error: "Agent access is inactive." }, 403);
    if (deployment.status === "RETIRED") return json({ error: "Redeploy this agent before editing it." }, 409);

    // Preserve server-side credentials and reject a concurrent edit instead of overwriting it.
    const configuration = JSON.stringify({
      ...storedAgentSettings(deployment.configuration),
      ...body.configuration,
      updatedAt: new Date().toISOString(),
      updatedBy: user.id,
    });
    const displayName = body.displayName || deployment.displayName;
    const updated = await prisma.agentDeployment.updateMany({
      where: { id: deploymentId, workspaceId, updatedAt: deployment.updatedAt },
      data: { displayName, configuration },
    });
    if (!updated.count) return json({ error: "Agent settings changed. Reload and try again." }, 409);

    return json({
      success: true,
      deployment: { id: deploymentId, displayName, configuration: publicAgentSettings(configuration) },
      message: `Configuration saved for ${displayName || deployment.agentDefinition.name}`,
    });
  } catch (err) {
    return failure(err);
  }
}
