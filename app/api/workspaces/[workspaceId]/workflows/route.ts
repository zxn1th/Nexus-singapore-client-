import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ workspaceId: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { workspaceId } = await params;

    // Verify workspace membership
    const membership = await prisma.workspaceMember.findFirst({
      where: { workspaceId, userId: user.id, status: "ACTIVE" },
    });
    if (!membership) {
      return NextResponse.json({ error: "Access denied" }, { status: 403 });
    }

    const commands = await prisma.nexusCommand.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "desc" },
      take: 30,
      include: {
        routingDecision: true,
        runs: {
          include: {
            agentDeployment: {
              include: {
                agentDefinition: true,
              },
            },
          },
        },
      },
    });

    const commandIds = commands.map((c) => c.id);
    const tools = await prisma.toolExecution.findMany({
      where: { commandId: { in: commandIds } },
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
      let parsedResult: any = null;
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
          let agentResult: any = null;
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

    return NextResponse.json({ workflows });
  } catch (error: any) {
    console.error("[Workflows API Error]:", error);
    return NextResponse.json({ error: error.message || "Failed to fetch workflows" }, { status: 500 });
  }
}
