import { validateAndNormalizeBaseUrl } from "../security";
import type { AIProvider, GenerateOptions, GenerateResult, GenerateStructuredOptions, GenerateStructuredResult, ModelMessage } from "../types";

export class OpenAICompatibleProvider implements AIProvider {
  name = "openai";

  constructor(
    private apiKey: string,
    private defaultModel = "gpt-4o-mini",
    private baseUrl = "https://api.openai.com/v1",
    private defaultTimeoutMs = 30000
  ) {}

  async generate(messages: ModelMessage[], options?: GenerateOptions): Promise<GenerateResult> {
    const model = options?.model || this.defaultModel;
    const timeoutMs = options?.timeoutMs || this.defaultTimeoutMs;

    const payload: Record<string, unknown> = {
      model,
      messages: messages.map(m => ({ role: m.role, content: m.content })),
      temperature: options?.temperature ?? 0.2,
      max_tokens: options?.maxTokens ?? 2048,
    };

    if (options?.responseFormat === "json") {
      payload.response_format = { type: "json_object" };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const url = `${validateAndNormalizeBaseUrl(this.baseUrl, { allowLocalhost: true })}/chat/completions`;
      const response = await fetch(url, {
        method: "POST",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: options?.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal,
      });

      if (!response.ok) {
        void response.body?.cancel();
        throw new Error(`The AI provider returned HTTP ${response.status}.`);
      }

      const data = (await response.json()) as {
        choices?: Array<{
          message?: { content?: string };
          finish_reason?: string;
        }>;
        usage?: {
          prompt_tokens?: number;
          completion_tokens?: number;
          total_tokens?: number;
        };
      };

      const choice = data.choices?.[0];
      const text = choice?.message?.content || "";

      return {
        text,
        model,
        finishReason: choice?.finish_reason,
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

  async generateStructured<T>(messages: ModelMessage[], options: GenerateStructuredOptions<T>): Promise<GenerateStructuredResult<T>> {
    const result = await this.generate(messages, {
      ...options,
      responseFormat: "json",
    });

    try {
      const cleaned = cleanJsonText(result.text);
      const parsed = JSON.parse(cleaned);
      const validated = options.schema.parse(parsed);
      return {
        data: validated,
        rawText: result.text,
        usage: result.usage,
        model: result.model,
      };
    } catch {
      // Retry once with repair prompt
      const repairMessages: ModelMessage[] = [
        ...messages,
        { role: "assistant", content: result.text },
        {
          role: "user",
          content: `Your previous response was not valid JSON conforming to the schema. Output ONLY valid, parseable JSON matching the required structure without any markdown formatting or commentary.`,
        },
      ];

      const retryResult = await this.generate(repairMessages, {
        ...options,
        responseFormat: "json",
      });

      const cleanedRetry = cleanJsonText(retryResult.text);
      const parsedRetry = JSON.parse(cleanedRetry);
      const validatedRetry = options.schema.parse(parsedRetry);

      return {
        data: validatedRetry,
        rawText: retryResult.text,
        usage: retryResult.usage,
        model: retryResult.model,
      };
    }
  }
}

function cleanJsonText(text: string): string {
  let cleaned = text.trim();
  if (cleaned.startsWith("```json")) {
    cleaned = cleaned.replace(/^```json\s*/i, "").replace(/```\s*$/, "");
  } else if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```\s*/, "").replace(/```\s*$/, "");
  }
  return cleaned.trim();
}
