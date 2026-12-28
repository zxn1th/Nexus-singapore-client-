import { apiUser, failure, json } from "@/lib/auth/http";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ workspaceId: string; deploymentId: string }> }
) {
  try {
    const user = await apiUser();
    const { workspaceId, deploymentId } = await params;
    await requireWorkspaceAccess(user.id, workspaceId);

    const runs = await prisma.agentRun.findMany({
      where: {
        workspaceId,
        agentDeploymentId: deploymentId,
        command: { userId: user.id },
        agentDeployment: { workspaceId },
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
        workspaceId,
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

    return json({ runs: enrichedRuns });
  } catch (error) {
    return failure(error);
  }
}
