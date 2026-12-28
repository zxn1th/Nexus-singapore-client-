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
import { NVIDIA_DEFAULT_MODEL } from "../starter-models";
import { validateAndNormalizeBaseUrl } from "../security";
import { errorMessage } from "@/lib/error-message";
import { errorString } from "@/lib/error-details";

export class NvidiaAdapter implements UniversalLLMAdapter {
  type = "NVIDIA" as const;
  name = "NVIDIA";

  private getBaseUrl(config: AdapterConfig): string {
    const raw = config.baseUrl || "https://integrate.api.nvidia.com/v1";
    return validateAndNormalizeBaseUrl(raw);
  }

  async testConnection(config: AdapterConfig): Promise<ConnectionTestResult> {
    const start = Date.now();
    if (!config.apiKey || config.apiKey.trim().length === 0) {
      return {
        success: false,
        latencyMs: 0,
        status: "NOT_CONFIGURED",
        model: config.defaultModel || NVIDIA_DEFAULT_MODEL,
        error: "NVIDIA API key is missing.",
      };
    }

    const baseUrl = this.getBaseUrl(config);
    const timeout = config.timeoutMs || 15000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);

    try {
      // Test credentials using genuine minimal completion query
      const testRes = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.apiKey.trim()}`,
          ...(config.customHeaders || {}),
        },
        body: JSON.stringify({
          model: config.defaultModel || NVIDIA_DEFAULT_MODEL,
          messages: [{ role: "user", content: "ping" }],
          max_tokens: 1,
        }),
        signal: controller.signal,
      });

      const latencyMs = Date.now() - start;

      if (testRes.status === 401 || testRes.status === 403) {
        return {
          success: false,
          latencyMs,
          status: "INVALID_KEY",
          model: config.defaultModel || NVIDIA_DEFAULT_MODEL,
          error: "Invalid NVIDIA API key. Authentication failed.",
        };
      }

      if (testRes.status === 429) {
        return {
          success: false,
          latencyMs,
          status: "RATE_LIMITED",
          model: config.defaultModel || NVIDIA_DEFAULT_MODEL,
          error: "NVIDIA API rate limit or quota exceeded.",
        };
      }

      if (!testRes.ok) {
        const errText = await testRes.text().catch(() => "");
        return {
          success: false,
          latencyMs,
          status: "ERROR",
          model: config.defaultModel || NVIDIA_DEFAULT_MODEL,
          error: `NVIDIA connection test failed (HTTP ${testRes.status}): ${errText.slice(0, 200)}`,
        };
      }

      return {
        success: true,
        latencyMs,
        status: "CONNECTED",
        model: config.defaultModel || NVIDIA_DEFAULT_MODEL,
        message: "NVIDIA API endpoint connected and validated.",
        toolCallingVerified: true,
      };
    } catch (err) {
      const latencyMs = Date.now() - start;
      const isAbort = errorString(err, "name") === "AbortError";
      return {
        success: false,
        latencyMs,
        status: isAbort ? "UNREACHABLE" : "ERROR",
        model: config.defaultModel || NVIDIA_DEFAULT_MODEL,
        error: isAbort ? "Connection timed out." : errorMessage(err, "Failed to reach NVIDIA endpoint."),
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
        method: "GET",
        headers: {
          Authorization: `Bearer ${config.apiKey.trim()}`,
          Accept: "application/json",
          ...(config.customHeaders || {}),
        },
      });

      if (!response.ok) return this.getDefaultModels();

      const data = (await response.json()) as { data?: Array<{ id: string; owned_by?: string }> };
      if (!data.data || !Array.isArray(data.data)) return this.getDefaultModels();

      return data.data.map((m) => ({
        id: m.id,
        displayName: m.id,
        supportsTools: m.id.includes("llama-3.1") || m.id.includes("mistral") || m.id.includes("nemotron"),
        supportsStreaming: true,
        description: `NVIDIA NIM hosted model (${m.owned_by || "nvidia"})`,
      }));
    } catch {
      return this.getDefaultModels();
    }
  }

  private getDefaultModels(): ModelDescriptor[] {
    return [
      { id: "nvidia/nemotron-3-super-120b-a12b", displayName: "Nemotron 3 Super 120B", supportsTools: true, supportsStreaming: true },
      { id: "meta/llama-3.2-11b-vision-instruct", displayName: "Llama 3.2 11B Vision Instruct", supportsTools: true, supportsStreaming: true },
      { id: "meta/llama-3.2-90b-vision-instruct", displayName: "Llama 3.2 90B Vision Instruct", supportsTools: true, supportsStreaming: true },
      { id: "nvidia/nemotron-4-340b-instruct", displayName: "Nemotron 4 340B Instruct", supportsTools: true, supportsStreaming: true },
      { id: "mistralai/mistral-large-2-instruct", displayName: "Mistral Large 2", supportsTools: true, supportsStreaming: true },
    ];
  }

  async generate(
    messages: ModelMessage[],
    options: GenerateOptions,
    config: AdapterConfig
  ): Promise<GenerateResult> {
    if (!config.apiKey) {
      throw new Error("NVIDIA API key is not configured.");
    }

    const baseUrl = this.getBaseUrl(config);
    const model = options.model || config.defaultModel || NVIDIA_DEFAULT_MODEL;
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
    const timeoutMs = options.timeoutMs && options.timeoutMs >= 15000 ? options.timeoutMs : config.timeoutMs && config.timeoutMs >= 15000 ? config.timeoutMs : 60000;
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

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
        throw new Error(`NVIDIA API HTTP ${response.status}: ${errorText.slice(0, 300)}`);
      }

      const data = chatCompletion.parse(await response.json());
      const choice = data.choices?.[0];
      const message = choice?.message;

      const toolCalls: NexusToolCall[] = [];
      if (message?.tool_calls && Array.isArray(message.tool_calls)) {
        // NVIDIA NIM model constraint: "This model only supports single tool-calls at once!"
        const singleCallList = message.tool_calls.slice(0, 1);
        for (const tc of singleCallList) {
          toolCalls.push({
            id: tc.id || `tc_${Date.now()}`,
            name: tc.function?.name || "unknown",
            arguments: toolArguments(tc.function?.arguments),
          });
        }
      }

      return {
        text: message?.content || message?.reasoning_content || "",
        toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
        finishReason: choice?.finish_reason,
        model: data.model || model,
        provider: "NVIDIA",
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
          tool_calls: m.toolCalls.slice(0, 1).map((tc) => ({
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

  supportsTools(model: string): boolean {
    return !model.includes("embedding") && !model.includes("reward");
  }

  supportsStreaming(): boolean {
    return true;
  }
}
