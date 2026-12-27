import { prisma } from "../../prisma";
import { toolRegistry } from "./registry";
import type { NexusToolContext, ToolPermission } from "./types";
import { defaultGrantedPermissions, missingPermissions } from "./permissions";
import { requireActiveSubscription } from "@/lib/auth/subscription";
import type {
  ModelMessage,
  NexusToolCall,
  NexusToolResult,
  NexusToolDefinition,
  GenerateOptions,
  GenerateResult,
  UniversalLLMAdapter,
  AdapterConfig,
} from "../types";

export const MAX_TOOL_ROUNDS = 8;

export interface ToolExecutionEvent {
  type: "tool.requested" | "tool.started" | "tool.completed" | "tool.failed";
  toolKey: string;
  toolCallId: string;
  data?: unknown;
  /** Wall-clock time of the tool call; set on tool.completed / tool.failed */
  durationMs?: number;
}

/**
 * Fallback parser for instruct models (e.g. Llama-3.2, Mistral) that output function call proposals
 * in conversational text rather than via native tool_calls JSON envelopes.
 */
/**
 * If a response stopped because it hit the output limit, ask the model to continue
 * from where it left off (up to `maxRounds` times) and return the stitched text.
 */
async function continueIfTruncated(
  adapter: UniversalLLMAdapter,
  config: AdapterConfig,
  conversation: ModelMessage[],
  options: GenerateOptions,
  first: GenerateResult,
  maxRounds = 3
): Promise<{ text: string; finishReason?: string; usage?: GenerateResult["usage"] }> {
  let text = first.text || "";
  let finishReason = first.finishReason;
  let usage = first.usage;
  let round = 0;
  while (finishReason === "max_tokens" && round < maxRounds) {
    round++;
    console.info(`[ToolExecutor] Output hit the token limit, requesting continuation ${round}/${maxRounds}`);
    const res = await adapter.generate(
      [
        ...conversation,
        { role: "assistant", content: text },
        {
          role: "user",
          content:
            "Your previous message was cut off by the output limit. Continue exactly from where it stopped, without repeating anything already written and without any preamble.",
        },
      ],
      { ...options, tools: undefined },
      config
    );
    text += res.text || "";
    finishReason = res.finishReason;
    if (res.usage && usage) {
      usage = {
        promptTokens: usage.promptTokens + res.usage.promptTokens,
        completionTokens: usage.completionTokens + res.usage.completionTokens,
        totalTokens: usage.totalTokens + res.usage.totalTokens,
      };
    }
  }
  return { text, finishReason, usage };
}

/**
 * Truncate a JSON string for audit storage without leaving a dangling \u escape or a lone
 * surrogate, both of which make Prisma reject the write ("unexpected end of hex escape").
 */
function safeAuditSlice(value: string, max: number): string {
  return value
    .slice(0, max)
    .replace(/\\u[0-9a-fA-F]{0,3}$/, "")
    .replace(/\\+$/, "")
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/g, "")
    .replace(/(^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "$1");
}

