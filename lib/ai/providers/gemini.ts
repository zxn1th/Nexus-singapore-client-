import type { AIProvider, GenerateOptions, GenerateResult, GenerateStructuredOptions, GenerateStructuredResult, ModelMessage } from "../types";

export class GeminiProvider implements AIProvider {
  name = "gemini";

  constructor(
    private apiKey: string,
    private defaultModel = "gemini-2.5-flash",
    private defaultTimeoutMs = 30000
  ) {}

  async generate(messages: ModelMessage[], options?: GenerateOptions): Promise<GenerateResult> {
    const model = options?.model || this.defaultModel;
    const timeoutMs = options?.timeoutMs || this.defaultTimeoutMs;

    // Convert messages to Gemini contents format
    let systemInstruction: string | undefined;
    const contents: Array<{ role: string; parts: Array<{ text: string }> }> = [];

    for (const msg of messages) {
      if (msg.role === "system") {
        systemInstruction = systemInstruction ? `${systemInstruction}\n\n${msg.content}` : msg.content;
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
        temperature: options?.temperature ?? 0.2,
        maxOutputTokens: options?.maxTokens ?? 2048,
        responseMimeType: options?.responseFormat === "json" ? "application/json" : "text/plain",
      },
    };

    if (systemInstruction) {
      payload.systemInstruction = {
        parts: [{ text: systemInstruction }],
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": this.apiKey.trim() },
        body: JSON.stringify(payload),
        signal: options?.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal,
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => "");
        throw new Error(`[GEMINI API ERROR] HTTP ${response.status}: ${errorText.slice(0, 300)}`);
      }

      const data = (await response.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
          finishReason?: string;
        }>;
        usageMetadata?: {
          promptTokenCount?: number;
          candidatesTokenCount?: number;
          totalTokenCount?: number;
        };
      };

      const candidate = data.candidates?.[0];
      const text = candidate?.content?.parts?.[0]?.text || "";

      return {
        text,
        model,
        finishReason: candidate?.finishReason,
        usage: data.usageMetadata
          ? {
              promptTokens: data.usageMetadata.promptTokenCount || 0,
              completionTokens: data.usageMetadata.candidatesTokenCount || 0,
              totalTokens: data.usageMetadata.totalTokenCount || 0,
            }
          : undefined,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async generateStructured<T>(messages: ModelMessage[], options: GenerateStructuredOptions<T>): Promise<GenerateStructuredResult<T>> {
    // Attempt 1: Standard structured generation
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
      // Retry once with explicit format repair instruction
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
