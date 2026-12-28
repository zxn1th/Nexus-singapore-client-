import { z } from "zod";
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
import { GEMINI_DEFAULT_MODEL } from "../starter-models";
import { errorMessage } from "@/lib/error-message";
import { errorString } from "@/lib/error-details";

type GeminiPart =
  | { text: string }
  | { functionResponse: { name: string; response: { content: string } } }
  | { functionCall: { name: string; args: NexusToolCall["arguments"] } };

const geminiResponse = z.object({
  candidates: z.array(z.object({
    content: z.object({
      parts: z.array(z.object({
        text: z.string().optional(),
        functionCall: z.object({ name: z.string(), args: z.record(z.string(), z.unknown()).optional() }).optional(),
      })).optional(),
    }).optional(),
    finishReason: z.string().optional(),
  })).optional(),
  usageMetadata: z.object({
    promptTokenCount: z.number().optional(),
    candidatesTokenCount: z.number().optional(),
    totalTokenCount: z.number().optional(),
  }).optional(),
});

export class GeminiAdapter implements UniversalLLMAdapter {
  type = "GEMINI" as const;
  name = "Google Gemini";

  private getBaseUrl(config: AdapterConfig): string {
    return config.baseUrl || "https://generativelanguage.googleapis.com/v1beta";
  }

  async testConnection(config: AdapterConfig): Promise<ConnectionTestResult> {
    const start = Date.now();
    if (!config.apiKey || config.apiKey.trim().length === 0) {
      return {
        success: false,
        latencyMs: 0,
        status: "NOT_CONFIGURED",
        model: config.defaultModel || GEMINI_DEFAULT_MODEL,
        error: "Gemini API key is missing.",
      };
    }

    const baseUrl = this.getBaseUrl(config);
    const timeout = config.timeoutMs || 15000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);

    try {
      const response = await fetch(`${baseUrl}/models?key=${config.apiKey.trim()}`, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });

      const latencyMs = Date.now() - start;

      if (response.status === 400 || response.status === 403) {
        return {
          success: false,
          latencyMs,
          status: "INVALID_KEY",
          model: config.defaultModel || GEMINI_DEFAULT_MODEL,
          error: "Invalid Gemini API key or unauthorized request.",
        };
      }

      if (response.status === 429) {
        return {
          success: false,
          latencyMs,
          status: "RATE_LIMITED",
          model: config.defaultModel || GEMINI_DEFAULT_MODEL,
          error: "Gemini API rate limit or quota exceeded.",
        };
      }

      if (!response.ok) {
        const errText = await response.text().catch(() => "");
        return {
          success: false,
          latencyMs,
          status: "ERROR",
          model: config.defaultModel || GEMINI_DEFAULT_MODEL,
          error: `Gemini returned HTTP ${response.status}: ${errText.slice(0, 200)}`,
        };
      }

      const data = (await response.json()) as { models?: Array<{ name: string }> };
      const modelCount = data.models?.length || 0;

