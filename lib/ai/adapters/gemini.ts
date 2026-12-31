import { validateAndNormalizeBaseUrl } from "../security";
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

class GeminiRequestError extends Error {
  readonly statusCode = 422;

  constructor(readonly status: number, readonly invalidKey: boolean) {
    super(invalidKey ? "Invalid Gemini API key." : "Gemini API HTTP " + status);
  }

  static async from(response: Response) {
    // Do not echo the upstream error, which can include sensitive input.
    const body = response.status === 400 ? await response.json().catch(() => null) : null;
    const details = (body as { error?: { details?: unknown } } | null)?.error?.details;
    const invalidKey = response.status === 401 || (Array.isArray(details) &&
      details.some((item) => item?.reason === "API_KEY_INVALID"));
    return new GeminiRequestError(response.status, invalidKey);
  }
}

const geminiResponse = z.object({
  modelVersion: z.string().optional(),
  candidates: z.array(z.object({
    content: z.object({
      parts: z.array(z.looseObject({
        text: z.string().optional(),
        thought: z.boolean().optional(),
        functionCall: z.looseObject({
          name: z.string(),
          id: z.string().optional(),
          args: z.record(z.string(), z.unknown()).optional(),
        }).optional(),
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
    return validateAndNormalizeBaseUrl(config.baseUrl || "https://generativelanguage.googleapis.com/v1beta");
  }

  async testConnection(config: AdapterConfig): Promise<ConnectionTestResult> {
    const start = Date.now();
    const model = config.defaultModel?.trim() || GEMINI_DEFAULT_MODEL;
    const failed = (status: ConnectionTestResult["status"], error: string): ConnectionTestResult => ({
      success: false,
      latencyMs: Date.now() - start,
      status,
      model,
      credentialsVerified: status === "INVALID_KEY" || status === "NOT_CONFIGURED" ? false : undefined,
      generationVerified: false,
      toolCallingVerified: false,
      error,
    });

    if (!config.apiKey?.trim()) return failed("NOT_CONFIGURED", "Gemini API key is missing.");
    try {
      const reply = await this.generate(
        [{ role: "user", content: "Reply with only the word READY." }],
        { model, maxTokens: 512, signal: AbortSignal.timeout(config.timeoutMs || 30000) },
        config
      );
      if (!reply.text.trim()) return failed("ERROR", "Gemini returned no text for the selected model.");

      return {
        success: true,
        latencyMs: Date.now() - start,
        status: "CONNECTED",
        model,
        credentialsVerified: true,
        generationVerified: true,
        toolCallingVerified: false,
        message: "Gemini accepted the key and generated text with " + model + ". Tool calling was not tested.",
      };
    } catch (err) {
      if (err instanceof GeminiRequestError) {
        if (err.invalidKey) return failed("INVALID_KEY", "Gemini rejected the API key.");
        if (err.status === 403) return failed("MISCONFIGURED", "Gemini denied access. Check your key and model permissions (HTTP 403).");
        if (err.status === 429) return failed("RATE_LIMITED", "Gemini API rate limit or quota exceeded.");
        if (err.status === 404) return failed("MISCONFIGURED", "The selected Gemini model is unavailable.");
        return failed("ERROR", err.message);
      }
      if (err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError")) {
        return failed("UNREACHABLE", "Connection timed out.");
      }
      return failed("ERROR", "Failed to reach Gemini or read its response.");
    }
  }

  async listModels(config: AdapterConfig): Promise<ModelDescriptor[]> {
    if (!config.apiKey?.trim()) throw new Error("Gemini API key is missing.");
    const response = await fetch(this.getBaseUrl(config) + "/models?pageSize=1000", {
      headers: { Accept: "application/json", "x-goog-api-key": config.apiKey.trim() },
      signal: AbortSignal.timeout(config.timeoutMs || 15000),
    });
    if (!response.ok) throw await GeminiRequestError.from(response);

    const data = await response.json() as {
      models?: Array<{
        name: string;
        displayName?: string;
        description?: string;
        inputTokenLimit?: number;
        supportedGenerationMethods?: string[];
      }>;
    };
    if (!Array.isArray(data.models)) throw new Error("Gemini returned an invalid model list.");
    return data.models
      .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
      .map((m) => ({
        id: m.name.replace(/^models\//, ""),
        displayName: m.displayName || m.name,
        contextWindow: m.inputTokenLimit,
        description: m.description,
      }));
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
    const contents: Array<{ role: "user" | "model"; parts: Array<Record<string, unknown>> }> = [];
    const callIds = new Map<string, string>();
    let systemInstruction: string | undefined;

    for (const msg of messages) {
      if (msg.role === "system") {
        systemInstruction = msg.content;
      } else if (msg.role === "tool") {
        const part = {
          functionResponse: {
            id: msg.toolCallId ? callIds.get(msg.toolCallId) : undefined,
            name: msg.name || "tool",
            response: { content: msg.content },
          },
        };
        // Return parallel results together, in the same order as their calls.
        const previous = contents.at(-1);
        if (previous?.parts[0]?.functionResponse) previous.parts.push(part);
        else contents.push({ role: "user", parts: [part] });
      } else if (msg.role === "assistant" && msg.toolCalls?.length) {
        for (const call of msg.toolCalls) {
          if (call.geminiCallId) callIds.set(call.id, call.geminiCallId);
        }
        // Gemini binds each thought signature to the original part, including
        // any text interleaved with calls. Rebuilding only the calls loses it.
        contents.push({
          role: "model",
          parts: msg.toolCalls[0].geminiParts ?? msg.toolCalls.map((call) => ({
            functionCall: { name: call.name, args: call.arguments },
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
      const response = await fetch(`${baseUrl}/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": config.apiKey.trim() },
        body: JSON.stringify(payload),
        signal: options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal,
      });

      if (!response.ok) throw await GeminiRequestError.from(response);

      const data = geminiResponse.parse(await response.json());
      const candidate = data.candidates?.[0];
      const parts = candidate?.content?.parts || [];

      let text = "";
      const toolCalls: NexusToolCall[] = [];

      for (const part of parts) {
        if (part.text && !part.thought) {
          text += part.text;
        }
        if (part.functionCall) {
          toolCalls.push({
            id: `call_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            name: part.functionCall.name,
            arguments: part.functionCall.args || {},
            geminiCallId: part.functionCall.id,
            geminiParts: toolCalls.length === 0 ? parts : undefined,
          });
        }
      }

      return {
        text,
        toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
        finishReason: candidate?.finishReason,
        model: data.modelVersion || model,
        provider: "Gemini",
        usage: data.usageMetadata ? {
          promptTokens: data.usageMetadata.promptTokenCount || 0,
          completionTokens: data.usageMetadata.candidatesTokenCount || 0,
          totalTokens: data.usageMetadata.totalTokenCount ?? ((data.usageMetadata.promptTokenCount ?? 0) + (data.usageMetadata.candidatesTokenCount ?? 0)),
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