function extractTextToolCalls(
  text: string,
  availableTools?: NexusToolDefinition[]
): NexusToolCall[] {
  if (!text || !availableTools || availableTools.length === 0) return [];
  const calls: NexusToolCall[] = [];
  const availableToolNames = new Set(availableTools.map((t) => t.name));

  const matchesAvailable = (name: string): string | null => {
    if (availableToolNames.has(name)) return name;
    const sanitized = name.replace(/[^a-zA-Z0-9_-]/g, "_");
    if (availableToolNames.has(sanitized)) return sanitized;
    const dotted = name.replace(/_/g, ".");
    if (availableToolNames.has(dotted)) return dotted;
    return null;
  };

  // Pattern 1: Llama/Instruct conversational function call:
  // "The function call that best answers the given prompt is "browser.search" with the query "..." and maxResults set to 10."
  const nlMatch = text.match(
    /(?:The\s+)?function call (?:that [^"]+ )?is\s*["']?([a-zA-Z0-9_.]+)["']?\s*with\s*(?:the\s*)?(?:query\s*["']?([^"'\n]+)["']?|arguments?\s*(\{[\s\S]*?\}))/i
  );
  if (nlMatch) {
    const matched = matchesAvailable(nlMatch[1]);
    if (matched) {
      const queryVal = nlMatch[2];
      const argsJson = nlMatch[3];
      let argsObj: any = {};
      if (argsJson) {
        try {
          argsObj = JSON.parse(argsJson);
        } catch {}
      } else if (queryVal) {
        argsObj = { query: queryVal.trim().replace(/^["']|["']$/g, "") };
        const maxMatch = text.match(/maxResults\s*set\s*to\s*(\d+)/i);
        if (maxMatch) {
          argsObj.maxResults = parseInt(maxMatch[1], 10);
        }
      }
      calls.push({
        id: `tc_text_${Date.now()}`,
        name: matched,
        arguments: argsObj,
      });
      return calls;
    }
  }

  // Pattern 2: Embedded JSON tool invocation { "name": "...", "arguments": { ... } }
  const jsonMatch = text.match(
    /\{[\s\S]*?"(?:name|tool|function)"\s*:\s*"([a-zA-Z0-9_.]+)"[\s\S]*?"(?:arguments|parameters|input)"\s*:\s*(\{[\s\S]*?\})[\s\S]*?\}/
  );
  if (jsonMatch) {
    const matched = matchesAvailable(jsonMatch[1]);
    if (matched) {
      try {
        const argsObj = JSON.parse(jsonMatch[2]);
        calls.push({
          id: `tc_json_${Date.now()}`,
          name: matched,
          arguments: argsObj,
        });
        return calls;
      } catch {}
    }
  }

  // Pattern 3: XML <function=tool_name>{...}</function>
  const xmlMatch = text.match(/<function=([a-zA-Z0-9_.]+)>([\s\S]*?)<\/function>/i);
  if (xmlMatch) {
    const matched = matchesAvailable(xmlMatch[1]);
    if (matched) {
      try {
        const argsObj = JSON.parse(xmlMatch[2]);
        calls.push({
          id: `tc_xml_${Date.now()}`,
          name: matched,
          arguments: argsObj,
        });
        return calls;
      } catch {}
    }
  }

  return calls;
}

export class ToolExecutor {
  /**
   * Execute a single tool call safely with validation, permission check, and audit recording
   */
  async executeTool(
    toolCall: NexusToolCall,
    context: NexusToolContext,
    options?: {
      agentRunId?: string;
      allowedToolKeys?: string[];
      /** Overrides the default grants (see defaultGrantedPermissions). */
      grantedPermissions?: ToolPermission[];
    }
  ): Promise<NexusToolResult> {
    const startTime = Date.now();
    let toolKey = toolCall.name;

    // Check if tool exists (exact or sanitized)
    let tool = toolRegistry.get(toolKey);
    if (!tool) {
      tool =
        toolRegistry.get(toolKey.replace(/_/g, ".")) ||
        toolRegistry.listAll().find((t) => t.key.replace(/[^a-zA-Z0-9_-]/g, "_") === toolKey);
      if (tool) {
        toolKey = tool.key;
      }
    }

    if (!tool) {
      return {
        toolCallId: toolCall.id,
        toolName: toolKey,
        success: false,
        error: {
          code: "TOOL_NOT_AVAILABLE",
          message: `Tool '${toolKey}' is not registered or unavailable.`,
        },
      };
    }

    // Access gate: verify user's trial or subscription has not expired
    if (context.userId && context.userId !== "anonymous") {
      try {
        await requireActiveSubscription(context.userId);
      } catch (subErr: any) {
        return {
          toolCallId: toolCall.id,
          toolName: toolKey,
          success: false,
          error: {
            code: subErr.code || "TRIAL_EXPIRED",
            message: subErr.message || "Active subscription or trial is required to execute tools.",
          },
        };
      }
    }

    // Permission check: ensure agent or context is allowed to use this tool
    const isAllowed =
      !options?.allowedToolKeys ||
      options.allowedToolKeys.some(
        (k) =>
          k === toolKey ||
          k.replace(/[^a-zA-Z0-9_-]/g, "_") === toolKey ||
          k === toolCall.name ||
          k.replace(/[^a-zA-Z0-9_-]/g, "_") === toolCall.name
      );

    if (!isAllowed) {
      await this.recordAudit({
        commandId: context.commandId,
        agentRunId: options?.agentRunId,
        workspaceId: context.workspaceId,
        toolKey,
        status: "PERMISSION_DENIED",
        safeInputSummary: safeAuditSlice(JSON.stringify(toolCall.arguments), 500),
        durationMs: Date.now() - startTime,
        errorCode: "PERMISSION_DENIED",
        errorMessage: `Agent lacks permission to invoke tool: ${toolKey}`,
        actorUserId: context.userId,
      });

      return {
        toolCallId: toolCall.id,
        toolName: toolKey,
        success: false,
        error: {
          code: "PERMISSION_DENIED",
          message: `Permission denied: Tool '${toolKey}' is not permitted for this agent.`,
        },
      };
    }

    // Permission check: the tool's declared requiredPermissions must all be granted to this call
    const missing = missingPermissions(tool.requiredPermissions, options?.grantedPermissions ?? defaultGrantedPermissions(context));
    if (missing.length > 0) {
      await this.recordAudit({
        commandId: context.commandId,
        agentRunId: options?.agentRunId,
        workspaceId: context.workspaceId,
        toolKey,
        status: "PERMISSION_DENIED",
        safeInputSummary: safeAuditSlice(JSON.stringify(toolCall.arguments), 500),
        durationMs: Date.now() - startTime,
        errorCode: "PERMISSION_NOT_GRANTED",
        errorMessage: `Missing permission: ${missing.join(", ")}`,
        actorUserId: context.userId,
      });

      return {
        toolCallId: toolCall.id,
        toolName: toolKey,
        success: false,
        error: {
          code: "PERMISSION_NOT_GRANTED",
          message: `Permission denied: Tool '${toolKey}' needs ${missing.join(", ")}, which this run has not been given.`,
        },
      };
    }

    // Argument validation using Zod with robust LLM coercion
    let rawArgs = toolCall.arguments || {};
    if (typeof rawArgs === "string") {
      try {
        rawArgs = JSON.parse(rawArgs);
      } catch {}
    }

    let parseResult = tool.inputSchema.safeParse(rawArgs);
    if (!parseResult.success && typeof rawArgs === "object" && rawArgs !== null) {
      // Automatically attempt gentle coercion for stringified numbers/booleans
      const coercedArgs: Record<string, any> = { ...rawArgs };
      for (const [key, val] of Object.entries(coercedArgs)) {
        if (typeof val === "string") {
          const trimmed = val.trim();
          if (trimmed !== "" && !isNaN(Number(trimmed))) {
            coercedArgs[key] = Number(trimmed);
          } else if (trimmed.toLowerCase() === "true") {
            coercedArgs[key] = true;
          } else if (trimmed.toLowerCase() === "false") {
            coercedArgs[key] = false;
          }
        }
      }
      const retryParse = tool.inputSchema.safeParse(coercedArgs);
      if (retryParse.success) {
        parseResult = retryParse;
      }
    }

    if (!parseResult.success) {
      const validationError = parseResult.error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join("; ");

      await this.recordAudit({
        commandId: context.commandId,
        agentRunId: options?.agentRunId,
        workspaceId: context.workspaceId,
        toolKey,
        status: "INVALID_ARGUMENTS",
        safeInputSummary: safeAuditSlice(JSON.stringify(toolCall.arguments), 500),
        durationMs: Date.now() - startTime,
        errorCode: "INVALID_ARGUMENTS",
        errorMessage: validationError,
        actorUserId: context.userId,
      });

      return {
        toolCallId: toolCall.id,
        toolName: toolKey,
        success: false,
        error: {
          code: "INVALID_ARGUMENTS",
          message: `Invalid tool arguments for '${toolKey}': ${validationError}`,
        },
      };
    }

    // Execute actual server tool with a hard 15s execution timeout
    try {
      let timeoutHandle: any;
      const toolPromise = tool.execute(context, parseResult.data);
      const timeoutPromise = new Promise((_, reject) => {
        timeoutHandle = setTimeout(() => reject(new Error(`Tool '${toolKey}' execution timed out after 90000ms.`)), 90000);
      });
      const output = await Promise.race([toolPromise, timeoutPromise]);
      if (timeoutHandle) clearTimeout(timeoutHandle);
      const durationMs = Date.now() - startTime;

      await this.recordAudit({
        commandId: context.commandId,
        agentRunId: options?.agentRunId,
        workspaceId: context.workspaceId,
        toolKey,
        status: "COMPLETED",
        safeInputSummary: safeAuditSlice(JSON.stringify(toolCall.arguments), 500),
        safeOutputSummary: safeAuditSlice(JSON.stringify(output), 1000),
        durationMs,
        actorUserId: context.userId,
      });

      return {
        toolCallId: toolCall.id,
        toolName: toolKey,
        success: true,
        data: output,
      };
    } catch (err: any) {
      const durationMs = Date.now() - startTime;
      const errorMessage = err.message || "Internal error executing tool.";

      await this.recordAudit({
        commandId: context.commandId,
        agentRunId: options?.agentRunId,
        workspaceId: context.workspaceId,
        toolKey,
        status: "FAILED",
        safeInputSummary: safeAuditSlice(JSON.stringify(toolCall.arguments), 500),
        durationMs,
        errorCode: "EXECUTION_ERROR",
        errorMessage,
        actorUserId: context.userId,
      });

      return {
        toolCallId: toolCall.id,
        toolName: toolKey,
        success: false,
        error: {
          code: "EXECUTION_ERROR",
          message: `Tool execution failed: ${errorMessage}`,
        },
      };
    }
  }

  /**
   * Run the full multi-step LLM Tool Loop:
   * 1. Send conversation + available tool definitions to LLM
   * 2. If model emits tool calls, validate and execute real tools
   * 3. Inject tool results back into message history
   * 4. Repeat until model returns final text or MAX_TOOL_ROUNDS is reached
   */
  async runToolLoop(params: {
    adapter: UniversalLLMAdapter;
    config: AdapterConfig;
    messages: ModelMessage[];
    options: GenerateOptions;
    context: NexusToolContext;
    allowedToolKeys?: string[];
    grantedPermissions?: ToolPermission[];
    onEvent?: (event: ToolExecutionEvent) => void;
  }): Promise<{
    finalText: string;
    messages: ModelMessage[];
    executedTools: NexusToolResult[];
    rounds: number;
    usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
  }> {
    const conversation: ModelMessage[] = [...params.messages];
    const executedTools: NexusToolResult[] = [];
    let rounds = 0;
    let totalPrompt = 0;
    let totalCompletion = 0;
    const loopStartTime = Date.now();
    const MAX_TOTAL_LOOP_TIME_MS = 300000;

    const toolDefinitions = toolRegistry.getDefinitions(params.allowedToolKeys);
    const generateOpts: GenerateOptions = {
      ...params.options,
      tools: toolDefinitions,
    };

    const executedCallSignatures = new Set<string>();

    while (rounds < MAX_TOOL_ROUNDS) {
      if (Date.now() - loopStartTime > MAX_TOTAL_LOOP_TIME_MS) {
        console.warn(`[ToolExecutor] Overall tool loop deadline (${MAX_TOTAL_LOOP_TIME_MS}ms) reached. Breaking out to synthesize final output.`);
        break;
      }
      rounds++;

      const response: GenerateResult = await params.adapter.generate(
        conversation,
        generateOpts,
        params.config
      );

      if (response.usage) {
        totalPrompt += response.usage.promptTokens;
        totalCompletion += response.usage.completionTokens;
      }

      // Extract active tool calls either from native tool_calls or from text format emitted by instruct models
      let activeToolCalls: NexusToolCall[] = response.toolCalls || [];
      if (activeToolCalls.length === 0 && response.text) {
        const extracted = extractTextToolCalls(response.text, generateOpts.tools);
        if (extracted.length > 0) {
          activeToolCalls = extracted;
        }
      }

      // If no tool calls requested or extracted, we have reached the final answer
      if (activeToolCalls.length === 0) {
        console.info(`[ToolExecutor] Final answer in round ${rounds}: ${response.text.length} chars, finishReason=${response.finishReason ?? "n/a"}`);
        const completed = await continueIfTruncated(params.adapter, params.config, conversation, generateOpts, response);
        conversation.push({
          role: "assistant",
          content: completed.text,
        });

        return {
          finalText: completed.text,
          messages: conversation,
          executedTools,
          rounds,
          usage: {
            promptTokens: totalPrompt,
            completionTokens: totalCompletion,
            totalTokens: totalPrompt + totalCompletion,
          },
        };
      }

      // Detect infinite tool-calling loop (model requesting identical calls it already received data for)
      const isRepeatedTurn = activeToolCalls.every((call) => {
        const sig = `${call.name}:${JSON.stringify(call.arguments || {})}`;
        return executedCallSignatures.has(sig);
      });

      if (isRepeatedTurn) {
        console.warn(`[ToolExecutor] Detected duplicate tool calls in round ${rounds}, breaking out to synthesize.`);
        break;
      }

      // Append assistant's message requesting tool execution
      conversation.push({
        role: "assistant",
        content: response.text || "",
        toolCalls: activeToolCalls,
      });

      // Execute each tool call
      for (const call of activeToolCalls) {
        const sig = `${call.name}:${JSON.stringify(call.arguments || {})}`;
        executedCallSignatures.add(sig);

        params.onEvent?.({
          type: "tool.requested",
          toolKey: call.name,
          toolCallId: call.id,
          data: call.arguments,
        });

        const toolStartedAt = Date.now();
        const result = await this.executeTool(call, params.context, {
          allowedToolKeys: params.allowedToolKeys,
          grantedPermissions: params.grantedPermissions,
        });

        executedTools.push(result);

        params.onEvent?.({
          type: result.success ? "tool.completed" : "tool.failed",
          toolKey: call.name,
          toolCallId: call.id,
          data: result.success ? result.data : result.error,
          durationMs: Date.now() - toolStartedAt,
        });

        // Append tool result to conversation history
        conversation.push({
          role: "tool",
          name: call.name,
          toolCallId: call.id,
          content: JSON.stringify(result.success ? result.data : { error: result.error }),
        });
      }
    }

    // Synthesis turn: if tools executed successfully, force model to generate a final answer without tools
    if (executedTools.length > 0) {
      try {
        const synthesisPrompt: ModelMessage = {
          role: "user",
          content:
            "You have completed the tool operations. Write your complete final answer to the user now, using only the tool results above: include every concrete figure (prices, times, durations, scores) with its source, the booking or source links, and clearly say which parts could not be retrieved and why. Do not call tools.",
        };
        const synthesisRes = await params.adapter.generate(
          [...conversation, synthesisPrompt],
          {
            ...params.options,
            tools: undefined,
            // Long tool transcripts (trip plans) need more than the per-round budget to write up.
            timeoutMs: Math.max(params.options.timeoutMs || 0, 300000),
            maxTokens: Math.max(params.options.maxTokens || 0, 16384),
          },
          params.config
        );

        console.info(`[ToolExecutor] Synthesis turn: ${(synthesisRes.text || "").length} chars, finishReason=${synthesisRes.finishReason ?? "n/a"}`);
        const synthesisDone = await continueIfTruncated(
          params.adapter,
          params.config,
          [...conversation, synthesisPrompt],
          { ...params.options, tools: undefined, timeoutMs: Math.max(params.options.timeoutMs || 0, 300000), maxTokens: Math.max(params.options.maxTokens || 0, 16384) },
          synthesisRes
        );
        if (synthesisDone.text && synthesisDone.text.trim()) {
          conversation.push({
            role: "assistant",
            content: synthesisDone.text,
          });

          return {
            finalText: synthesisDone.text,
            messages: conversation,
            executedTools,
            rounds,
            usage: {
              promptTokens: totalPrompt + (synthesisRes.usage?.promptTokens || 0),
              completionTokens: totalCompletion + (synthesisRes.usage?.completionTokens || 0),
              totalTokens: totalPrompt + totalCompletion + (synthesisRes.usage?.totalTokens || 0),
            },
          };
        }
      } catch (synthErr) {
        console.warn("[ToolExecutor] Synthesis turn failed, falling back to structured summary:", synthErr);
      }

      // If synthesis generation returned empty, format a clear fallback deliverable from the successful tools
      const successfulTools = executedTools.filter((t) => t.success && t.data);
      if (successfulTools.length > 0) {
        let fallbackSummary = "### Executed Tool Deliverable\n\n";
        for (const st of successfulTools) {
          const d = st.data as any;
          if (d?.repositories && Array.isArray(d.repositories)) {
            fallbackSummary += `#### Repositories (${d.repositories.length} found)\n\n`;
            for (const repo of d.repositories) {
              const desc = repo.description ? ` - ${repo.description}` : "";
              const priv = repo.private ? " *(Private)*" : "";
              fallbackSummary += `- **[${repo.fullName || repo.name}](${repo.htmlUrl || "#"})**${priv}${desc}\n`;
            }
          } else {
            fallbackSummary += `#### Result from \`${st.toolName}\`\n\`\`\`json\n${JSON.stringify(st.data, null, 2).slice(0, 1000)}\n\`\`\`\n\n`;
          }
        }

        conversation.push({
          role: "assistant",
          content: fallbackSummary,
        });

        return {
          finalText: fallbackSummary,
          messages: conversation,
          executedTools,
          rounds,
          usage: {
            promptTokens: totalPrompt,
            completionTokens: totalCompletion,
            totalTokens: totalPrompt + totalCompletion,
          },
        };
      }
    }

    // Hit tool round cap without tool success
    const fallbackMessage =
      "I have completed multiple tool operations and reached the maximum execution rounds for this command.";
    conversation.push({
      role: "assistant",
      content: fallbackMessage,
    });

    return {
      finalText: fallbackMessage,
      messages: conversation,
      executedTools,
      rounds,
      usage: {
        promptTokens: totalPrompt,
        completionTokens: totalCompletion,
        totalTokens: totalPrompt + totalCompletion,
      },
    };
  }

  private async recordAudit(data: {
    commandId?: string;
    agentRunId?: string;
    workspaceId: string;
    toolKey: string;
    status: string;
    safeInputSummary?: string;
    safeOutputSummary?: string;
    durationMs?: number;
    errorCode?: string;
    errorMessage?: string;
    actorUserId?: string;
  }): Promise<void> {
    try {
      await prisma.toolExecution.create({
        data: {
          commandId: data.commandId || null,
          // The command id ties these rows to the connector rows of the same command.
          correlationId: data.commandId || null,
          actorUserId: data.actorUserId && data.actorUserId !== "anonymous" ? data.actorUserId : null,
          agentRunId: data.agentRunId || null,
          workspaceId: data.workspaceId,
          toolKey: data.toolKey,
          status: data.status,
          safeInputSummary: data.safeInputSummary,
          safeOutputSummary: data.safeOutputSummary,
          executionDurationMs: data.durationMs,
          errorCode: data.errorCode,
          errorMessage: data.errorMessage,
        },
      });
    } catch (err) {
      console.warn("[NEXUS ToolExecutor] Failed to write audit record:", err);
    }
  }
}

export const toolExecutor = new ToolExecutor();
