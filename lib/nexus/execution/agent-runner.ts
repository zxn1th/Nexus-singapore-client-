import { connectionService, AI_NOT_CONFIGURED_MESSAGE, type ResolvedProviderRuntime } from "@/lib/ai/connection.service";
import { checkCalculatedHandover, groundingTask, operationalRules, workerRules } from "./grounding";
import { runGroundedWork } from "./grounded-work";
import { memoryService } from "@/lib/ai/memory/memory.service";
import { incompleteToolResult, resolveRunPolicy } from "./run-policy";
import { toolExecutor } from "@/lib/ai/tools/executor";
import { resolveConnectorToolAccess } from "@/lib/nexus/connectors/agent-tool-access";
import type { ModelMessage, GenerateOptions } from "@/lib/ai/types";
import {
  AgentExecutionInput,
  AgentResult,
  AgentResultSchema,
} from "./schemas";

/**
 * Builds the server-only system prompt for a deployed neural agent
 */
function buildAgentSystemPrompt(input: AgentExecutionInput, memoryContext?: string): string {
  const memoryBlock = memoryContext ? `\n${memoryContext}\n` : "";

  return `You are a dedicated NEXUS Deployed Neural Agent running in an operational workspace.

IDENTITY & ROLE:
- Agent Name: ${input.agentName} (Key: ${input.agentKey})
- Role Description: ${input.roleDescription}
- Assigned Capabilities: ${input.capabilities.join(", ")}

WORKSPACE OPERATIONAL CONTEXT:
- Workspace: ${input.workspaceContext.workspaceName} (${input.workspaceContext.workspaceType})
- Primary Region: ${input.workspaceContext.region} (Singapore)
- Default Timezone: ${input.workspaceContext.timezone} (Asia/Singapore)
- Default Currency: ${input.workspaceContext.currency} (SGD)
- Locale: ${input.workspaceContext.locale} (en-SG)
- Current Server Datetime: ${new Date().toISOString()}
${memoryBlock}
${workerRules(input.userCommand)}
ABSOLUTE TRUTHFULNESS & EXECUTION BOUNDARIES (NO FAKE EXECUTION):
1. NO FAKE ACTIONS: If the user asks you to "send an email", "book a flight", "process a refund", or "charge a client", you CAN prepare the draft or itinerary, but you must NOT claim the action was performed unless a real tool executed it. Mark requiresExternalAction = true and suggest the relevant connector.
2. NO FAKE DATA: If you are asked to analyze financial performance, transaction histories, or customer records and no specific data is provided or returned by tools, DO NOT invent figures.
   - Set status = "NEEDS_INFORMATION"
   - Set needsMoreInformation = true
   - Ask precise questions about which records/figures to use.
3. REAL TOOLS & FREE ONLINE RESEARCH:
   - When external information, research, or tools are needed, you MUST invoke the tool directly. NEVER respond with text saying "The function call that best answers the given prompt is..." or describing the function call in English. You must emit the actual tool call.
   - For web searches and online research, invoke 'browser.search' or 'browser.quick_answer'.
   - For web page text extraction, invoke 'browser.fetch_page'.
   - For encyclopedic knowledge and entity facts, invoke 'wikipedia.search' or 'wikipedia.summary'.
   - For weather and currency conversions, invoke 'weather.*' and 'fx.*'.
   - After tools execute and return data, synthesize the real returned results into your final answer.
4. ROLE DISCIPLINE: Stay strictly within your domain (${input.roleDescription}). If the user asks something completely outside your capabilities, indicate CAPABILITY_MISMATCH.
5. FORMAT REQUIREMENT: Provide your response as a valid JSON object matching this schema:
{
  "status": "COMPLETED" | "NEEDS_INFORMATION" | "REQUIRES_CONNECTOR" | "PREPARED_ACTION" | "CAPABILITY_MISMATCH" | "FAILED",
  "summary": "1-2 sentence operational summary",
  "content": "Full detailed response or analysis",
  "needsMoreInformation": boolean,
  "questions": string[],
  "requiresExternalAction": boolean,
  "suggestedConnectors": string[]
}
`;
}

