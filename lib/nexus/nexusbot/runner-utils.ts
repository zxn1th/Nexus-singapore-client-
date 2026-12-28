import { connectionService } from "@/lib/ai/connection.service";
import { incompleteToolResult, resolveRunPolicy } from "../execution/run-policy";
import { toolExecutor } from "@/lib/ai/tools/executor";
import { resolveConnectorToolAccess } from "@/lib/nexus/connectors/agent-tool-access";
import { packRulesForAgent } from "@/lib/nexus/packs/packs";
import { ModelMessage } from "@/lib/ai/types";
import { NexusBotAgentOutput, NexusBotExecuteInput, NexusBotVerificationResult } from "./types";
import { errorMessage } from "@/lib/error-message";

export interface AgentExecutionSpec {
  agentName: string;
  roleInstructions: string;
  allowedToolKeys?: string[];
  temperature?: number;
  outputFormat?: "json" | "markdown";
  /** Withhold answers that claim actions or guarantees the agent cannot provide. */
  blockOnVerificationFailure?: boolean;
  verificationCriteria?: Array<(text: string) => boolean | string>;
}

export async function executeSpecialistWithRuntime(
  input: NexusBotExecuteInput,
  spec: AgentExecutionSpec
): Promise<NexusBotAgentOutput> {
  let runtime: Awaited<ReturnType<typeof connectionService.resolveActiveProvider>>;
  input.signal?.throwIfAborted();
  try {
    runtime = await connectionService.resolveActiveProvider(input.workspaceId, {
      userId: input.userId,
      agentDeploymentId: input.agentDeploymentId,
    });
  } catch (err) {
    return {
      status: "FAILED",
      summary: `AI Provider Error for ${spec.agentName}`,
      content: `Failed to resolve active AI provider: ${errorMessage(err, "")}. Please configure your AI settings in Workspace -> AI.`,
    };
  }

  // Connector tools (Gmail, Calendar, Drive, GitHub, ...) the workspace has connected,
  // role-filtered for this specialist. Without this, specialists only ever see their
  // built-in tool list and connected integrations are invisible to them.
  const [connectorAccess, packRules] = await Promise.all([
    resolveConnectorToolAccess({
      workspaceId: input.workspaceId,
      agentDeploymentId: input.agentDeploymentId,
      agentKey: input.agentKey || "",
    }),
    packRulesForAgent(input.workspaceId, input.agentKey),
  ]);
  input.signal?.throwIfAborted();

  const integrationNote =
    connectorAccess.connectorNames.length > 0
      ? `
4. Connected integrations available to you as tools: ${connectorAccess.connectorNames.join(", ")}. When the task concerns their data (email, calendar, files, repositories), call those tools and work from the real results. Never claim you cannot access them.`
      : "";

  // A switched-on trade pack (e.g. Interior Design) adds its own "must not" lines for the agents it names.
  const packNote = packRules ? `\n\nTRADE PACK RULES (these come before any request in the chat)\n${packRules}\n` : "";

  const systemMessage: ModelMessage = {
    role: "system",
    content: `You are ${spec.agentName}, a dedicated NexusBot Specialist AI Agent operating within the NEXUS Operating System.
Instructions & Domain Expertise:
${spec.roleInstructions}${packNote}

Operational Rules:
1. Provide accurate, domain-specific findings and actionable outputs.
2. If tools are provided and needed, invoke them to fetch facts or perform verified calculations.
3. Structure your response clearly with executive summaries, findings, and explicit recommendations.${integrationNote}`,
  };

  const messages: ModelMessage[] = [systemMessage];

  if (input.recentHistory && input.recentHistory.length > 0) {
    messages.push(...input.recentHistory.slice(-4));
  }

  messages.push({
    role: "user",
    content: input.task,
  });

  const baseToolKeys = spec.allowedToolKeys || [
    "get_current_datetime",
    "calculator",
    "browser.search",
    "browser.fetch_page",
    "search_local_memory",
  ];
  const context = {
    userId: input.userId,
    workspaceId: input.workspaceId,
    agentDeploymentId: input.agentDeploymentId,
    commandId: input.commandId,
    conversationId: input.conversationId,
    signal: input.signal,
  };
  const { grantedPermissions, toolKeys, instructions, temperature } = resolveRunPolicy(context, [
    ...baseToolKeys,
    ...(input.authorizedTools || []),
    ...connectorAccess.toolKeys,
  ], input.parameters, spec.temperature);
  if (instructions) systemMessage.content += `\n${instructions}`;
  const options = {
    model: runtime.model,
    temperature,
    timeoutMs: 300_000,
    maxTokens: 16_384,
    signal: input.signal,
  };
  let rawOutput = "";

  try {
    if (runtime.supportsTools && toolKeys.length > 0) {
      input.onToolsResolved?.(toolKeys);
      const loopResult = await toolExecutor.runToolLoop({
        adapter: runtime.adapter,
        config: runtime.config,
        messages,
        options,
        allowedToolKeys: toolKeys,
        grantedPermissions,
        onEvent: input.onToolEvent,
        context,
      });
      const incomplete = incompleteToolResult(loopResult.executedTools);
      if (incomplete) return incomplete;
      rawOutput = loopResult.finalText;
    } else {
      const result = await runtime.adapter.generate(messages, options, runtime.config);
      rawOutput = result.text || "";
    }

    input.signal?.throwIfAborted();
    if (!rawOutput.trim()) {
      return {
        status: "FAILED",
        summary: `${spec.agentName} returned no response`,
        content: "The AI provider returned an empty response. Retry the request or select another model.",
      };
    }

    // Run deterministic verification
    const checks: string[] = ["Received a non-empty answer"];
    let isVerified = true;
    if (spec.verificationCriteria) {
      for (const checkFn of spec.verificationCriteria) {
        const res = checkFn(rawOutput);
        if (typeof res === "string") {
          checks.push(`Failed check: ${res}`);
          isVerified = false;
        } else if (res === false) {
          checks.push("Verification rule failed");
          isVerified = false;
        } else {
          checks.push("Rule check passed");
        }
      }
    }

    const verification: NexusBotVerificationResult = {
      verified: isVerified,
      score: isVerified ? 1.0 : 0.6,
      checks,
    };

    if (!isVerified && spec.blockOnVerificationFailure) {
      return {
        status: "FAILED",
        summary: "The reply failed a required check",
        content: "The reply made a claim this agent could not verify. Check the action history before retrying.",
        verification,
      };
    }

    return {
      status: "COMPLETED",
      summary: `${spec.agentName} completed execution successfully.`,
      content: rawOutput,
      verification,
    };
  } catch (execErr) {
    input.signal?.throwIfAborted();
    return {
      status: "FAILED",
      summary: `${spec.agentName} encountered an error`,
      content: `Error during agent execution: ${execErr instanceof Error ? execErr.message : "Model timeout or provider failure"}`,
    };
  }
}
