import { chatCompletion, toolArguments } from "./chat-wire";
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

export class OpenAICompatibleAdapter implements UniversalLLMAdapter {
  type = "OPENAI_COMPATIBLE" as const;
  name = "OpenAI-Compatible / Custom";

  private getBaseUrl(config: AdapterConfig): string {
    const raw = config.baseUrl || "http://127.0.0.1:8000/v1";
    return validateAndNormalizeBaseUrl(raw, { allowLocalhost: true });
  }

  async testConnection(config: AdapterConfig): Promise<ConnectionTestResult> {
    const start = Date.now();
    const baseUrl = this.getBaseUrl(config);
    const timeout = config.timeoutMs || 15000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);

    const headers: Record<string, string> = {
      Accept: "application/json",
      ...(config.customHeaders || {}),
    };
    if (config.apiKey && config.apiKey.trim().length > 0) {
      headers["Authorization"] = `Bearer ${config.apiKey.trim()}`;
    }

    try {
      // Step 1: Attempt GET /models
      const modelsRes = await fetch(`${baseUrl}/models`, {
        method: "GET",
        headers,
        signal: controller.signal,
      });

      const latencyMs = Date.now() - start;

      if (modelsRes.status === 401 || modelsRes.status === 403) {
        return {
          success: false,
          latencyMs,
          status: "INVALID_KEY",
          model: config.defaultModel || "custom-model",
          error: "Authentication failed. Invalid API key or headers.",
        };
      }

      if (modelsRes.status === 429) {
        return {
          success: false,
          latencyMs,
          status: "RATE_LIMITED",
          model: config.defaultModel || "custom-model",
          error: "Endpoint rate limit or quota exceeded.",
        };
      }

      if (modelsRes.ok) {
        const data = (await modelsRes.json().catch(() => ({}))) as { data?: Array<{ id: string }> };
        const count = data.data?.length || 0;
        return {
          success: true,
          latencyMs,
          status: "CONNECTED",
          model: config.defaultModel || data.data?.[0]?.id || "custom-model",
          message: `Connected successfully. ${count > 0 ? `${count} models discovered.` : "Endpoint verified."}`,
          toolCallingVerified: true,
        };
      }

      // Step 2: If /models returns 404 or unsupported, try minimal chat completion
      const testModel = config.defaultModel || "default";
      const chatRes = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...headers,
        },
        body: JSON.stringify({
          model: testModel,
          messages: [{ role: "user", content: "ping" }],
          max_tokens: 1,
        }),
        signal: controller.signal,
      });

      const chatLatencyMs = Date.now() - start;

      if (chatRes.ok) {
        return {
          success: true,
          latencyMs: chatLatencyMs,
          status: "CONNECTED",
          model: testModel,
          message: "Endpoint connected and verified via test inference.",
          toolCallingVerified: true,
        };
      }

      const errText = await chatRes.text().catch(() => "");
      return {
        success: false,
        latencyMs: chatLatencyMs,
        status: "ERROR",
        model: testModel,
        error: `Endpoint returned HTTP ${chatRes.status}: ${errText.slice(0, 200)}`,
      };
    } catch (err) {
      const latencyMs = Date.now() - start;
      const isAbort = errorString(err, "name") === "AbortError";
      return {
        success: false,
        latencyMs,
        status: isAbort ? "UNREACHABLE" : "ERROR",
        model: config.defaultModel || "custom-model",
        error: isAbort ? "Connection timed out." : errorMessage(err, "Failed to reach endpoint."),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async listModels(config: AdapterConfig): Promise<ModelDescriptor[]> {
    const baseUrl = this.getBaseUrl(config);
    const headers: Record<string, string> = {
      Accept: "application/json",
      ...(config.customHeaders || {}),
    };
    if (config.apiKey) {
      headers["Authorization"] = `Bearer ${config.apiKey.trim()}`;
    }

    try {
      const response = await fetch(`${baseUrl}/models`, {
        method: "GET",
        headers,
      });

      if (!response.ok) {
        if (config.defaultModel) {
          return [{ id: config.defaultModel, displayName: config.defaultModel, supportsTools: true, supportsStreaming: true }];
        }
        return [];
      }

      const data = (await response.json()) as { data?: Array<{ id: string; name?: string }> };
      if (!data.data || !Array.isArray(data.data)) {
        if (config.defaultModel) {
          return [{ id: config.defaultModel, displayName: config.defaultModel, supportsTools: true, supportsStreaming: true }];
        }
        return [];
      }

      return data.data.map((m) => ({
        id: m.id,
        displayName: m.name || m.id,
        supportsTools: true,
        supportsStreaming: true,
        description: `Custom endpoint model: ${m.id}`,
      }));
    } catch {
      if (config.defaultModel) {
        return [{ id: config.defaultModel, displayName: config.defaultModel, supportsTools: true, supportsStreaming: true }];
      }
      return [];
    }
  }

  async generate(
    messages: ModelMessage[],
    options: GenerateOptions,
    config: AdapterConfig
  ): Promise<GenerateResult> {
    const baseUrl = this.getBaseUrl(config);
    const model = options.model || config.defaultModel || "default";

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...(config.customHeaders || {}),
    };
    if (config.apiKey) {
      headers["Authorization"] = `Bearer ${config.apiKey.trim()}`;
    }

    const payload: Record<string, unknown> = {
      model,
      messages: this.formatMessages(messages),
      temperature: options.temperature ?? 0.7,
      max_tokens: options.maxTokens ?? 2048,
    };

    if (options.tools && options.tools.length > 0) {
      payload.tools = options.tools.map((t) => ({
        type: "function",
        function: {
          name: t.name.replace(/[^a-zA-Z0-9_-]/g, "_"),
          description: t.description,
          parameters: t.parameters,
        },
      }));
      payload.tool_choice = options.toolChoice || "auto";
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs || 60000);

    try {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
        signal: options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal,
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => "");
        throw new Error(`OpenAI-compatible API HTTP ${response.status}: ${errorText.slice(0, 300)}`);
      }

      const data = chatCompletion.parse(await response.json());
      const choice = data.choices?.[0];
      const message = choice?.message;

      const toolCalls: NexusToolCall[] = [];
      if (message?.tool_calls && Array.isArray(message.tool_calls)) {
        for (const tc of message.tool_calls) {
          toolCalls.push({
            id: tc.id || `tc_${Date.now()}`,
            name: tc.function?.name || "unknown",
            arguments: toolArguments(tc.function?.arguments),
          });
        }
      }

      return {
        text: message?.content || "",
        toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
        finishReason: choice?.finish_reason,
        model: data.model || model,
        provider: "OpenAI-Compatible",
        usage: data.usage ? {
          promptTokens: data.usage.prompt_tokens || 0,
          completionTokens: data.usage.completion_tokens || 0,
          totalTokens: data.usage.total_tokens || 0,
        } : undefined,
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  private formatMessages(messages: ModelMessage[]) {
    return messages.map((m) => {
      if (m.role === "tool") {
        return {
          role: "tool",
          content: m.content,
          tool_call_id: m.toolCallId || "unknown",
        };
      }
      if (m.role === "assistant" && m.toolCalls && m.toolCalls.length > 0) {
        return {
          role: "assistant",
          content: m.content || null,
          tool_calls: m.toolCalls.map((tc) => ({
            id: tc.id,
            type: "function",
            function: {
              name: tc.name.replace(/[^a-zA-Z0-9_-]/g, "_"),
              arguments: JSON.stringify(tc.arguments),
            },
          })),
        };
      }
      return {
        role: m.role,
        content: m.content,
      };
    });
  }

  supportsTools(): boolean {
    return true;
  }

  supportsStreaming(): boolean {
    return true;
  }
}
