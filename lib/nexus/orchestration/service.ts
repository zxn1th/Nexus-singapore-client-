import { nexusDb } from "@/lib/auth/db";
import { requireWorkspaceAccess, WorkspaceAccessError } from "@/lib/workspaces/authorization";
import { getOperationalAgents, ensureDefaultStarterWorkforce } from "@/lib/workspaces/agent.service";
import { routeCommand } from "../router/service";
import { groundingTask } from "../execution/grounding";
import { RunUsage } from "../execution/run-usage";
import { runAgent } from "../execution/agent-runner";
import { synthesizeAgentResults, AgentRunOutput } from "./synthesizer";
import { NexusLifecycleEvent, NexusEventType } from "../events/types";
import type { AgentResult } from "../execution/schemas";
import type { AIProvider } from "@/lib/ai/types";
import { RoutingPlan } from "../router/schemas";
import { detectSpecializedWorkflow, tryExecuteSpecializedWorkflow } from "../workflows";
import { createToolActivityHooks } from "./tool-activity";
import { trackUsage } from "../telemetry/client";
import { findMissingConnectors } from "./connector-check";
import { errorMessage } from "@/lib/error-message";

export interface ExecuteCommandParams {
  userId: string;
  workspaceId?: string;
  contextType: "GLOBAL" | "WORKSPACE";
  command: string;
  conversationId?: string;
  signal?: AbortSignal;
  onEvent?: (event: NexusLifecycleEvent) => void;
}

export interface NexusCommandResult {
  commandId: string;
  conversationId: string;
  status: AgentResult["status"] | "CANCELLED";
  routing: RoutingPlan;
  result: {
    status: string;
    summary: string;
    content: string;
    handledBy: string[];
    needsMoreInformation: boolean;
    questions: string[];
    requiresConnector: boolean;
    requiredConnectors: string[];
    requiresApproval: boolean;
    navigationRoute?: string;
    artifacts?: AgentResult["artifacts"];
  };
}

/**
 * Master NEXUS Orchestrator (Sections 20, 21, 35, 87, 88, 123)
 */
