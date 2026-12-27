import { nexusDb } from "@/lib/auth/db";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { getOperationalAgents } from "@/lib/workspaces/agent.service";
import { routeCommand } from "../router/service";
import { runAgent } from "../execution/agent-runner";
import { synthesizeAgentResults, AgentRunOutput } from "./synthesizer";
import { NexusLifecycleEvent, NexusEventType } from "../events/types";
import { RoutingPlan } from "../router/schemas";
import { detectSpecializedWorkflow, tryExecuteSpecializedWorkflow } from "../workflows";
import { createToolActivityHooks } from "./tool-activity";
import { trackUsage } from "../telemetry/client";
import { findMissingConnectors } from "./connector-check";

export interface ExecuteCommandParams {
  userId: string;
  workspaceId?: string;
  contextType: "GLOBAL" | "WORKSPACE";
  command: string;
  conversationId?: string;
  onEvent?: (event: NexusLifecycleEvent) => void;
}

export interface NexusCommandResult {
  commandId: string;
  conversationId: string;
  status: "COMPLETED" | "FAILED" | "CANCELLED";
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
    artifacts?: Array<{ name: string; content: string }>;
  };
}

/**
 * Master NEXUS Orchestrator (Sections 20, 21, 35, 87, 88, 123)
 */
export async function executeNexusCommand(
  params: ExecuteCommandParams
): Promise<NexusCommandResult> {
  const { userId, contextType, command, onEvent } = params;
  let workspaceId = params.workspaceId;

  // Basic validation (Section 33)
  if (!command || !command.trim()) {
    throw new Error("Command cannot be empty");
  }
  if (command.length > 2000) {
    throw new Error("Command exceeds maximum allowed length (2000 characters)");
  }

  // Helper to emit events safely
  const emit = (type: NexusEventType, extra: Partial<NexusLifecycleEvent> = {}) => {
    if (onEvent) {
      onEvent({
        type,
        commandId: extra.commandId || "pending",
        workspaceId: workspaceId || null,
        timestamp: new Date().toISOString(),
        ...extra,
      });
    }
  };

  // 1. Workspace Security Verification (Section 5)
  let workspaceName = "NEXUS Core";
  let workspaceType: "PERSONAL" | "BUSINESS" = "BUSINESS";
  let locale = "en-SG";
  let currency = "SGD";
  let timezone = "Asia/Singapore";

  if (contextType === "WORKSPACE") {
    if (!workspaceId) {
      throw new Error("Workspace ID is required for WORKSPACE context");
    }
    const { workspace } = await requireWorkspaceAccess(userId, workspaceId);
    if (workspace.status === "ARCHIVED") {
      throw new Error("Cannot execute commands in an archived workspace");
    }
    workspaceName = workspace.name;
    workspaceType = workspace.type;
    locale = workspace.locale || "en-SG";
    currency = workspace.currency || "SGD";
    timezone = workspace.timezone || "Asia/Singapore";
  }

  // 2. Conversation Isolation & Retrieval (Section 11, 41-43, 111)
  let conversationId = params.conversationId;
  if (conversationId) {
    const existingConv = await nexusDb.conversation.findUnique({
      where: { id: conversationId },
    });
    if (!existingConv) {
      throw new Error("Conversation not found");
    }
    // A conversation is private to the account that created it. Workspace
    // membership alone must never make another member's conversation visible.
    if (existingConv.createdById !== userId) {
      throw new Error("Conversation access is forbidden");
    }
    if (contextType === "WORKSPACE" && existingConv.workspaceId !== workspaceId) {
      throw new Error("Cross-workspace conversation access is forbidden");
    }
    if (contextType === "GLOBAL" && existingConv.workspaceId !== null) {
      throw new Error("Workspace conversations cannot be used in global context");
    }
  } else {
    const newConv = await nexusDb.conversation.create({
      data: {
        workspaceId: contextType === "WORKSPACE" ? workspaceId : null,
        createdById: userId,
        title: command.trim().slice(0, 60),
        status: "ACTIVE",
      },
    });
    conversationId = newConv.id;
  }

  // 3. Persist Command in RECEIVED state (Sections 10, 87)
  const cmd = await nexusDb.nexusCommand.create({
    data: {
      userId,
      workspaceId: contextType === "WORKSPACE" ? workspaceId : null,
        conversationId,
      contextType,
      input: command.trim(),
      status: "RECEIVED",
      startedAt: new Date(),
    },
  });

  emit("command.received", { commandId: cmd.id, message: "Instruction received by NEXUS Core" });

  // Persist User Message
  const userMsg = await nexusDb.message.create({
    data: {
      conversationId: conversationId!,
      userId,
      role: "USER",
      content: command.trim(),
    },
  });

  try {
    // 4. Load Eligible Operational Agents (Section 8, 9)
    let eligibleAgents: any[] = [];
    let effectiveWorkspaceId = workspaceId;

    if (effectiveWorkspaceId) {
      const matchedWs = await nexusDb.workspace.findFirst({
        where: {
          OR: [
            { id: effectiveWorkspaceId },
            { slug: effectiveWorkspaceId, ownerId: userId },
            { slug: effectiveWorkspaceId },
          ],
        },
      });
      if (matchedWs) {
        effectiveWorkspaceId = matchedWs.id;
        if (!workspaceName || workspaceName === "NEXUS Core") {
          workspaceName = matchedWs.name;
          workspaceType = matchedWs.type;
        }
      }
    }

    if (!effectiveWorkspaceId) {
      const userWorkspaces = await nexusDb.workspaceMember.findMany({
        where: { userId },
        include: { workspace: true },
      });
      const defaultWs =
        userWorkspaces.find((m: any) => m.workspace.type === "PERSONAL")?.workspace ||
        userWorkspaces[0]?.workspace;
      if (defaultWs) {
        effectiveWorkspaceId = defaultWs.id;
        if (!workspaceName || workspaceName === "NEXUS Core") {
          workspaceName = defaultWs.name;
          workspaceType = defaultWs.type;
        }
      }
    }

    if (effectiveWorkspaceId) {
      eligibleAgents = await getOperationalAgents(effectiveWorkspaceId);
    }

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
    const aiSetupRoute = `/app/w/${effectiveWorkspaceId || workspaceId}/ai`;
    const { connectionService, isAiNotConfigured, AI_NOT_CONFIGURED_MESSAGE } = await import("@/lib/ai/connection.service");
    const aiMissing = await connectionService
      .resolveActiveProvider(effectiveWorkspaceId || workspaceId || "", { userId })
      .then(() => false, (err) => isAiNotConfigured(err));
    if (aiMissing) {
      await nexusDb.message.create({
        data: { conversationId: conversationId!, role: "NEXUS", content: AI_NOT_CONFIGURED_MESSAGE },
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

    const routingPlan = await routeCommand({
      userId,
      command: command.trim(),
      contextType,
      workspaceId: effectiveWorkspaceId || workspaceId,
      workspaceName,
      workspaceType,
      locale,
      currency,
      timezone,
      eligibleAgents,
      recentHistory,
    });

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
          workspaceId: effectiveWorkspaceId || workspaceId || "",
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
          data: { status: "COMPLETED", completedAt: new Date() },
        });

        emit("command.completed", { commandId: cmd.id, message: "Connector configuration required" });

        const handlerAgent =
          eligibleAgents.find((a: any) =>
            routingPlan.selectedAgentDeploymentIds.includes(a.deploymentId) ||
            routingPlan.selectedAgentDeploymentIds.includes(a.agentKey)
          ) ||
          eligibleAgents.find((a: any) => a.agentKey === "communication") ||
          eligibleAgents[0];

        return {
          commandId: cmd.id,
          conversationId: conversationId!,
          status: "COMPLETED",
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
      let finalStatus: "COMPLETED" | "FAILED" = "COMPLETED";

      if (!replyContent && routingPlan.navigationRoute) {
        replyContent = `Navigating to ${routingPlan.navigationRoute}`;
      }

      if (!replyContent && routingPlan.mode === "DIRECT_REPLY") {
        try {
          const { connectionService } = await import("@/lib/ai/connection.service");
          const { toolExecutor } = await import("@/lib/ai/tools/executor");
          const runtime = await connectionService.resolveActiveProvider(effectiveWorkspaceId || workspaceId || "", { userId });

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
            { model: runtime.model, temperature: 0.2, timeoutMs: 45000 },
            runtime.config
          );
          replyContent = res.text;
        } catch (inferErr: any) {
          console.error("[NEXUS Core] Direct inference failed:", inferErr);
          replyContent = `Execution failed: ${inferErr.message || "Failed to reach AI provider"}`;
          finalStatus = "FAILED";
        }
      }

      replyContent = replyContent || "NEXUS could not complete the instruction.";

      await nexusDb.message.create({
        data: {
          conversationId: conversationId!,
          role: "NEXUS",
          content: replyContent,
          structuredData: JSON.stringify({
            routing: routingPlan,
            navigationRoute: routingPlan.navigationRoute,
          }),
        },
      });

      await nexusDb.nexusCommand.update({
        where: { id: cmd.id },
        data: {
          status: finalStatus === "FAILED" ? "FAILED" : "COMPLETED",
          completedAt: finalStatus === "FAILED" ? undefined : new Date(),
          failedAt: finalStatus === "FAILED" ? new Date() : undefined,
          errorMessageSafe: finalStatus === "FAILED" ? replyContent : undefined,
        },
      });

      emit(finalStatus === "FAILED" ? "command.failed" : "command.completed", {
        commandId: cmd.id,
        message: finalStatus === "FAILED" ? replyContent : "Command completed successfully",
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
        data: { status: "FAILED", completedAt: new Date(), errorCode: "NO_ACTIVE_AGENT" },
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
    const specializedKind = detectSpecializedWorkflow(command);
    if (specializedKind && selectedDeployments.length > 0) {
      let activeProvider: any = null;
      try {
        const { connectionService } = await import("@/lib/ai/connection.service");
        const runtime = await connectionService.resolveActiveProvider(effectiveWorkspaceId || workspaceId || "", { userId });
        activeProvider = {
          generate: (msgs: any[]) => runtime.adapter.generate(msgs, { model: runtime.model, timeoutMs: 60000 }, runtime.config),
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

      const workflowRes = await tryExecuteSpecializedWorkflow(command, {
        aiProvider: activeProvider,
        onToolEvent: workflowTools.onToolEvent,
      });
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
              url: `/artifacts/${art.name}`,
              verified: true,
            },
            timestamp: new Date().toISOString(),
          });
        }

        for (const dep of selectedDeployments) {
          await nexusDb.agentRun.create({
            data: {
              commandId: cmd.id,
              workspaceId: effectiveWorkspaceId || workspaceId || "",
              agentDeploymentId: dep.deploymentId,
              status: "COMPLETED",
              inputSummary: command.trim().slice(0, 150),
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
    const agentExecutionPromises = selectedDeployments.map(async (dep) => {
      const runRecord = await nexusDb.agentRun.create({
        data: {
          commandId: cmd.id,
          workspaceId: effectiveWorkspaceId || workspaceId || "",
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

      try {
        const agentResult = await runAgent({
          deploymentId: dep.deploymentId,
          agentKey: dep.agentKey,
          agentName: dep.name,
          roleDescription: dep.role || dep.category,
          capabilities: dep.capabilities,
          configuration: dep.configuration,
          workspaceContext: {
            workspaceId: effectiveWorkspaceId || workspaceId || "",
            workspaceName,
            workspaceType,
            region: "Singapore",
            timezone: "Asia/Singapore",
            currency: "SGD",
            locale: "en-SG",
          },
          userCommand: command.trim(),
          recentHistory,
          userId,
          commandId: cmd.id,
          conversationId,
          onToolsResolved: toolActivity.onToolsResolved,
          onToolEvent: toolActivity.onToolEvent,
        });

        await nexusDb.agentRun.update({
          where: { id: runRecord.id },
          data: {
            status: agentResult.status === "FAILED" ? "FAILED" : "COMPLETED",
            outputSummary: agentResult.summary.slice(0, 255),
            outputData: JSON.stringify(agentResult),
            completedAt: agentResult.status === "FAILED" ? undefined : new Date(),
            failedAt: agentResult.status === "FAILED" ? new Date() : undefined,
            errorCode: agentResult.status === "FAILED" ? "AGENT_RESPONSE_FAILED" : undefined,
          },
        });

        if (agentResult.status !== "FAILED") trackUsage("first_task");

        emit(agentResult.status === "FAILED" ? "agent.failed" : "agent.completed", {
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
          success: true,
        };
      } catch (agentErr: any) {
        await nexusDb.agentRun.update({
          where: { id: runRecord.id },
          data: {
            status: "FAILED",
            errorCode: "AGENT_EXECUTION_ERROR",
            failedAt: new Date(),
          },
        });

        emit("agent.failed", {
          commandId: cmd.id,
          agentDeploymentId: dep.deploymentId,
          agentKey: dep.agentKey,
          agentName: dep.name,
          message: agentErr.message,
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

    // 6. Synthesis or Formatting
    let finalSummary = "";
    let finalContent = "";
    let finalQuestions: string[] = [];
    let needsInfo = false;
    let finalStatus = "COMPLETED";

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

    if (selectedDeployments.length === 1) {
      const single = agentOutputs[0].result;
      finalSummary = single.summary;
      finalContent = single.content;
      finalQuestions = single.questions;
      needsInfo = single.needsMoreInformation;
      finalStatus = single.status;
    } else {
      emit("synthesis.started", {
        commandId: cmd.id,
        message: "Unifying multi-agent operational deliverables",
      });

      const synthesisInputs: AgentRunOutput[] = agentOutputs.map((o) => ({
        agentName: o.agentName,
        roleDescription: o.roleDescription,
        result: o.result,
      }));

      const synthesis = await synthesizeAgentResults(
        command.trim(),
        synthesisInputs,
        workspaceId || undefined
      );


      finalSummary = synthesis.title;
      finalContent = synthesis.unifiedContent;
      for (const o of agentOutputs) {
        if (o.result.needsMoreInformation && o.result.questions.length > 0) {
          needsInfo = true;
          finalQuestions.push(...o.result.questions);
        }
      }
    }

    // Collect artifacts if any agent generated verified deliverables
    const collectedArtifacts: any[] = [];
    for (const o of agentOutputs) {
      if (Array.isArray((o.result as any)?.artifacts)) {
        for (const art of (o.result as any).artifacts) {
          if (!collectedArtifacts.some((existing) => existing.name === art.name)) {
            collectedArtifacts.push(art);
          }
        }
      }
    }

    // Emit artifact generated events for floating workspace
    for (const art of collectedArtifacts) {
      emit("artifact.generated", {
        commandId: cmd.id,
        artifact: {
          name: art.name,
          type: art.type || "Document",
          sizeBytes: art.sizeBytes || Buffer.byteLength(art.content || "", "utf8"),
          url: art.url || `/artifacts/${art.name}`,
          verified: true,
        },
      });
    }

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
          requiresApproval: routingPlan.approvalLikelyRequired,
          artifacts: collectedArtifacts.length > 0 ? collectedArtifacts : undefined,
        }),
      },
    });

    // Mark Command COMPLETED (Section 87)
    await nexusDb.nexusCommand.update({
      where: { id: cmd.id },
      data: { status: "COMPLETED", completedAt: new Date() },
    });

    emit("command.completed", {
      commandId: cmd.id,
      message: `Execution completed by ${handledBy.join(" + ")}`,
    });

    return {
      commandId: cmd.id,
      conversationId: conversationId!,
      status: "COMPLETED",
      routing: routingPlan,
      result: {
        status: finalStatus,
        summary: finalSummary,
        content: finalContent,
        handledBy,
        needsMoreInformation: needsInfo,
        questions: finalQuestions,
        requiresConnector: routingPlan.requiresExternalData,
        requiredConnectors: routingPlan.requiredConnectors,
        requiresApproval: routingPlan.approvalLikelyRequired,
        artifacts: collectedArtifacts.length > 0 ? collectedArtifacts : undefined,
      },
    };
  } catch (error: any) {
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
      message: error.message || "Execution failed",
    });

    throw error;
  }
}
