import { apiUser, failure, json } from "@/lib/auth/http";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ workspaceId: string }> }
) {
  try {
    const user = await apiUser();
    const { workspaceId } = await params;
    await requireWorkspaceAccess(user.id, workspaceId);

    // Workflow summaries contain the same private prompts and results as run history.
    const commands = await prisma.nexusCommand.findMany({
      where: { workspaceId, userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 30,
      include: {
        routingDecision: true,
        runs: {
          where: { workspaceId, agentDeployment: { workspaceId } },
          include: {
            agentDeployment: {
              select: { displayName: true, agentDefinition: { select: { name: true, key: true } } },
            },
          },
        },
      },
    });

    const commandIds = commands.map((c) => c.id);
    const tools = await prisma.toolExecution.findMany({
      where: { workspaceId, commandId: { in: commandIds } },
      orderBy: { startedAt: "asc" },
    });

    const toolMap = new Map<string, typeof tools>();
    for (const t of tools) {
      if (!t.commandId) continue;
      const list = toolMap.get(t.commandId) || [];
      list.push(t);
      toolMap.set(t.commandId, list);
    }

    const workflows = commands.map((cmd) => {
      let parsedResult: unknown = null;
      if (cmd.resultData) {
        try {
          parsedResult = JSON.parse(cmd.resultData);
        } catch {
          parsedResult = null;
        }
      }

      return {
        id: cmd.id,
        task: cmd.input,
        status: cmd.status,
        intent: cmd.intent,
        resultSummary: cmd.resultSummary,
        resultData: parsedResult,
        startedAt: cmd.startedAt?.toISOString() || null,
        completedAt: cmd.completedAt?.toISOString() || null,
        createdAt: cmd.createdAt.toISOString(),
        routing: cmd.routingDecision
          ? {
              mode: cmd.routingDecision.mode,
              reason: cmd.routingDecision.reason,
            }
          : null,
        steps: cmd.runs.map((r) => {
          let agentResult: unknown = null;
          if (r.outputData) {
            try {
              agentResult = JSON.parse(r.outputData);
            } catch {
              agentResult = null;
            }
          }
          return {
            runId: r.id,
            agentName: r.agentDeployment?.displayName || r.agentDeployment?.agentDefinition?.name || "NEXUS Worker",
            agentKey: r.agentDeployment?.agentDefinition?.key,
            status: r.status,
            input: r.inputSummary,
            summary: r.outputSummary,
            result: agentResult,
            startedAt: r.startedAt?.toISOString() || null,
            completedAt: r.completedAt?.toISOString() || null,
          };
        }),
        tools: (toolMap.get(cmd.id) || []).map((t) => ({
          id: t.id,
          toolKey: t.toolKey,
          status: t.status,
          durationMs: t.executionDurationMs,
          input: t.safeInputSummary,
          output: t.safeOutputSummary,
        })),
      };
    });

    return json({ workflows });
  } catch (error) {
    return failure(error);
  }
}
