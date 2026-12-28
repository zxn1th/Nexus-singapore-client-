import { ollamaChat, toolArguments } from "./chat-wire";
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
import { errorString } from "@/lib/error-details";

export class OllamaAdapter implements UniversalLLMAdapter {
  type = "OLLAMA" as const;
  name = "Local Ollama";

  private getBaseUrl(config: AdapterConfig): string {
    const raw = config.baseUrl || "http://127.0.0.1:11434";
    // Allow local endpoints explicitly
    return validateAndNormalizeBaseUrl(raw, { allowLocalhost: true });
  }

  async testConnection(config: AdapterConfig): Promise<ConnectionTestResult> {
    const start = Date.now();
    const baseUrl = this.getBaseUrl(config);
    const timeout = config.timeoutMs || 10000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);

    try {
      // Check Ollama tags endpoint
      const response = await fetch(`${baseUrl}/api/tags`, {
        method: "GET",
        headers: {
          Accept: "application/json",
          ...(config.customHeaders || {}),
        },
        signal: controller.signal,
      });

      const latencyMs = Date.now() - start;

      if (!response.ok) {
        return {
          success: false,
          latencyMs,
          status: "ERROR",
          model: config.defaultModel || "llama3.1:latest",
          error: `Ollama returned HTTP ${response.status}`,
        };
      }

      const data = (await response.json()) as { models?: Array<{ name: string }> };
      const models = data.models || [];
      const modelNames = models.map((m) => m.name);

      if (models.length === 0) {
        return {
          success: false,
          latencyMs,
          status: "MISCONFIGURED",
          model: config.defaultModel || "none",
          error: "Ollama is running, but no models are installed yet. Install a model and test again.",
          toolCallingVerified: false,
        };
      }

      const activeModel = config.defaultModel || modelNames[0];
      const normalizeTag = (name: string) => name.replace(/:latest$/, "");
      if (!modelNames.some((name) => normalizeTag(name) === normalizeTag(activeModel))) {
        return {
          success: false,
          latencyMs,
          status: "MISCONFIGURED",
          model: activeModel,
          error: "The selected Ollama model is not installed. Choose an installed model and test again.",
          toolCallingVerified: false,
        };
      }
      const supportsTools = this.supportsTools(activeModel);

      return {
        success: true,
        latencyMs,
        status: "CONNECTED",
        model: activeModel,
        message: `Ollama connected. ${models.length} installed model(s) detected.`,
        toolCallingVerified: supportsTools,
      };
    } catch (err) {
      const latencyMs = Date.now() - start;
      const isAbort = errorString(err, "name") === "AbortError";
      return {
        success: false,
        latencyMs,
        status: "UNREACHABLE",
        model: config.defaultModel || "llama3.1:latest",
        error: isAbort
          ? "Local Ollama connection timed out."
          : `Ollama runtime unreachable at ${baseUrl}. Ensure Ollama is started locally.`,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async listModels(config: AdapterConfig): Promise<ModelDescriptor[]> {
    const baseUrl = this.getBaseUrl(config);

    try {
      const response = await fetch(`${baseUrl}/api/tags`, {
        method: "GET",
        headers: {
          Accept: "application/json",
          ...(config.customHeaders || {}),
        },
        signal: AbortSignal.timeout(config.timeoutMs || 10000),
      });

      if (!response.ok) return [];

      const data = (await response.json()) as {
        models?: Array<{
          name: string;
          size?: number;
          details?: { family?: string; parameter_size?: string };
        }>;
      };

      if (!data.models || !Array.isArray(data.models)) return [];

      return data.models.map((m) => {
        const sizeGb = m.size ? ` (${(m.size / (1024 * 1024 * 1024)).toFixed(1)} GB)` : "";
        const family = m.details?.parameter_size ? ` - ${m.details.parameter_size}` : "";
        return {
          id: m.name,
          displayName: `${m.name}${family}${sizeGb}`,
          supportsTools: this.supportsTools(m.name),
          supportsStreaming: true,
          description: `Local Ollama model (${m.details?.family || "local"})`,
        };
      });
    } catch {
      return [];
    }
  }

  async generate(
    messages: ModelMessage[],
    options: GenerateOptions,
    config: AdapterConfig
  ): Promise<GenerateResult> {
    const baseUrl = this.getBaseUrl(config);
    const model = options.model || config.defaultModel || "llama3.1:latest";

    const payload: Record<string, unknown> = {
      model,
      messages: this.formatMessages(messages),
      options: {
        temperature: options.temperature ?? 0.7,
        num_predict: options.maxTokens ?? 2048,
      },
      stream: false,
    };

    if (options.tools && options.tools.length > 0) {
      // Ollama /api/chat tool format
      payload.tools = options.tools.map((t) => ({
        type: "function",
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        },
      }));
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs || 60000);

    try {
      const response = await fetch(`${baseUrl}/api/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(config.customHeaders || {}),
        },
        body: JSON.stringify(payload),
        signal: options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal,
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => "");
        throw new Error(`Ollama HTTP ${response.status}: ${errorText.slice(0, 300)}`);
      }

      const data = ollamaChat.parse(await response.json());
      const message = data.message;

      const toolCalls: NexusToolCall[] = [];
      if (message?.tool_calls && Array.isArray(message.tool_calls)) {
        for (const tc of message.tool_calls) {
          toolCalls.push({
            id: `call_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            name: tc.function?.name || "unknown",
            arguments: toolArguments(tc.function?.arguments),
          });
        }
      }

      return {
        text: message?.content || "",
        toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
        finishReason: data.done_reason || (data.done ? "stop" : undefined),
        model: data.model || model,
        provider: "Local Ollama",
        usage: {
          promptTokens: data.prompt_eval_count || 0,
          completionTokens: data.eval_count || 0,
          totalTokens: (data.prompt_eval_count || 0) + (data.eval_count || 0),
        },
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
          tool_name: m.name,
          content: m.content,
        };
      }
      if (m.role === "assistant" && m.toolCalls?.length) {
        return {
          role: "assistant",
          content: m.content,
          tool_calls: m.toolCalls.map(({ name, arguments: args }) => ({
            function: { name, arguments: args },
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
    const lower = model.toLowerCase();
    // Known tool calling models in Ollama ecosystem
    return (
      lower.includes("llama3.1") ||
      lower.includes("llama3.2") ||
      lower.includes("llama3.3") ||
      lower.includes("mistral") ||
      lower.includes("mixtral") ||
      lower.includes("qwen2.5") ||
      lower.includes("command-r") ||
      lower.includes("firefunction")
    );
  }

  supportsStreaming(): boolean {
    return true;
  }
}
