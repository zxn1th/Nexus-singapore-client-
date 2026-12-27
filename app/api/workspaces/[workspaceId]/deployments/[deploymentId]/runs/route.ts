import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

export async function GET(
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

    const runs = await prisma.agentRun.findMany({
      where: {
        workspaceId,
        agentDeploymentId: deploymentId,
      },
      orderBy: { createdAt: "desc" },
      take: 25,
      include: {
        command: {
          select: {
            id: true,
            input: true,
            status: true,
            startedAt: true,
            completedAt: true,
          },
        },
      },
    });

    // Also fetch associated tool executions
    const runIds = runs.map((r) => r.id);
    const toolExecutions = await prisma.toolExecution.findMany({
      where: {
        agentRunId: { in: runIds },
      },
      select: {
        id: true,
        agentRunId: true,
        toolKey: true,
        status: true,
        safeInputSummary: true,
        safeOutputSummary: true,
        executionDurationMs: true,
        startedAt: true,
        completedAt: true,
      },
    });

    const toolMap = new Map<string, typeof toolExecutions>();
    for (const t of toolExecutions) {
      if (!t.agentRunId) continue;
      const existing = toolMap.get(t.agentRunId) || [];
      existing.push(t);
      toolMap.set(t.agentRunId, existing);
    }

    const enrichedRuns = runs.map((r) => ({
      id: r.id,
      commandId: r.commandId,
      input: r.inputSummary || r.command?.input || "Operational Task",
      status: r.status,
      summary: r.outputSummary,
      data: r.outputData,
      tokenUsage: r.tokenUsage,
      model: r.model,
      startedAt: r.startedAt?.toISOString() || null,
      completedAt: r.completedAt?.toISOString() || null,
      createdAt: r.createdAt.toISOString(),
      tools: toolMap.get(r.id) || [],
    }));

    return NextResponse.json({ runs: enrichedRuns });
  } catch (error: any) {
    console.error("[AgentRuns API Error]:", error);
    return NextResponse.json({ error: error.message || "Failed to fetch runs" }, { status: 500 });
  }
}
