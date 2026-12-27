import type { LLMProviderType, UniversalLLMAdapter } from "./types";
import { OpenAIAdapter } from "./adapters/openai";
import { AnthropicAdapter } from "./adapters/anthropic";
import { OpenRouterAdapter } from "./adapters/openrouter";
import { NvidiaAdapter } from "./adapters/nvidia";
import { OllamaAdapter } from "./adapters/ollama";
import { OpenAICompatibleAdapter } from "./adapters/openai-compatible";
import { GeminiAdapter } from "./adapters/gemini";
import { DeterministicAdapter } from "./adapters/deterministic";

class UniversalProviderRegistry {
  private adapters = new Map<string, UniversalLLMAdapter>();
  private readonly deterministicAdapter = new DeterministicAdapter();

  constructor() {
    this.register(new OpenAIAdapter());
    this.register(new AnthropicAdapter());
    this.register(new OpenRouterAdapter());
    this.register(new NvidiaAdapter());
    this.register(new OllamaAdapter());
    this.register(new OpenAICompatibleAdapter());
    this.register(new GeminiAdapter());
    this.register(this.deterministicAdapter);
    // Register by string keys for flexible lookup
    this.adapters.set("DETERMINISTIC", this.deterministicAdapter);
  }

  register(adapter: UniversalLLMAdapter): void {
    this.adapters.set(adapter.type, adapter);
  }

  getAdapter(type: LLMProviderType | "DETERMINISTIC" | string): UniversalLLMAdapter {
    const adapter = this.adapters.get(type);
    if (adapter) return adapter;

    if (type === "DETERMINISTIC") {
      return this.deterministicAdapter;
    }

    if (type === ("CUSTOM" as any)) {
      return this.adapters.get("OPENAI_COMPATIBLE") || this.deterministicAdapter;
    }

    // Default resilient fallback
    return this.deterministicAdapter;
  }

  getDeterministicAdapter(): UniversalLLMAdapter {
    return this.deterministicAdapter;
  }

  hasAdapter(type: LLMProviderType | string): boolean {
    return this.adapters.has(type);
  }

  listSupportedTypes(): Array<{ type: LLMProviderType | string; name: string }> {
    const list = Array.from(this.adapters.entries()).map(([k, a]) => ({
      type: k,
      name: a.name,
    }));
    // De-duplicate by name
    const seen = new Set<string>();
    return list.filter((item) => {
      if (seen.has(item.name)) return false;
      seen.add(item.name);
      return true;
    });
  }
}

export const universalProviderRegistry = new UniversalProviderRegistry();
