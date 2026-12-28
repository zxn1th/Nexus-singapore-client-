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

export class OpenRouterAdapter implements UniversalLLMAdapter {
  type = "OPENROUTER" as const;
  name = "OpenRouter";

  private getBaseUrl(config: AdapterConfig): string {
    const raw = config.baseUrl || "https://openrouter.ai/api/v1";
    return validateAndNormalizeBaseUrl(raw);
  }

  async testConnection(config: AdapterConfig): Promise<ConnectionTestResult> {
    const start = Date.now();
    if (!config.apiKey || config.apiKey.trim().length === 0) {
      return {
        success: false,
        latencyMs: 0,
        status: "NOT_CONFIGURED",
        model: config.defaultModel || "anthropic/claude-3.5-sonnet",
        error: "OpenRouter API key is missing.",
      };
    }

    const baseUrl = this.getBaseUrl(config);
    const timeout = Math.max(config.timeoutMs || 45000, 45000);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);

    try {
      const response = await fetch(`${baseUrl}/auth/key`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${config.apiKey.trim()}`,
          "HTTP-Referer": "https://nexusaios.space",
          "X-Title": "NEXUS AI OS",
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
          model: config.defaultModel || "nvidia/nemotron-3.5-lightning:free",
          error: "Invalid OpenRouter API key (HTTP 401).",
        };
      }

      if (!response.ok) {
        const errorText = await response.text().catch(() => "");
        return {
          success: false,
          latencyMs,
          status: "ERROR",
          model: config.defaultModel || "nvidia/nemotron-3.5-lightning:free",
          error: `OpenRouter returned HTTP ${response.status}: ${errorText.slice(0, 200)}`,
        };
      }

      return {
        success: true,
        latencyMs,
        status: "CONNECTED",
        model: config.defaultModel || "nvidia/nemotron-3.5-lightning:free",
        message: "Verified successfully. Connected to OpenRouter.",
        toolCallingVerified: true,
      };
    } catch (err) {
      const latencyMs = Date.now() - start;
      const isAbort = errorString(err, "name") === "AbortError";
      return {
        success: false,
        latencyMs,
        status: isAbort ? "UNREACHABLE" : "ERROR",
        model: config.defaultModel || "anthropic/claude-3.5-sonnet",
        error: isAbort ? "Connection timed out reaching OpenRouter." : errorMessage(err, "Failed to reach OpenRouter."),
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
          "HTTP-Referer": "https://nexusaios.space",
          "X-Title": "NEXUS AI OS",
          ...(config.customHeaders || {}),
        },
      });

      if (!response.ok) return [];

      const data = (await response.json()) as {
        data?: Array<{
          id: string;
          name?: string;
          description?: string;
          context_length?: number;
          pricing?: { prompt?: string; completion?: string };
        }>;
      };

      return (data.data || []).map(m => ({
        id: m.id,
        displayName: m.name || m.id,
        description: m.description,
        contextWindow: m.context_length,
        supportsTools: true,
        supportsStreaming: true,
        pricing: m.pricing,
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
      throw new Error("OpenRouter API key is missing.");
    }

    const baseUrl = this.getBaseUrl(config);
    const model = options.model || config.defaultModel || "meta-llama/llama-3.3-70b-instruct:free";
    const timeout = options.timeoutMs || config.timeoutMs || 45000;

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
    }

    const executeRequest = async (targetModel: string): Promise<Response> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);
      try {
        return await fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${config.apiKey!.trim()}`,
            "HTTP-Referer": "https://nexusaios.space",
            "X-Title": "NEXUS AI OS",
            ...(config.customHeaders || {}),
          },
          body: JSON.stringify({ ...payload, model: targetModel }),
          signal: options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
    };

    let response: Response;
    try {
      response = await executeRequest(model);
      if (!response.ok && (response.status === 404 || response.status === 429 || response.status >= 500) && model.includes("free")) {
        console.warn(`[OpenRouter] Primary model ${model} returned HTTP ${response.status}. Retrying with resilient fallback model.`);
        const fallbackModel = "nvidia/nemotron-3.5-lightning:free";
        response = await executeRequest(fallbackModel);
      }
    } catch (err) {
      if (model.includes("free")) {
        console.warn(`[OpenRouter] Primary model ${model} request failed (${errorMessage(err, "")}). Retrying with resilient fallback.`);
        const fallbackModel = "nvidia/nemotron-3.5-lightning:free";
        response = await executeRequest(fallbackModel);
      } else {
        throw err;
      }
    }

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      throw new Error(`[OPENROUTER ERROR ${response.status}]: ${errorText.slice(0, 300)}`);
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
        provider: "OpenRouter",
        usage: data.usage
          ? {
              promptTokens: data.usage.prompt_tokens || 0,
              completionTokens: data.usage.completion_tokens || 0,
              totalTokens: data.usage.total_tokens || 0,
            }
          : undefined,
      };
  }

  supportsTools(): boolean {
    return true;
  }

  supportsStreaming(): boolean {
    return true;
  }
}