/**
 * Executes a single deployed agent run using the Universal Provider Engine and Real Tool Loop
 */
import { nexusBotRegistry } from "../nexusbot";
import { requireActiveSubscription } from "@/lib/auth/subscription";
import { isExecutionLabEnabled } from "../execution-lab/feature-gate";
import { errorMessage } from "@/lib/error-message";
import { errorString } from "@/lib/error-details";

export async function runAgent(input: AgentExecutionInput): Promise<AgentResult> {
  input.signal?.throwIfAborted();
  if (input.userId && input.userId !== "anonymous") {
    await requireActiveSubscription(input.userId);
  }

  const task = groundingTask(input.userCommand, input.recentHistory);
  if (task) return runGroundedWork(input, task);

  const specialist = nexusBotRegistry.get(input.agentKey);
  if (specialist) {
    const specialistOutput = await specialist.execute({
      usage: input.usage,
      userId: input.userId || "anonymous",
      workspaceId: input.workspaceContext.workspaceId,
      agentDeploymentId: input.deploymentId,
      agentKey: input.agentKey,
      agentRunId: input.agentRunId,
      commandId: input.commandId,
      signal: input.signal,
      conversationId: input.conversationId,
      task: input.userCommand,
      parameters: input.configuration,
      onToolsResolved: input.onToolsResolved,
      onToolEvent: input.onToolEvent,
      recentHistory: input.recentHistory?.map((m) => ({
        role: m.role === "user" ? ("user" as const) : ("assistant" as const),
        content: m.content,
      })),
    });

    if (specialistOutput.status === "COMPLETED") {
      // Only unwrap a complete status envelope. JSON examples and structured user
      // deliverables within prose are part of the answer, not execution metadata.
      const envelope = parseResultEnvelope(specialistOutput.content);
      if (envelope) return { ...envelope, artifacts: specialistOutput.artifacts };
    }

    return {
      status: specialistOutput.status === "REQUIRES_APPROVAL" ? "PREPARED_ACTION" : specialistOutput.status,
      summary: specialistOutput.summary,
      content: specialistOutput.content,
      artifacts: specialistOutput.artifacts,
      needsMoreInformation: false,
      questions: [],
      requiresExternalAction: specialistOutput.status === "REQUIRES_APPROVAL",
      suggestedConnectors: [],
    };
  }

  let runtime: ResolvedProviderRuntime;
  try {
    runtime = await connectionService.resolveActiveProvider(
      input.workspaceContext.workspaceId,
      {
        agentDeploymentId: input.deploymentId,
        userId: input.userId,
      }
    );
  } catch (err) {
    console.warn(`[NEXUS AgentRunner] No active AI provider resolved: ${errorMessage(err, "")}`);
    return {
      status: "FAILED",
      summary: "Connect an AI first",
      content: AI_NOT_CONFIGURED_MESSAGE,
      needsMoreInformation: false,
      questions: [],
      requiresExternalAction: false,
      suggestedConnectors: [],
    };
  }


  const generator = input.usage?.track(runtime.adapter) ?? runtime.adapter;
  // Retrieve relevant local memories
  let memoryContext = "";
  if (input.userId && input.configuration?.enableMemoryMesh !== false) {
    try {
      memoryContext = await memoryService.buildMemoryContext({
        userId: input.userId,
        workspaceId: input.workspaceContext.workspaceId,
        agentDeploymentId: input.deploymentId,
        conversationId: input.conversationId,
        query: input.userCommand,
        maxTokens: 600,
      });
    } catch (err) {
      console.warn("[NEXUS AgentRunner] Failed to fetch local memory context:", err);
    }
  }

  const systemPrompt = buildAgentSystemPrompt(input, memoryContext);

  const messages: ModelMessage[] = [
    { role: "system", content: systemPrompt },
  ];

  if (input.recentHistory && input.recentHistory.length > 0) {
    for (const msg of input.recentHistory.slice(-4)) {
      messages.push({
        role: msg.role === "user" ? "user" : "assistant",
        content: msg.content,
      });
    }
  }

  messages.push({
    role: "user",
    content: input.userCommand,
  });

  const generateOptions: GenerateOptions = {
    signal: input.signal,
    model: runtime.model,
    temperature: 0.2,
  };

  try {
    let rawText = "";

    const coreBaseTools = [
      "get_current_datetime",
      "calculator",
      "get_workspace_info",
      "search_local_memory",
      "write_local_memory",
    ];

    const agentKey = (input.agentKey || "").toLowerCase();
    const roleTools: string[] = [];

    if (agentKey.includes("social") || agentKey.includes("creative")) {
      roleTools.push(
        "social_research.search_trends",
        "social_research.youtube_transcript",
        "social_research.channel_status",
        "social_research.competitor_audit",
        "social_research.fetch_rss",
        "social_media.analyze_account",
        "social_media.generate_content_ideas",
        "social_media.draft_post",
        "youtube.score_hooks",
        "youtube.validate_package",
        "youtube.validate_chapters",
        "youtube.analyse_transcript",
        "youtube.analyse_retention_export",
        "youtube.rank_research_data",
        "instagram.score_hooks",
        "instagram.build_beat_sheet",
        "instagram.validate_caption",
        "instagram.humanize_text",
        "instagram.detect_style_flags",
        "instagram.audit_profile",
        "instagram.rank_research_data"
      );
    }

    // Universal free public tools: Browser search & quick answers for researching and fact validation
    const universalFreeTools = [
      "browser.search",
      "browser.quick_answer",
      "browser.fetch_page",
    ];

    if (
      agentKey.includes("general") ||
      agentKey.includes("research") ||
      agentKey.includes("creative") ||
      agentKey.includes("code") ||
      agentKey.includes("operations")
    ) {
      roleTools.push(...universalFreeTools, "wikipedia.search", "wikipedia.summary");
    } else {
      roleTools.push(...universalFreeTools);
    }

    // Execution Lab Tools — ONLY if feature gate is enabled.
    // These tools run child_process.spawn() on the bare host with no container isolation.
    if (isExecutionLabEnabled()) {
      roleTools.push(
        "workspace_create",
        "workspace_list_files",
        "workspace_read_file",
        "workspace_write_file",
        "terminal_run",
        "terminal_get_status",
        "terminal_cancel",
        "browser_open",
        "browser_inspect",
        "browser_interact",
        "browser_screenshot",
        "workspace_export"
      );
    }

    if (agentKey.includes("general") || agentKey.includes("research") || agentKey.includes("automation") || agentKey.includes("operations")) {
      roleTools.push("weather.current", "weather.forecast", "fx.get_rate", "fx.convert");
    }

    // Connector tools the workspace has connected, role-filtered so small models
    // are not overwhelmed with 35+ schemas (shared with the NexusBot specialist path)
    const connectorAccess = await resolveConnectorToolAccess({
      workspaceId: input.workspaceContext.workspaceId,
      agentDeploymentId: input.deploymentId,
      agentKey,
    });
    const filteredConnectorToolKeys = connectorAccess.toolKeys;

    const context = {
      userId: input.userId || "anonymous",
      workspaceId: input.workspaceContext.workspaceId,
      agentDeploymentId: input.deploymentId,
      commandId: input.commandId,
      signal: input.signal,
      conversationId: input.conversationId,
    };
    const { toolKeys, grantedPermissions, instructions, temperature } = resolveRunPolicy(
      context, [...coreBaseTools, ...roleTools, ...filteredConnectorToolKeys], input.configuration
    );
    if (instructions) messages[0].content += `\n${instructions}`;
    const executeOpts: GenerateOptions = {
      ...generateOptions,
      temperature,
      timeoutMs: 300000,
      maxTokens: 16384,
    };

    if (runtime.supportsTools) {
      input.onToolsResolved?.(toolKeys);
      // Do not replay the original prompt without tool results after a provider
      // failure. A write might already have run, and the replay cannot see it.
      const loopResult = await toolExecutor.runToolLoop({
        agentRunId: input.agentRunId,
        adapter: generator,
        config: runtime.config,
        messages,
        options: executeOpts,
        allowedToolKeys: toolKeys,
        grantedPermissions,
        onEvent: input.onToolEvent,
        context,
      });
      const incomplete = incompleteToolResult(loopResult.executedTools);
      if (incomplete) {
        return {
          ...incomplete,
          status: incomplete.status === "REQUIRES_APPROVAL" ? "PREPARED_ACTION" : "FAILED",
          needsMoreInformation: false,
          requiresExternalAction: incomplete.status === "REQUIRES_APPROVAL",
          suggestedConnectors: [],
          questions: [],
        };
      }
      rawText = await checkCalculatedHandover(input.userCommand, loopResult.finalText, loopResult.executedTools,
        facts => generator.generate([
          { role: "system", content: operationalRules + " Only report the supplied calculator result and a one-sentence handover. Omit intermediate values. Return plain text." },
          { role: "user", content: facts },
        ], { ...executeOpts, temperature: 0 }, runtime.config));
    } else {
      const res = await generator.generate(messages, executeOpts, runtime.config);
      rawText = res.text;
    }

    // Attempt to parse structured AgentResult JSON
    if (!rawText.trim()) throw new Error("The provider returned an empty response");
    return parseResultEnvelope(rawText) ?? {
      status: "COMPLETED",
      summary: `Analysis provided by ${input.agentName}`,
      content: rawText,
      needsMoreInformation: false,
      questions: [],
      requiresExternalAction: false,
      suggestedConnectors: [],
    };
  } catch (error) {
    input.signal?.throwIfAborted();
    if (
      errorString(error, "name") === "SubscriptionAccessError" ||
      errorString(error, "code") === "TRIAL_EXPIRED" ||
      errorString(error, "code") === "SUBSCRIPTION_REQUIRED"
    ) {
      throw error;
    }
    console.error(
      `[NEXUS AgentRunner] Primary provider ${runtime?.providerType || "LLM"} execution failed:`,
      error
    );

    const isAbort = errorString(error, "name") === "AbortError" || errorMessage(error, "")?.includes("aborted");
    const errMsg = isAbort
      ? "The configured AI provider took too long to complete this complex request (timeout). Please try again or select a faster model profile in Connections."
      : errorMessage(error, "Model provider error");

    return {
      status: "FAILED",
      summary: `${input.agentName} could not complete the request`,
      content: `The agent could not complete this request: ${errMsg}. Please verify the provider connection, model, or request details and try again.`,
      needsMoreInformation: false,
      questions: [],
      requiresExternalAction: false,
      suggestedConnectors: [],
    };
  }
}

function parseResultEnvelope(rawText: string): AgentResult | undefined {
  const body = rawText.trim();
  const json = body.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)?.[1] ?? body;
  if (!json.startsWith("{")) return;
  try {
    const parsed = AgentResultSchema.safeParse(JSON.parse(json));
    if (!parsed.success) return;
    const result = parsed.data;
    // Model-generated links are not verified application artifacts.
    delete result.artifacts;
    if (result.status === "NEEDS_INFORMATION") result.needsMoreInformation = true;
    if (result.status === "PREPARED_ACTION") result.requiresExternalAction = true;
    if (!result.content.trim()) {
      result.content = result.questions.join("\n") || result.summary;
      if (!result.content.trim() || result.status === "COMPLETED") {
        result.status = "FAILED";
        result.summary = "The provider returned an empty response";
        result.content = "Retry the task or select another model.";
      }
    }
    return result;
  } catch {
    return;
  }
}
