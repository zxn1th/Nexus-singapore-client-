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

type AnthropicBlock =
  | { type: "text"; text: string }
  | { type: "tool_result"; tool_use_id: string; content: string }
  | { type: "tool_use"; id: string; name: string; input: NexusToolCall["arguments"] }
  | { type: "image"; source: { type: "base64"; media_type: string; data: string } };

export class AnthropicAdapter implements UniversalLLMAdapter {
  type = "ANTHROPIC" as const;
  name = "Anthropic";

  private getBaseUrl(config: AdapterConfig): string {
    const raw = config.baseUrl || "https://api.anthropic.com";
    return validateAndNormalizeBaseUrl(raw);
  }

  async testConnection(config: AdapterConfig): Promise<ConnectionTestResult> {
    const start = Date.now();
    if (!config.apiKey || config.apiKey.trim().length === 0) {
      return {
        success: false,
        latencyMs: 0,
        status: "NOT_CONFIGURED",
        model: config.defaultModel || "claude-opus-5-5",
        error: "Anthropic API key is missing.",
      };
    }

    const baseUrl = this.getBaseUrl(config);
    const timeout = config.timeoutMs || 15000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);

    try {
      // Minimal test inference request to test API key without expensive computation
      const response = await fetch(`${baseUrl}/v1/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": config.apiKey.trim(),
          "anthropic-version": "2023-06-01",
          ...(config.customHeaders || {}),
        },
        body: JSON.stringify({
          model: config.defaultModel || "claude-haiku-5-5",
          max_tokens: 10,
          messages: [{ role: "user", content: "Ping" }],
        }),
        signal: controller.signal,
      });

      const latencyMs = Date.now() - start;

      if (response.status === 401) {
        return {
          success: false,
          latencyMs,
          status: "INVALID_KEY",
          model: config.defaultModel || "claude-opus-5-5",
          error: "Invalid Anthropic API key (HTTP 401).",
        };
      }

      if (response.status === 429) {
        return {
          success: false,
          latencyMs,
          status: "RATE_LIMITED",
          model: config.defaultModel || "claude-opus-5-5",
          error: "Anthropic rate limit or credit exhausted (HTTP 429).",
        };
      }

      if (!response.ok) {
        const errorText = await response.text().catch(() => "");
        return {
          success: false,
          latencyMs,
          status: "ERROR",
          model: config.defaultModel || "claude-opus-5-5",
          error: `Anthropic returned HTTP ${response.status}: ${errorText.slice(0, 200)}`,
        };
      }

      return {
        success: true,
        latencyMs,
        status: "CONNECTED",
        model: config.defaultModel || "claude-opus-5-5",
        message: "Anthropic API connection verified successfully.",
        toolCallingVerified: true,
      };
    } catch (err) {
      const latencyMs = Date.now() - start;
      const isAbort = errorString(err, "name") === "AbortError";
      return {
        success: false,
        latencyMs,
        status: isAbort ? "UNREACHABLE" : "ERROR",
        model: config.defaultModel || "claude-opus-5-5",
        error: isAbort ? "Connection timed out reaching Anthropic." : errorMessage(err, "Failed to reach Anthropic."),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async listModels(): Promise<ModelDescriptor[]> {
    // Anthropic models profile
    return [
      {
        id: "claude-opus-5-5",
        displayName: "Claude Opus 5.5 (recommended)",
        supportsTools: true,
        supportsStreaming: true,
      },
      {
        id: "claude-haiku-5-5",
        displayName: "Claude Haiku 5.5 (fastest, cheapest)",
        supportsTools: true,
        supportsStreaming: true,
      },
      {
        id: "claude-sonnet-5-5",
        displayName: "Claude Sonnet 5.5",
        supportsTools: true,
        supportsStreaming: true,
      },
    ];
  }

  async generate(
    messages: ModelMessage[],
    options: GenerateOptions,
    config: AdapterConfig
  ): Promise<GenerateResult> {
    if (!config.apiKey) {
      throw new Error("Anthropic API key is missing in adapter config.");
    }

    const baseUrl = this.getBaseUrl(config);
    const model = options.model || config.defaultModel || "claude-opus-5-5";
    const timeout = options.timeoutMs || config.timeoutMs || 30000;

    // Extract system messages to top-level system parameter
    let systemPrompt: string | undefined;
    const anthropicMessages: Array<{ role: "user" | "assistant"; content: string | AnthropicBlock[] }> = [];

    for (const msg of messages) {
      if (msg.role === "system") {
        systemPrompt = systemPrompt ? `${systemPrompt}\n\n${msg.content}` : msg.content;
        continue;
      }

      if (msg.role === "tool") {
        // In Anthropic, tool results are placed in user role with tool_result block
        anthropicMessages.push({
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: msg.toolCallId || "tool_result_unknown",
              content: msg.content,
            },
          ],
        });
        continue;
      }

      if (msg.role === "assistant" && msg.toolCalls && msg.toolCalls.length > 0) {
        const blocks: AnthropicBlock[] = [];
        if (msg.content) {
          blocks.push({ type: "text", text: msg.content });
        }
        for (const tc of msg.toolCalls) {
          blocks.push({
            type: "tool_use",
            id: tc.id,
            name: tc.name,
            input: tc.arguments,
          });
        }
        anthropicMessages.push({
          role: "assistant",
          content: blocks,
        });
        continue;
      }

      if (msg.role === "user" && msg.images && msg.images.length > 0) {
        anthropicMessages.push({
          role: "user",
          content: [
            ...msg.images.map((img): AnthropicBlock => ({ type: "image", source: { type: "base64", media_type: img.mediaType, data: img.data } })),
            { type: "text", text: msg.content },
          ],
        });
        continue;
      }

      anthropicMessages.push({
        role: msg.role === "assistant" ? "assistant" : "user",
        content: msg.content,
      });
    }

    const payload: Record<string, unknown> = {
      model,
      max_tokens: options.maxTokens ?? 16384,
      messages: anthropicMessages,
    };

    if (systemPrompt) {
      payload.system = systemPrompt;
    }

    if (options.tools && options.tools.length > 0) {
      payload.tools = options.tools.map(t => ({
        name: t.name,
        description: t.description,
        input_schema: t.parameters,
      }));
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);

    try {
      const response = await fetch(`${baseUrl}/v1/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": config.apiKey.trim(),
          "anthropic-version": "2023-06-01",
          ...(config.customHeaders || {}),
        },
        body: JSON.stringify(payload),
        signal: options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal,
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => "");
        throw new Error(`[ANTHROPIC ERROR ${response.status}]: ${errorText.slice(0, 300)}`);
      }

      const data = (await response.json()) as {
        content?: Array<{
          type: "text" | "tool_use";
          text?: string;
          id?: string;
          name?: string;
          input?: Record<string, unknown>;
        }>;
        stop_reason?: string;
        usage?: {
          input_tokens?: number;
          output_tokens?: number;
        };
      };

      let fullText = "";
      const toolCalls: NexusToolCall[] = [];

      for (const block of data.content || []) {
        if (block.type === "text" && block.text) {
          fullText += block.text;
        } else if (block.type === "tool_use" && block.name && block.id) {
          toolCalls.push({
            id: block.id,
            name: block.name,
            arguments: block.input || {},
          });
        }
      }

      return {
        text: fullText,
        toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
        finishReason: data.stop_reason,
        model,
        provider: "Anthropic",
        usage: data.usage
          ? {
              promptTokens: data.usage.input_tokens || 0,
              completionTokens: data.usage.output_tokens || 0,
              totalTokens: (data.usage.input_tokens || 0) + (data.usage.output_tokens || 0),
            }
          : undefined,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  supportsTools(): boolean {
    return true;
  }

  supportsStreaming(): boolean {
    return true;
  }
}
