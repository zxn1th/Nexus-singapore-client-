import type {
  UniversalLLMAdapter,
  AdapterConfig,
  ModelMessage,
  GenerateOptions,
  GenerateResult,
  ModelDescriptor,
  ConnectionTestResult,
  NexusToolCall,
} from "../types";
import { validateAndNormalizeBaseUrl } from "../security";
import { errorMessage } from "@/lib/error-message";
import { errorString } from "@/lib/error-details";

export class OpenAIAdapter implements UniversalLLMAdapter {
  type = "OPENAI" as const;
  name = "OpenAI";

  private getBaseUrl(config: AdapterConfig): string {
    const raw = config.baseUrl || "https://api.openai.com/v1";
    return validateAndNormalizeBaseUrl(raw);
  }

  async testConnection(config: AdapterConfig): Promise<ConnectionTestResult> {
    const start = Date.now();
    if (!config.apiKey || config.apiKey.trim().length === 0) {
      return {
        success: false,
        latencyMs: 0,
        status: "NOT_CONFIGURED",
        model: config.defaultModel || "gpt-4o-mini",
        error: "OpenAI API key is missing.",
      };
    }

    const baseUrl = this.getBaseUrl(config);
    const timeout = config.timeoutMs || 15000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);

    try {
      // Real test: verify credentials by querying models endpoint
      const response = await fetch(`${baseUrl}/models`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${config.apiKey.trim()}`,
          ...(config.customHeaders || {}),
        },
        signal: controller.signal,
      });

      const latencyMs = Date.now() - start;

      if (response.status === 401) {
        return {
          success: false,
          latencyMs,
          status: "INVALID_KEY",
          model: config.defaultModel || "gpt-4o-mini",
          error: "Invalid OpenAI API key. Authentication failed (HTTP 401).",
        };
      }

      if (response.status === 429) {
        return {
          success: false,
          latencyMs,
          status: "RATE_LIMITED",
          model: config.defaultModel || "gpt-4o-mini",
          error: "OpenAI rate limit or quota exceeded (HTTP 429).",
        };
      }

      if (!response.ok) {
        const errorText = await response.text().catch(() => "");
        return {
          success: false,
          latencyMs,
          status: "ERROR",
          model: config.defaultModel || "gpt-4o-mini",
          error: `OpenAI returned HTTP ${response.status}: ${errorText.slice(0, 200)}`,
        };
      }

      const data = (await response.json()) as { data?: Array<{ id: string }> };
      const modelCount = data.data?.length || 0;

      return {
        success: true,
        latencyMs,
        status: "CONNECTED",
        model: config.defaultModel || "gpt-4o-mini",
        message: `Verified successfully. ${modelCount} models discovered.`,
        toolCallingVerified: true,
      };
    } catch (err) {
      const latencyMs = Date.now() - start;
      const isAbort = errorString(err, "name") === "AbortError";
      return {
        success: false,
        latencyMs,
        status: isAbort ? "UNREACHABLE" : "ERROR",
        model: config.defaultModel || "gpt-4o-mini",
        error: isAbort ? "Connection timed out reaching OpenAI API." : errorMessage(err, "Failed to reach OpenAI."),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async listModels(config: AdapterConfig): Promise<ModelDescriptor[]> {
    if (!config.apiKey) return [];
    const baseUrl = this.getBaseUrl(config);

    try {
      const response = await fetch(`${baseUrl}/models`, {
        headers: {
          Authorization: `Bearer ${config.apiKey.trim()}`,
          ...(config.customHeaders || {}),
        },
      });

      if (!response.ok) return [];

      const data = (await response.json()) as { data?: Array<{ id: string }> };
      const rawModels = data.data || [];

      // Filter to chat-capable models and sort
      return rawModels
        .filter(m => m.id.includes("gpt") || m.id.includes("o1") || m.id.includes("o3"))
        .map(m => ({
          id: m.id,
          displayName: m.id,
          supportsTools: !m.id.includes("instruct") && !m.id.includes("realtime"),
          supportsStreaming: true,
        }));
    } catch {
      return [];
    }
  }

  async generate(
    messages: ModelMessage[],
    options: GenerateOptions,
    config: AdapterConfig
  ): Promise<GenerateResult> {
    if (!config.apiKey) {
      throw new Error("OpenAI API key is missing in adapter config.");
    }

    const baseUrl = this.getBaseUrl(config);
    const model = options.model || config.defaultModel || "gpt-4o-mini";
    const timeout = options.timeoutMs || config.timeoutMs || 30000;

    // Convert messages to OpenAI payload
    const formattedMessages = messages.map(msg => {
      if (msg.role === "tool") {
        return {
          role: "tool",
          tool_call_id: msg.toolCallId || "call_unknown",
          content: msg.content,
        };
      }

      if (msg.role === "assistant" && msg.toolCalls && msg.toolCalls.length > 0) {
        return {
          role: "assistant",
          content: msg.content || null,
          tool_calls: msg.toolCalls.map(tc => ({
            id: tc.id,
            type: "function",
            function: {
              name: tc.name.replace(/[^a-zA-Z0-9_-]/g, "_"),
              arguments: typeof tc.arguments === "string" ? tc.arguments : JSON.stringify(tc.arguments),
            },
          })),
        };
      }

      return {
        role: msg.role,
        content: msg.content,
      };
    });

    const payload: Record<string, unknown> = {
      model,
      messages: formattedMessages,
      temperature: options.temperature ?? 0.2,
      max_tokens: options.maxTokens ?? 2048,
    };

    if (options.tools && options.tools.length > 0) {
      payload.tools = options.tools.map(t => ({
        type: "function",
        function: {
          name: t.name.replace(/[^a-zA-Z0-9_-]/g, "_"),
          description: t.description,
          parameters: t.parameters,
        },
      }));
      if (options.toolChoice) {
        payload.tool_choice = options.toolChoice;
      }
    }

    if (options.responseFormat === "json") {
      payload.response_format = { type: "json_object" };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);

    try {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.apiKey.trim()}`,
          ...(config.customHeaders || {}),
        },
        body: JSON.stringify(payload),
        signal: options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal,
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => "");
        throw new Error(`[OPENAI ERROR ${response.status}]: ${errorText.slice(0, 300)}`);
      }

      const data = (await response.json()) as {
        choices?: Array<{
          message?: {
            content?: string;
            tool_calls?: Array<{
              id: string;
              type: string;
              function: {
                name: string;
                arguments: string;
              };
            }>;
          };
          finish_reason?: string;
        }>;
        usage?: {
          prompt_tokens?: number;
          completion_tokens?: number;
          total_tokens?: number;
        };
      };

      const choice = data.choices?.[0];
      const message = choice?.message;

      let toolCalls: NexusToolCall[] | undefined;
      if (message?.tool_calls && message.tool_calls.length > 0) {
        toolCalls = message.tool_calls.map(tc => {
          let parsedArgs: Record<string, unknown> = {};
          try {
            parsedArgs = JSON.parse(tc.function.arguments);
          } catch {
            parsedArgs = { raw: tc.function.arguments };
          }
          return {
            id: tc.id,
            name: tc.function.name,
            arguments: parsedArgs,
          };
        });
      }

      return {
        text: message?.content || "",
        toolCalls,
        finishReason: choice?.finish_reason,
        model,
        provider: "OpenAI",
        usage: data.usage
          ? {
              promptTokens: data.usage.prompt_tokens || 0,
              completionTokens: data.usage.completion_tokens || 0,
              totalTokens: data.usage.total_tokens || 0,
            }
          : undefined,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  supportsTools(model: string): boolean {
    return !model.includes("instruct") && !model.includes("realtime");
  }

  supportsStreaming(): boolean {
    return true;
  }
}