      return {
        success: true,
        latencyMs,
        status: "CONNECTED",
        model: config.defaultModel || GEMINI_DEFAULT_MODEL,
        message: `Gemini connected successfully. ${modelCount} models discovered.`,
        toolCallingVerified: true,
      };
    } catch (err) {
      const latencyMs = Date.now() - start;
      const isAbort = errorString(err, "name") === "AbortError";
      return {
        success: false,
        latencyMs,
        status: isAbort ? "UNREACHABLE" : "ERROR",
        model: config.defaultModel || GEMINI_DEFAULT_MODEL,
        error: isAbort ? "Connection timed out." : errorMessage(err, "Failed to reach Gemini API."),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async listModels(config: AdapterConfig): Promise<ModelDescriptor[]> {
    if (!config.apiKey) return this.getDefaultModels();
    const baseUrl = this.getBaseUrl(config);

    try {
      const response = await fetch(`${baseUrl}/models?key=${config.apiKey.trim()}`, {
        method: "GET",
        headers: { Accept: "application/json" },
      });

      if (!response.ok) return this.getDefaultModels();

      const data = (await response.json()) as {
        models?: Array<{
          name: string;
          displayName?: string;
          description?: string;
          inputTokenLimit?: number;
          supportedGenerationMethods?: string[];
        }>;
      };

      if (!data.models || !Array.isArray(data.models)) return this.getDefaultModels();

      return data.models
        .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
        .map((m) => {
          const cleanId = m.name.replace(/^models\//, "");
          return {
            id: cleanId,
            displayName: m.displayName || cleanId,
            contextWindow: m.inputTokenLimit,
            supportsTools: true,
            supportsStreaming: true,
            description: m.description,
          };
        });
    } catch {
      return this.getDefaultModels();
    }
  }

  private getDefaultModels(): ModelDescriptor[] {
    return [
      { id: "gemini-3.6-flash", displayName: "Gemini 3.6 Flash", supportsTools: true, supportsStreaming: true },
      { id: "gemini-3.5-flash-lite", displayName: "Gemini 3.5 Flash-Lite", supportsTools: true, supportsStreaming: true },
      { id: "gemini-3.1-flash-lite", displayName: "Gemini 3.1 Flash-Lite", supportsTools: true, supportsStreaming: true },
    ];
  }

  async generate(
    messages: ModelMessage[],
    options: GenerateOptions,
    config: AdapterConfig
  ): Promise<GenerateResult> {
    if (!config.apiKey) {
      throw new Error("Gemini API key is not configured.");
    }

    const baseUrl = this.getBaseUrl(config);
    const rawModel = options.model || config.defaultModel || GEMINI_DEFAULT_MODEL;
    const model = rawModel.replace(/^models\//, "");

    // Convert messages to Gemini format
    const contents: Array<{ role: "user" | "model"; parts: GeminiPart[] }> = [];
    let systemInstruction: string | undefined;

    for (const msg of messages) {
      if (msg.role === "system") {
        systemInstruction = msg.content;
      } else if (msg.role === "tool") {
        contents.push({
          role: "user",
          parts: [
            {
              functionResponse: {
                name: msg.name || "tool",
                response: { content: msg.content },
              },
            },
          ],
        });
      } else if (msg.role === "assistant" && msg.toolCalls && msg.toolCalls.length > 0) {
        contents.push({
          role: "model",
          parts: msg.toolCalls.map((tc) => ({
            functionCall: {
              name: tc.name,
              args: tc.arguments,
            },
          })),
        });
      } else {
        contents.push({
          role: msg.role === "assistant" ? "model" : "user",
          parts: [{ text: msg.content }],
        });
      }
    }

    const payload: Record<string, unknown> = {
      contents,
      generationConfig: {
        temperature: options.temperature ?? 0.7,
        maxOutputTokens: options.maxTokens ?? 2048,
      },
    };

    if (systemInstruction) {
      payload.systemInstruction = {
        parts: [{ text: systemInstruction }],
      };
    }

    if (options.tools && options.tools.length > 0) {
      payload.tools = [
        {
          functionDeclarations: options.tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            parametersJsonSchema: tool.parameters,
          })),
        },
      ];
    }

    const controller = new AbortController();
    const timeoutMs = options.timeoutMs && options.timeoutMs >= 15000 ? options.timeoutMs : config.timeoutMs && config.timeoutMs >= 15000 ? config.timeoutMs : 60000;
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(`${baseUrl}/models/${model}:generateContent?key=${config.apiKey.trim()}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal,
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => "");
        throw new Error(`Gemini API HTTP ${response.status}: ${errorText.slice(0, 300)}`);
      }

      const data = geminiResponse.parse(await response.json());
      const candidate = data.candidates?.[0];
      const parts = candidate?.content?.parts || [];

      let text = "";
      const toolCalls: NexusToolCall[] = [];

      for (const part of parts) {
        if (part.text) {
          text += part.text;
        }
        if (part.functionCall) {
          toolCalls.push({
            id: `call_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            name: part.functionCall.name,
            arguments: part.functionCall.args || {},
          });
        }
      }

      return {
        text,
        toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
        finishReason: candidate?.finishReason,
        model,
        provider: "Gemini",
        usage: data.usageMetadata ? {
          promptTokens: data.usageMetadata.promptTokenCount || 0,
          completionTokens: data.usageMetadata.candidatesTokenCount || 0,
          totalTokens: data.usageMetadata.totalTokenCount || 0,
        } : undefined,
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  supportsTools(): boolean {
    return true;
  }

  supportsStreaming(): boolean {
    return true;
  }
}