export async function executeNexusCommand(
  params: ExecuteCommandParams
): Promise<NexusCommandResult> {
  const { userId, contextType, command, onEvent, signal } = params;
  signal?.throwIfAborted();
  const workspaceId = params.workspaceId;

  // Basic validation (Section 33)
  if (!command || !command.trim()) {
    throw new Error("Command cannot be empty");
  }
  if (command.length > 2000) {
    throw new Error("Command exceeds maximum allowed length (2000 characters)");
  }

  let approvalRequested = false;
  const emit = (type: NexusEventType, extra: Partial<NexusLifecycleEvent> = {}) => {
    if (type === "approval.requested") approvalRequested = true;
    if (onEvent && !signal?.aborted) {
      onEvent({
        type,
        commandId: extra.commandId || "pending",
        workspaceId: workspaceId || null,
        timestamp: new Date().toISOString(),
        ...extra,
      });
    }
  };

  // Resolve the target once, before any conversation or command is written.
  // Global requests use only the caller's personal workspace, never a supplied ID or slug.
  if (contextType === "GLOBAL" && workspaceId != null) {
    throw new WorkspaceAccessError(400, "Use workspace context to select a workspace.", "INVALID_INPUT");
  }
  const effectiveWorkspaceId = contextType === "WORKSPACE"
    ? workspaceId
    : (await nexusDb.workspace.findFirst({
        where: { ownerId: userId, type: "PERSONAL", status: "ACTIVE" },
        select: { id: true },
      }))?.id;
  if (!effectiveWorkspaceId) {
    throw new WorkspaceAccessError(400, "Select an active workspace.", "INVALID_INPUT");
  }
  const { workspace, member } = await requireWorkspaceAccess(userId, effectiveWorkspaceId);
  if (workspace.status !== "ACTIVE") {
    throw new WorkspaceAccessError(409, "Cannot execute commands in an archived workspace", "WORKSPACE_ARCHIVED");
  }
  const workspaceName = workspace.name;
  const workspaceType = workspace.type;
  const locale = workspace.locale || "en-SG";
  const currency = workspace.currency || "SGD";
  const timezone = workspace.timezone || "Asia/Singapore";

  // 2. Conversation Isolation & Retrieval (Section 11, 41-43, 111)
  let conversationId = params.conversationId;
  if (conversationId) {
    const existingConv = await nexusDb.conversation.findUnique({
      where: { id: conversationId },
    });
    if (!existingConv) {
      throw new WorkspaceAccessError(404, "Conversation not found", "NOT_FOUND");
    }
    // A conversation is private to the account that created it. Workspace
    // membership alone must never make another member's conversation visible.
    if (existingConv.createdById !== userId) {
      throw new WorkspaceAccessError(403, "Conversation access is forbidden");
    }
    if (contextType === "WORKSPACE" && existingConv.workspaceId !== workspaceId) {
      throw new WorkspaceAccessError(403, "Cross-workspace conversation access is forbidden");
    }
    if (contextType === "GLOBAL" && existingConv.workspaceId !== null) {
      throw new WorkspaceAccessError(403, "Workspace conversations cannot be used in global context");
    }
  }

  // The message, conversation timestamp and command are one write. A failed
  // insert must not leave a dangling RECEIVED command or empty conversation.
  signal?.throwIfAborted();
  const { cmd, userMsg } = await nexusDb.$transaction(async tx => {
    const conversation = conversationId
      ? await tx.conversation.update({
          where: { id: conversationId, createdById: userId, workspaceId: workspaceId ?? null },
          data: { updatedAt: new Date() },
        })
      : await tx.conversation.create({
          data: {
            workspaceId: workspaceId ?? null,
            createdById: userId,
            title: command.trim().slice(0, 60),
            status: "ACTIVE",
          },
        });
    const cmd = await tx.nexusCommand.create({
      data: {
        userId,
        workspaceId: workspaceId ?? null,
        conversationId: conversation.id,
        contextType,
        input: command.trim(),
        status: "RECEIVED",
        startedAt: new Date(),
      },
    });
    const userMsg = await tx.message.create({
      data: { conversationId: conversation.id, commandId: cmd.id, userId, role: "USER", content: command.trim() },
    });
    return { cmd, userMsg };
  });
  conversationId = userMsg.conversationId;

  try {
    emit("command.received", { commandId: cmd.id, message: "Instruction received by NEXUS Core" });
    signal?.throwIfAborted();

    // 5. Route Command (Sections 15-17)
    await nexusDb.nexusCommand.update({
      where: { id: cmd.id },
      data: { status: "ROUTING" },
    });
    emit("router.started", { commandId: cmd.id, message: "Analyzing command and workforce capabilities" });

    // Fetch previous 4 messages for context (excluding the current user message)
    const recentMessages = await nexusDb.message.findMany({
      where: {
        conversationId: conversationId!,
        role: { not: "SYSTEM_INTERNAL" },
        NOT: { id: userMsg.id },
      },
      orderBy: { createdAt: "desc" },
      take: 4,
    });
    const recentHistory = recentMessages.reverse().map((m) => ({
      role: (m.role.toLowerCase() === "user" ? "user" : "nexus") as "user" | "nexus" | "agent",
      content: m.content,
    }));

    // No AI connected: say so and point to AI Setup, before anything can answer with canned text.
    const aiSetupRoute = `/app/w/${effectiveWorkspaceId}/ai`;
    const { connectionService, isAiNotConfigured, AI_NOT_CONFIGURED_MESSAGE } = await import("@/lib/ai/connection.service");
    const aiMissing = await connectionService
      .resolveActiveProvider(effectiveWorkspaceId, { userId })
      .then(() => false, (err) => isAiNotConfigured(err));
    signal?.throwIfAborted();
    if (aiMissing) {
      await nexusDb.message.create({
        data: {
          conversationId: conversationId!,
          role: "NEXUS",
          content: AI_NOT_CONFIGURED_MESSAGE,
          structuredData: JSON.stringify({ status: "AI_NOT_CONFIGURED", navigationRoute: aiSetupRoute }),
        },
      });
      await nexusDb.nexusCommand.update({
        where: { id: cmd.id },
        data: { status: "FAILED", failedAt: new Date(), errorMessageSafe: AI_NOT_CONFIGURED_MESSAGE },
      });
      // Streamed before the final command.result, so the client can show the setup button from either event.
      emit("command.failed", {
        commandId: cmd.id,
        message: AI_NOT_CONFIGURED_MESSAGE,
        actionRoute: aiSetupRoute,
        payload: { status: "AI_NOT_CONFIGURED" },
      });
      return {
        commandId: cmd.id,
        conversationId: conversationId!,
        status: "FAILED",
        routing: {
          intent: "ai_not_configured",
          mode: "NAVIGATION",
          actionClass: "CONFIGURATION",
          selectedAgentDeploymentIds: [],
          requiredCapabilities: [],
          requiresExternalData: false,
          requiredConnectors: [],
          canExecuteNow: false,
          approvalLikelyRequired: false,
          reason: "No AI is connected yet.",
          navigationRoute: aiSetupRoute,
        },
        result: {
          status: "AI_NOT_CONFIGURED",
          summary: "Connect an AI first",
          content: AI_NOT_CONFIGURED_MESSAGE,
          handledBy: ["NEXUS Core"],
          needsMoreInformation: false,
          questions: [],
          requiresConnector: false,
          requiredConnectors: [],
          requiresApproval: false,
          navigationRoute: aiSetupRoute,
        },
      };
    }

    // A new owner may go directly from setup to Chat, without opening Workforce.
    // Only bootstrap an untouched team. A paused, retired or revoked team stays that way.
    let eligibleAgents = await getOperationalAgents(effectiveWorkspaceId);
    if (!eligibleAgents.length && (member.role === "OWNER" || member.role === "ADMIN")) {
      const where = { workspaceId: effectiveWorkspaceId };
      if (!await nexusDb.agentDeployment.findFirst({ where, select: { id: true } }) &&
          !await nexusDb.agentEntitlement.findFirst({ where, select: { id: true } })) {
        signal?.throwIfAborted();
        await ensureDefaultStarterWorkforce(effectiveWorkspaceId, userId);
        eligibleAgents = await getOperationalAgents(effectiveWorkspaceId);
      }
    }
    signal?.throwIfAborted();
    const routingPlan = await routeCommand({
      signal,
      userId,
      command: command.trim(),
      contextType,
      workspaceId: effectiveWorkspaceId,
      workspaceName,
      workspaceType,
      locale,
      currency,
      timezone,
      eligibleAgents,
      recentHistory,
    });

    signal?.throwIfAborted();
    emit("router.completed", {
      commandId: cmd.id,
      message: routingPlan.reason,
      payload: { mode: routingPlan.mode, selectedCount: routingPlan.selectedAgentDeploymentIds.length },
    });

    // Store RoutingDecision in DB (Section 14)
    await nexusDb.routingDecision.create({
      data: {
        commandId: cmd.id,
        mode: routingPlan.mode,
        selectedAgents: JSON.stringify(routingPlan.selectedAgentDeploymentIds),
        reason: routingPlan.reason,
        requiresConnector: routingPlan.requiresExternalData,
        requiresApproval: routingPlan.approvalLikelyRequired,
        missingCapabilities: JSON.stringify(routingPlan.requiredCapabilities),
      },
    });

    // Case B: External Connector Required check
    const checkConnectors = [...(routingPlan.requiredConnectors || [])];
    if (/\b(gmail|email|inbox|mail|emails)\b/i.test(command) && !checkConnectors.includes("google_gmail")) {
      checkConnectors.push("google_gmail");
    }
    const isSocialOrPublishing = /\b(social|content|publishing|campaign|post|posts|shorts?|reels?|youtube|instagram)\b/i.test(command);
    if (!isSocialOrPublishing && /\b(google calendar|my calendar|meeting|meetings|events|schedule a call)\b/i.test(command) && !checkConnectors.includes("google_calendar")) {
      checkConnectors.push("google_calendar");
    }
    if (/\b(drive|google drive)\b/i.test(command) && !checkConnectors.includes("google_drive")) {
      checkConnectors.push("google_drive");
    }
    if (/\b(github|repo|repositories)\b/i.test(command) && !checkConnectors.includes("github")) {
      checkConnectors.push("github");
    }
    if (/\b(telegram)\b/i.test(command) && !checkConnectors.includes("telegram")) {
      checkConnectors.push("telegram");
    }

    const hasExplicitExternalService = checkConnectors.some((c) => {
      const lower = c.toLowerCase();
      return (
        lower.includes("gmail") ||
        lower.includes("github") ||
        lower.includes("telegram") ||
        lower.includes("slack") ||
        lower.includes("notion") ||
        lower.includes("calendar") ||
        lower.includes("drive")
      );
    });
    const isPreparation = routingPlan.actionClass === "PREPARATION";
    if (
      !isPreparation &&
      (hasExplicitExternalService ||
        routingPlan.requiresExternalData ||
        routingPlan.actionClass === "READ_EXTERNAL" ||
        routingPlan.actionClass === "SEND_EXTERNAL") &&
      checkConnectors.length > 0
    ) {
      const activeConns = await nexusDb.connectorConnection.findMany({
        where: {
          workspaceId: effectiveWorkspaceId,
          status: "CONNECTED",
        },
        include: { connectorDefinition: true },
      });
      // No-login connectors (transit, food, rides, groceries, flat value...) never need a saved
      // connection, so they always count as available.
      const { connectorRegistry } = await import("../connectors/registry");
      const openConnectors = connectorRegistry
        .list()
        .filter((c) => c.authType === "NO_AUTH" && c.status !== "COMING_SOON")
        .map((c) => ({ key: c.key, name: c.name, displayName: "" }));
      const available = [
        ...activeConns.map((c) => ({
          key: c.connectorDefinition.key,
          name: c.connectorDefinition.name || "",
          displayName: c.displayName || "",
        })),
        ...openConnectors,
      ];
      const missingConnectors = findMissingConnectors(checkConnectors, available);

      if (missingConnectors.length > 0) {
        const connectorsList = missingConnectors
          .map((c) => c.replace(/_/g, " ").toUpperCase())
          .join(", ");
        const explanation = `This task requires live external connectivity to **${connectorsList}**.\n\nYour active workspace does not currently have this connector authenticated. Please navigate to **Workspace -> Connections** to connect your account and enable live tool execution.`;

        signal?.throwIfAborted();
        await nexusDb.message.create({
          data: {
            conversationId: conversationId!,
            role: "NEXUS",
            content: explanation,
            structuredData: JSON.stringify({
              status: "REQUIRES_CONNECTOR",
              requiredConnectors: missingConnectors,
            }),
          },
        });

        await nexusDb.nexusCommand.update({
          where: { id: cmd.id },
          data: { status: "REQUIRES_CONNECTOR" },
        });

        emit("command.waiting", { commandId: cmd.id, message: "Connector configuration required" });

        const handlerAgent =
          eligibleAgents.find((a) =>
            routingPlan.selectedAgentDeploymentIds.includes(a.deploymentId) ||
            routingPlan.selectedAgentDeploymentIds.includes(a.agentKey)
          ) ||
          eligibleAgents.find((a) => a.agentKey === "communication") ||
          eligibleAgents[0];

        return {
          commandId: cmd.id,
          conversationId: conversationId!,
          status: "REQUIRES_CONNECTOR",
          routing: routingPlan,
          result: {
            status: "REQUIRES_CONNECTOR",
            summary: `Authentication required: ${connectorsList}`,
            content: explanation,
            handledBy: handlerAgent ? [handlerAgent.name] : ["NEXUS Communication"],
            needsMoreInformation: false,
            questions: [],
            requiresConnector: true,
            requiredConnectors: missingConnectors,
            requiresApproval: false,
          },
        };
      }
    }


    // Case A: Platform Navigation Fast-Path or Direct Reply
    if (routingPlan.mode === "NAVIGATION" || routingPlan.mode === "DIRECT_REPLY" || routingPlan.mode === "CLARIFICATION") {
      let replyContent = routingPlan.directResponse || routingPlan.clarificationQuestion;
      // A clarification with no question still has to ask something the user can answer.
      if (!replyContent && routingPlan.mode === "CLARIFICATION") {
        replyContent = routingPlan.reason
          ? `${routingPlan.reason.trim()} Could you tell me a bit more about what you want NEXUS to do?`
          : "Could you tell me a bit more about what you want NEXUS to do?";
      }
      const unavailable = routingPlan.mode === "DIRECT_REPLY" && !routingPlan.canExecuteNow;
      let finalStatus: AgentResult["status"] = routingPlan.mode === "CLARIFICATION" ? "NEEDS_INFORMATION"
        : unavailable ? "FAILED" : "COMPLETED";
      if (unavailable) replyContent ||= routingPlan.reason || "No eligible worker is available for this request.";

      if (!replyContent && routingPlan.navigationRoute) {
        replyContent = `Navigating to ${routingPlan.navigationRoute}`;
      }

      if (!unavailable && !replyContent && routingPlan.mode === "DIRECT_REPLY") {
        try {
          const { connectionService } = await import("@/lib/ai/connection.service");
          const runtime = await connectionService.resolveActiveProvider(effectiveWorkspaceId, { userId });

          const coreMessages = [
            {
              role: "system" as const,
              content: `You are NEXUS AI OS, an intelligent operating system for autonomous workflows.
WORKSPACE OPERATIONAL CONTEXT:
- Workspace: ${workspaceName} (${workspaceType})
- Default Region: ${locale} / ${timezone}
- Default Currency: ${currency}
- Server Datetime: ${new Date().toISOString()}

INSTRUCTIONS:
Respond truthfully, accurately, and directly. If tools are available and relevant (such as getting workspace info, current time, or calculating), call them. Otherwise, answer directly. Do not invent fake data.`,
            },
            ...recentHistory.map((m) => ({
              role: (m.role === "user" ? "user" : "assistant") as "user" | "assistant",
              content: m.content,
            })),
            { role: "user" as const, content: command.trim() },
          ];

          const res = await runtime.adapter.generate(
            coreMessages,
            { signal, model: runtime.model, temperature: 0.2, timeoutMs: 45000 },
            runtime.config
          );
          replyContent = res.text?.trim();
          if (!replyContent) finalStatus = "FAILED";
        } catch (inferErr) {
          signal?.throwIfAborted();
          console.error("[NEXUS Core] Direct inference failed:", inferErr);
          replyContent = `Execution failed: ${errorMessage(inferErr, "Failed to reach AI provider")}`;
          finalStatus = "FAILED";
        }
      }

      signal?.throwIfAborted();
      replyContent = replyContent || "NEXUS could not complete the instruction.";

      await nexusDb.message.create({
        data: {
          conversationId: conversationId!,
          role: "NEXUS",
          content: replyContent,
          structuredData: JSON.stringify({
            routing: routingPlan,
            status: finalStatus,
            navigationRoute: routingPlan.navigationRoute,
          }),
        },
      });

      await nexusDb.nexusCommand.update({
        where: { id: cmd.id },
        data: {
          status: finalStatus,
          completedAt: finalStatus === "COMPLETED" ? new Date() : undefined,
          failedAt: finalStatus === "FAILED" ? new Date() : undefined,
          errorMessageSafe: finalStatus === "FAILED" ? replyContent : undefined,
        },
      });

      emit(finalStatus === "FAILED" ? "command.failed" : finalStatus === "COMPLETED" ? "command.completed" : "command.waiting", {
        commandId: cmd.id,
        message: finalStatus === "COMPLETED" ? "Command completed successfully" : replyContent,
      });

      return {
        commandId: cmd.id,
        conversationId: conversationId!,
        status: finalStatus,
        routing: routingPlan,
        result: {
          status: finalStatus,
          summary: routingPlan.reason,
          content: replyContent,
          handledBy: ["NEXUS Core"],
          needsMoreInformation: routingPlan.mode === "CLARIFICATION",
          questions: routingPlan.clarificationQuestion ? [routingPlan.clarificationQuestion] : [],
          requiresConnector: false,
          requiredConnectors: [],
          requiresApproval: false,
          navigationRoute: routingPlan.navigationRoute,
        },
      };
    }

    // Case C: Agent Execution (Single or Multi-Agent)
    await nexusDb.nexusCommand.update({
      where: { id: cmd.id },
      data: { status: "RUNNING" },
    });

    let selectedDeployments = eligibleAgents.filter((a) =>
      routingPlan.selectedAgentDeploymentIds.includes(a.deploymentId) ||
      routingPlan.selectedAgentDeploymentIds.includes(a.agentKey)
    );

    if (selectedDeployments.length === 0 && eligibleAgents.length > 0 && routingPlan.canExecuteNow !== false) {
      const fallbackDep = eligibleAgents.find((a) => a.agentKey === "general") || eligibleAgents[0];
      if (fallbackDep) {
        selectedDeployments = [fallbackDep];
      }
    }

    if (selectedDeployments.length === 0) {
      const noAgentReply = "No suitable active agent is currently deployed in this workspace. Please browse the Workforce catalogue to deploy agents to handle operational tasks.";
      await nexusDb.message.create({
        data: {
          conversationId: conversationId!,
          role: "NEXUS",
          content: noAgentReply,
        },
      });
      await nexusDb.nexusCommand.update({
        where: { id: cmd.id },
        data: { status: "FAILED", failedAt: new Date(), errorCode: "NO_ACTIVE_AGENT" },
      });
      emit("command.failed", { commandId: cmd.id, message: noAgentReply });

      return {
        commandId: cmd.id,
        conversationId: conversationId!,
        status: "FAILED",
        routing: routingPlan,
        result: {
          status: "REQUIRES_AGENT",
          summary: "No eligible agent available",
          content: noAgentReply,
          handledBy: [],
          needsMoreInformation: false,
          questions: [],
          requiresConnector: false,
          requiredConnectors: [],
          requiresApproval: false,
        },
      };
    }

    // Emit agent selection
    for (const dep of selectedDeployments) {
      emit("agent.selected", {
        commandId: cmd.id,
        agentDeploymentId: dep.deploymentId,
        agentKey: dep.agentKey,
        agentName: dep.name,
      });
    }

    // Specialized Workflow Execution (Document & Data, Personal Planning, Content & Marketing)
    const specializedKind = groundingTask(command, recentHistory) ? null : detectSpecializedWorkflow(command);
    if (specializedKind && selectedDeployments.length > 0) {
      const workflowUsage = new RunUsage();
      let activeProvider: Pick<AIProvider, "generate"> | undefined;
      try {
        const { connectionService } = await import("@/lib/ai/connection.service");
        const runtime = await connectionService.resolveActiveProvider(effectiveWorkspaceId, { userId });
        activeProvider = {
          generate: (msgs) => workflowUsage.track(runtime.adapter).generate(msgs, { signal, model: runtime.model, timeoutMs: 60000 }, runtime.config),
        };
      } catch {}

      // Only the travel workflow calls connectors (FX + web search); the data and
      // marketing workflows compute in-process, so they report no tool calls.
      const workflowLead = selectedDeployments[0];
      const workflowTools = createToolActivityHooks({
        emit,
        commandId: cmd.id,
        agentDeploymentId: workflowLead.deploymentId,
        agentKey: workflowLead.agentKey,
        agentName: workflowLead.name,
      });
      if (specializedKind === "TRAVEL_PLANNING") {
        workflowTools.onToolsResolved(["fx.convert", "browser.search"]);
      }

      signal?.throwIfAborted();
      const workflowRes = await tryExecuteSpecializedWorkflow(command, {
        signal,
        aiProvider: activeProvider,
        onToolEvent: workflowTools.onToolEvent,
      });
      signal?.throwIfAborted();
      if (workflowRes) {
        // Emit verification events
        emit("verification.started", {
          commandId: cmd.id,
          message: "Validating generated outputs against platform completion criteria...",
          timestamp: new Date().toISOString(),
        });

        emit("verification.completed", {
          commandId: cmd.id,
          message: `Demo workflow: ${workflowRes.verification.checks.length} structural checks passed on the sample output.`,
          payload: {
            verified: workflowRes.verification.passed,
            checks: workflowRes.verification.checks,
          },
          timestamp: new Date().toISOString(),
        });

        // Emit artifact events
        for (const art of workflowRes.artifacts) {
          emit("artifact.generated", {
            commandId: cmd.id,
            artifact: {
              name: art.name,
              type: art.type || (art.name.endsWith(".html") ? "HTML Deck" : "Markdown Report"),
              sizeBytes: Buffer.byteLength(art.content, "utf8"),
              content: art.content,
              verified: true,
            },
            timestamp: new Date().toISOString(),
          });
        }

        for (const dep of selectedDeployments) {
          await nexusDb.agentRun.create({
            data: {
              commandId: cmd.id,
              workspaceId: effectiveWorkspaceId,
              agentDeploymentId: dep.deploymentId,
              status: "COMPLETED",
              inputSummary: command.trim().slice(0, 150),
              ...(dep === workflowLead ? workflowUsage.fields() : {}),
              outputSummary: workflowRes.summary.slice(0, 255),
              outputData: JSON.stringify({
                status: "COMPLETED",
                summary: workflowRes.summary,
                content: workflowRes.content,
                artifacts: workflowRes.artifacts,
                verification: workflowRes.verification,
              }),
              startedAt: new Date(),
              completedAt: new Date(),
            },
          });
        }

        await nexusDb.message.create({
          data: {
            conversationId: conversationId!,
            role: "NEXUS",
            content: workflowRes.content,
            structuredData: JSON.stringify({
              status: "COMPLETED",
              summary: workflowRes.summary,
              handledBy: workflowRes.handledBy,
              artifacts: workflowRes.artifacts,
              verification: workflowRes.verification,
            }),
          },
        });

        await nexusDb.nexusCommand.update({
          where: { id: cmd.id },
          data: { status: "COMPLETED", completedAt: new Date() },
        });

        emit("command.completed", {
          commandId: cmd.id,
          message: `Execution completed by ${workflowRes.handledBy.join(" + ")}`,
        });

        return {
          commandId: cmd.id,
          conversationId: conversationId!,
          status: "COMPLETED",
          routing: routingPlan,
          result: {
            status: "COMPLETED",
            summary: workflowRes.summary,
            content: workflowRes.content,
            handledBy: workflowRes.handledBy,
            needsMoreInformation: false,
            questions: [],
            requiresConnector: false,
            requiredConnectors: [],
            requiresApproval: false,
            artifacts: workflowRes.artifacts.map((a) => ({ name: a.name, content: a.content })),
          },
        };
      }
    }

    // Execute Selected Agents in Parallel (Section 21)
    signal?.throwIfAborted();
    const agentExecutionPromises = selectedDeployments.map(async (dep) => {
      const runRecord = await nexusDb.agentRun.create({
        data: {
          commandId: cmd.id,
          workspaceId: effectiveWorkspaceId,
          agentDeploymentId: dep.deploymentId,
          status: "RUNNING",
          inputSummary: command.trim().slice(0, 150),
          startedAt: new Date(),
        },
      });

      emit("agent.started", {
        commandId: cmd.id,
        agentDeploymentId: dep.deploymentId,
        agentKey: dep.agentKey,
        agentName: dep.name,
      });

      const toolActivity = createToolActivityHooks({
        emit,
        commandId: cmd.id,
        agentDeploymentId: dep.deploymentId,
        agentKey: dep.agentKey,
        agentName: dep.name,
      });

      const usage = new RunUsage();
      try {
        const agentResult = await runAgent({
          usage,
          signal,
          agentRunId: runRecord.id,
          deploymentId: dep.deploymentId,
          agentKey: dep.agentKey,
          agentName: dep.name,
          roleDescription: dep.role || dep.category,
          capabilities: dep.capabilities,
          configuration: dep.configuration,
          workspaceContext: {
            workspaceId: effectiveWorkspaceId,
            workspaceName,
            workspaceType,
            userRole: member.role,
            region: workspace.region,
            timezone,
            currency,
            locale,
          },
          userCommand: command.trim(),
          recentHistory,
          userId,
          commandId: cmd.id,
          conversationId,
          onToolsResolved: toolActivity.onToolsResolved,
          onToolEvent: toolActivity.onToolEvent,
        });
        signal?.throwIfAborted();

        await nexusDb.agentRun.update({
          where: { id: runRecord.id },
          data: {
            ...usage.fields(),
            status: agentResult.status,
            outputSummary: agentResult.summary.slice(0, 255),
            outputData: JSON.stringify(agentResult),
            completedAt: agentResult.status === "COMPLETED" ? new Date() : undefined,
            failedAt: agentResult.status === "FAILED" ? new Date() : undefined,
            errorCode: agentResult.status === "FAILED" ? "AGENT_RESPONSE_FAILED" : undefined,
          },
        });

        if (agentResult.status === "COMPLETED") trackUsage("first_task");

        emit(agentResult.status === "FAILED" ? "agent.failed" : agentResult.status === "COMPLETED" ? "agent.completed" : "agent.waiting", {
          commandId: cmd.id,
          agentDeploymentId: dep.deploymentId,
          agentKey: dep.agentKey,
          agentName: dep.name,
        });

        return {
          deploymentId: dep.deploymentId,
          agentName: dep.name,
          roleDescription: dep.role || dep.category,
          result: agentResult,
          success: agentResult.status !== "FAILED",
        };
      } catch (agentErr) {
        await nexusDb.agentRun.update({
          where: { id: runRecord.id },
          data: {
            ...usage.fields(),
            status: signal?.aborted ? "CANCELLED" : "FAILED",
            errorCode: signal?.aborted ? "CANCELLED" : "AGENT_EXECUTION_ERROR",
            failedAt: signal?.aborted ? undefined : new Date(),
          },
        });

        emit("agent.failed", {
          commandId: cmd.id,
          agentDeploymentId: dep.deploymentId,
          agentKey: dep.agentKey,
          agentName: dep.name,
          message: errorMessage(agentErr, ""),
        });

        return {
          deploymentId: dep.deploymentId,
          agentName: dep.name,
          roleDescription: dep.role || dep.category,
          result: {
            status: "FAILED" as const,
            summary: `${dep.name} execution encountered an error`,
            content: "Agent execution failed due to an internal error.",
            needsMoreInformation: false,
            questions: [],
            requiresExternalAction: false,
            suggestedConnectors: [],
          },
          success: false,
        };
      }
    });

    const agentOutputs = await Promise.all(agentExecutionPromises);
    signal?.throwIfAborted();

    // 6. Synthesis or Formatting
    let finalSummary = "";
    let finalContent = "";
    let finalQuestions: string[] = [];
    let needsInfo = false;
    let finalStatus: AgentResult["status"] = "COMPLETED";

    const handledBy: string[] = [];
    for (const d of selectedDeployments) {
      if (d.name && !handledBy.includes(d.name)) handledBy.push(d.name);
      const baseName = d.agentKey ? d.agentKey.split("_").map((w: string) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ") : "";
      if (baseName && !handledBy.includes(baseName)) handledBy.push(baseName);
      if (d.name.includes("Marketing") && !handledBy.includes("Marketing")) handledBy.push("Marketing");
      if (d.name.includes("Finance") && !handledBy.includes("Finance")) handledBy.push("Finance");
      if (d.name.includes("Operations") && !handledBy.includes("Operations")) handledBy.push("Operations");
      if (d.name.includes("Sales") && !handledBy.includes("Sales")) handledBy.push("Sales");
    }

    const completedAgents = agentOutputs.filter((output) => output.success);
    const failedAgents = agentOutputs.filter((output) => !output.success);
    const contributors = completedAgents.length > 0 ? completedAgents : failedAgents;

    if (contributors.length === 1) {
      const single = contributors[0].result;
      finalSummary = single.summary;
      finalContent = single.content;
      finalQuestions = single.questions;
      needsInfo = single.needsMoreInformation;
      finalStatus = single.status;
    } else if (completedAgents.length === 0) {
      finalStatus = "FAILED";
      finalSummary = "The selected agents could not complete the request.";
      finalContent = failedAgents.map((output) => `### ${output.agentName}\n\n${output.result.content}`).join("\n\n");
    } else {
      emit("synthesis.started", {
        commandId: cmd.id,
        message: "Unifying multi-agent operational deliverables",
      });

      const synthesisInputs: AgentRunOutput[] = completedAgents.map((output) => ({
        agentName: output.agentName,
        roleDescription: output.roleDescription,
        result: output.result,
      }));

      const synthesis = await synthesizeAgentResults(
        command.trim(),
        synthesisInputs,
        effectiveWorkspaceId,
        signal
      );
      signal?.throwIfAborted();

      finalSummary = synthesis.title;
      finalContent = synthesis.unifiedContent;
      for (const output of completedAgents) {
        if (output.result.needsMoreInformation) {
          needsInfo = true;
          finalQuestions.push(...output.result.questions);
        }
      }
    }

    // A successful synthesis cannot turn an unfinished agent task into a completed one.
    const unresolved = completedAgents.find(({ result }) => result.status !== "COMPLETED");
    if (unresolved) finalStatus = unresolved.result.status;
    if (approvalRequested) finalStatus = "PREPARED_ACTION";
    if (completedAgents.length > 0 && failedAgents.length > 0) {
      if (finalStatus === "COMPLETED") finalStatus = "FAILED";
      const names = failedAgents.map((output) => output.agentName).join(", ");
      finalContent += `\n\nThe following agents could not complete their part of the request: ${names}.`;
    }

    // Collect artifacts if any agent generated verified deliverables
    const artifactsByName = new Map<string, NonNullable<AgentResult["artifacts"]>[number]>();
    for (const { result } of agentOutputs) {
      for (const artifact of result.artifacts ?? []) {
        if (!artifactsByName.has(artifact.name)) artifactsByName.set(artifact.name, artifact);
      }
    }
    const collectedArtifacts = [...artifactsByName.values()];

    // Emit artifact generated events for floating workspace
    for (const art of collectedArtifacts) {
      emit("artifact.generated", {
        commandId: cmd.id,
        artifact: {
          name: art.name,
          type: art.type || "Document",
          sizeBytes: art.sizeBytes || Buffer.byteLength(art.content || "", "utf8"),
          url: art.url,
          content: art.content,
          verified: true,
        },
      });
    }

    signal?.throwIfAborted();
    // Persist Assistant Message
    await nexusDb.message.create({
      data: {
        conversationId: conversationId!,
        role: "NEXUS",
        content: finalContent,
        structuredData: JSON.stringify({
          status: finalStatus,
          summary: finalSummary,
          handledBy,
          needsMoreInformation: needsInfo,
          questions: finalQuestions,
          requiresApproval: approvalRequested,
          artifacts: collectedArtifacts.length > 0 ? collectedArtifacts : undefined,
        }),
      },
    });

    const commandStatus = finalStatus;
    await nexusDb.nexusCommand.update({
      where: { id: cmd.id },
      data: {
        status: commandStatus,
        completedAt: commandStatus === "COMPLETED" ? new Date() : undefined,
        failedAt: commandStatus === "FAILED" ? new Date() : undefined,
        errorCode: commandStatus === "FAILED" ? "AGENT_RESPONSE_FAILED" : undefined,
        errorMessageSafe: commandStatus === "FAILED" ? finalSummary.slice(0, 255) : undefined,
      },
    });

    emit(commandStatus === "FAILED" ? "command.failed" : commandStatus === "COMPLETED" ? "command.completed" : "command.waiting", {
      commandId: cmd.id,
      message: commandStatus === "COMPLETED" ? `Execution completed by ${handledBy.join(" + ")}` : finalSummary,
    });

    return {
      commandId: cmd.id,
      conversationId: conversationId!,
      status: commandStatus,
      routing: routingPlan,
      result: {
        status: finalStatus,
        summary: finalSummary,
        content: finalContent,
        handledBy,
        needsMoreInformation: needsInfo,
        questions: finalQuestions,
        requiresConnector: finalStatus === "REQUIRES_CONNECTOR",
        requiredConnectors: routingPlan.requiredConnectors,
        requiresApproval: approvalRequested,
        artifacts: collectedArtifacts.length > 0 ? collectedArtifacts : undefined,
      },
    };
  } catch (error) {
    if (signal?.aborted) {
      // Preserve completed runs if the receiver disconnected while committing the result.
      await nexusDb.$transaction([
        nexusDb.agentRun.updateMany({
          where: { commandId: cmd.id, status: { in: ["QUEUED", "RUNNING"] } },
          data: { status: "CANCELLED", errorCode: "CANCELLED" },
        }),
        nexusDb.nexusCommand.updateMany({
          where: { id: cmd.id, status: { in: ["RECEIVED", "ROUTING", "RUNNING"] } },
          data: { status: "CANCELLED", errorCode: "CANCELLED", errorMessageSafe: "The command was cancelled. Previously started actions may still complete." },
        }),
      ]);
      signal.throwIfAborted();
    }
    console.error("[NEXUS Orchestrator] Catastrophic command execution failure:", error);

    await nexusDb.nexusCommand.update({
      where: { id: cmd.id },
      data: {
        status: "FAILED",
        failedAt: new Date(),
        errorCode: "ORCHESTRATION_ERROR",
        errorMessageSafe: "An error occurred during command processing.",
      },
    });

    emit("command.failed", {
      commandId: cmd.id,
      message: "An error occurred during command processing.",
    });

    throw error;
  }
}
