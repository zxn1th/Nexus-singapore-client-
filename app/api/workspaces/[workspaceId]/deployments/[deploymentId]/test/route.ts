import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { hasActiveAgentAccess } from "@/lib/workspaces/agent.service";
import { agentCapabilities, publicAgentSettings } from "@/lib/workspaces/agent-settings";
import { prisma } from "@/lib/prisma";
import { RunUsage } from "@/lib/nexus/execution/run-usage";
import { runAgent } from "@/lib/nexus/execution/agent-runner";
import { trackUsage } from "@/lib/nexus/telemetry/client";

export const runtime = "nodejs";

const testInput = z.object({
  prompt: z.string().trim().min(1).max(2000).default("Say hello and state your name."),
}).strict();

export async function POST(
  req: Request,
  { params }: { params: Promise<{ workspaceId: string; deploymentId: string }> }
) {
  try {
    assertOrigin(req);
    const user = await apiUser();
    const { workspaceId, deploymentId } = await params;
    const { workspace, member } = await requireWorkspaceAccess(user.id, workspaceId);
    if (workspace.status !== "ACTIVE") return json({ error: "Restore the workspace before testing agents." }, 409);
    const { prompt } = testInput.parse(await readJson(req));

    const deployment = await prisma.agentDeployment.findFirst({
      where: { id: deploymentId, workspaceId },
      include: { agentDefinition: true, entitlement: true },
    });
    if (!deployment) return json({ error: "Agent deployment not found" }, 404);
    if (!hasActiveAgentAccess(deployment)) return json({ error: "Agent access is inactive." }, 403);
    if (deployment.status !== "DEPLOYED") {
      return json({ error: deployment.status === "PAUSED" ? "Resume the agent before testing." : "Deploy an active agent before testing." }, 400);
    }

    const capabilities = agentCapabilities(deployment.agentDefinition.capabilities);
    const startTime = Date.now();

    const { cmd, runRecord } = await prisma.$transaction(async (tx) => {
      const startedAt = new Date();
      const cmd = await tx.nexusCommand.create({
        data: {
          workspaceId,
          userId: user.id,
          contextType: "WORKSPACE",
          input: prompt,
          status: "RUNNING",
          startedAt,
        },
      });

      const runRecord = await tx.agentRun.create({
        data: {
          commandId: cmd.id,
          workspaceId,
          agentDeploymentId: deployment.id,
          status: "RUNNING",
          inputSummary: prompt.slice(0, 150),
          startedAt,
        },
      });
      return { cmd, runRecord };
    });

    const usage = new RunUsage();
    try {
      const result = await runAgent({
        usage,
        agentRunId: runRecord.id,
        signal: req.signal,
        deploymentId: deployment.id,
        agentKey: deployment.agentDefinition.key,
        agentName: deployment.displayName || deployment.agentDefinition.name,
        roleDescription: deployment.agentDefinition.shortDescription,
        capabilities,
        configuration: publicAgentSettings(deployment.configuration) ?? undefined,
        workspaceContext: {
          workspaceId: workspace.id,
          userRole: member.role,
          workspaceName: workspace.name,
          workspaceType: workspace.type,
          region: workspace.region,
          timezone: workspace.timezone,
          currency: workspace.currency,
          locale: workspace.locale,
        },
        userCommand: prompt,
        userId: user.id,
        commandId: cmd.id,
      });
      req.signal.throwIfAborted();

      const latencyMs = Date.now() - startTime;

      const failed = result.status === "FAILED";
      const status = result.status;
      const finishedAt = new Date();
      const timestamps = failed ? { failedAt: finishedAt } : status === "COMPLETED" ? { completedAt: finishedAt } : {};
      await prisma.$transaction([
        prisma.agentRun.update({
          where: { id: runRecord.id },
          data: {
            status,
            ...usage.fields(),
            outputSummary: result.summary.slice(0, 255),
            outputData: JSON.stringify(result),
            ...timestamps,
          },
        }),
        prisma.nexusCommand.update({
          where: { id: cmd.id },
          data: {
            status,
            errorCode: failed ? "AGENT_RESPONSE_FAILED" : undefined,
            errorMessageSafe: failed ? result.summary.slice(0, 255) : undefined,
            ...timestamps,
          },
        }),
      ]);
      if (status === "COMPLETED") trackUsage("first_task");

      return json({
        success: status === "COMPLETED",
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
    } catch {
      const cancelled = req.signal.aborted;
      const outcome = cancelled
        ? { status: "CANCELLED", errorCode: "CANCELLED" } as const
        : { status: "FAILED", errorCode: "EXECUTION_ERROR", failedAt: new Date() } as const;
      const errorMessage = cancelled ? "Test cancelled. Actions already started may still complete." : "Agent execution failed. Check the AI connection and try again.";
      await prisma.$transaction([
        prisma.agentRun.update({
          where: { id: runRecord.id },
          data: { ...outcome, ...usage.fields() },
        }),
        prisma.nexusCommand.update({
          where: { id: cmd.id },
          data: outcome,
        }),
      ]);

      return json(
        {
          success: false,
          status: outcome.status,
          error: errorMessage,
          summary: cancelled ? "Test cancelled" : "Execution Error",
          content: errorMessage,
        },
        cancelled ? 499 : 500
      );
    }
  } catch (err) {
    return failure(err);
  }
}
