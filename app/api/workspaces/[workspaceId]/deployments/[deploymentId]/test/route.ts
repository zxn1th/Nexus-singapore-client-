import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { prisma } from "@/lib/prisma";
import { runAgent } from "@/lib/nexus/execution/agent-runner";
import { trackUsage } from "@/lib/nexus/telemetry/client";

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

    // Verify workspace membership
    const membership = await prisma.workspaceMember.findFirst({
      where: { workspaceId, userId: user.id, status: "ACTIVE" },
    });
    if (!membership) {
      return NextResponse.json({ error: "Access denied" }, { status: 403 });
    }

    const deployment = await prisma.agentDeployment.findFirst({
      where: { id: deploymentId, workspaceId },
      include: {
        agentDefinition: true,
        workspace: true,
      },
    });

    if (!deployment) {
      return NextResponse.json({ error: "Agent deployment not found" }, { status: 404 });
    }

    if (deployment.status === "PAUSED") {
      return NextResponse.json(
        { error: "Agent is currently paused. Please resume the agent before testing." },
        { status: 400 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as any;
    const prompt = typeof body?.prompt === "string" && body.prompt.trim()
      ? body.prompt.trim()
      : "Say hello and state your name.";

    let capabilities: string[] = [];
    try {
      capabilities = deployment.agentDefinition.capabilities
        ? JSON.parse(deployment.agentDefinition.capabilities)
        : [];
    } catch {
      capabilities = [];
    }

    const startTime = Date.now();

    // Create NexusCommand and AgentRun records for auditable tracking
    const cmd = await prisma.nexusCommand.create({
      data: {
        workspaceId,
        userId: user.id,
        contextType: "WORKSPACE",
        input: prompt,
        status: "RUNNING",
        startedAt: new Date(),
      },
    });

    const runRecord = await prisma.agentRun.create({
      data: {
        commandId: cmd.id,
        workspaceId,
        agentDeploymentId: deployment.id,
        status: "RUNNING",
        inputSummary: prompt.slice(0, 150),
        startedAt: new Date(),
      },
    });

    try {
      const result = await runAgent({
        deploymentId: deployment.id,
        agentKey: deployment.agentDefinition.key,
        agentName: deployment.displayName || deployment.agentDefinition.name,
        roleDescription: deployment.agentDefinition.shortDescription,
        capabilities,
        configuration: deployment.configuration ? JSON.parse(deployment.configuration) : undefined,
        workspaceContext: {
          workspaceId: deployment.workspace.id,
          workspaceName: deployment.workspace.name,
          workspaceType: deployment.workspace.type,
          region: deployment.workspace.region,
          timezone: deployment.workspace.timezone,
          currency: deployment.workspace.currency,
          locale: deployment.workspace.locale,
        },
        userCommand: prompt,
        userId: user.id,
        commandId: cmd.id,
      });


      const latencyMs = Date.now() - startTime;

      await prisma.agentRun.update({
        where: { id: runRecord.id },
        data: {
          status: result.status === "FAILED" ? "FAILED" : "COMPLETED",
          outputSummary: result.summary.slice(0, 255),
          outputData: JSON.stringify(result),
          completedAt: result.status === "FAILED" ? undefined : new Date(),
          failedAt: result.status === "FAILED" ? new Date() : undefined,
        },
      });
      if (result.status !== "FAILED") trackUsage("first_task");

      return NextResponse.json({
        success: result.status !== "FAILED",
        status: result.status,
        summary: result.summary,
        content: result.content,
        needsMoreInformation: result.needsMoreInformation,
        questions: result.questions,
        requiresExternalAction: result.requiresExternalAction,
        suggestedConnectors: result.suggestedConnectors,
        latencyMs,
        agentName: deployment.displayName || deployment.agentDefinition.name,
      });
    } catch (execErr: any) {
      await prisma.agentRun.update({
        where: { id: runRecord.id },
        data: {
          status: "FAILED",
          errorCode: "EXECUTION_ERROR",
          failedAt: new Date(),
        },
      });

      return NextResponse.json(
        {
          success: false,
          status: "FAILED",
          error: execErr.message || "Worker execution failed",
          summary: "Execution Error",
          content: execErr.message || "Worker execution failed",
        },
        { status: 500 }
      );
    }
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Internal server error" }, { status: 500 });
  }
}
