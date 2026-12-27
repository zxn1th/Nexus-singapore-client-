import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ workspaceId: string; deploymentId: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { workspaceId, deploymentId } = await params;

    // Verify workspace membership (OWNER, ADMIN, or MEMBER)
    const membership = await prisma.workspaceMember.findFirst({
      where: { workspaceId, userId: user.id, status: "ACTIVE" },
    });
    if (!membership) {
      return NextResponse.json({ error: "Access denied" }, { status: 403 });
    }

    const deployment = await prisma.agentDeployment.findFirst({
      where: { id: deploymentId, workspaceId },
      include: { agentDefinition: true },
    });

    if (!deployment) {
      return NextResponse.json({ error: "Agent deployment not found" }, { status: 404 });
    }

    const body = (await req.json().catch(() => ({}))) as {
      displayName?: string;
      configuration?: Record<string, any>;
    };

    let existingConfig: Record<string, any> = {};
    try {
      if (deployment.configuration) {
        existingConfig = JSON.parse(deployment.configuration);
      }
    } catch {
      existingConfig = {};
    }

    const updatedConfig = {
      ...existingConfig,
      ...(body.configuration || {}),
      updatedAt: new Date().toISOString(),
      updatedBy: user.id,
    };

    const updatedDeployment = await prisma.agentDeployment.update({
      where: { id: deploymentId },
      data: {
        displayName: typeof body.displayName === "string" && body.displayName.trim() ? body.displayName.trim() : deployment.displayName,
        configuration: JSON.stringify(updatedConfig),
      },
      include: {
        agentDefinition: true,
      },
    });

    return NextResponse.json({
      success: true,
      deployment: {
        id: updatedDeployment.id,
        displayName: updatedDeployment.displayName,
        configuration: updatedConfig,
      },
      message: `Configuration saved for ${updatedDeployment.displayName || updatedDeployment.agentDefinition.name}`,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Failed to update configuration" }, { status: 500 });
  }
}
