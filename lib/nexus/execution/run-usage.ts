import type { UniversalLLMAdapter } from "@/lib/ai/types";
import { setTimeout as delay } from "node:timers/promises";

type Generator = Pick<UniversalLLMAdapter, "generate">;

/** One instance per worker run. Count every provider response once, including
 * tool turns, continuations and answers subsequently rejected by validation. */
export class RunUsage {
  private model?: string;
  private tokens?: number;
  private retried = false;

  track(adapter: Generator): Generator {
    return {
      generate: async (messages, options, config) => {
        this.model ??= options.model;
        // Repeat just the interrupted generation, never the surrounding tool loop.
        // Only a confirmed service-unavailable response is eligible, once per run.
        const result = await adapter.generate(messages, options, config).catch(async (err: unknown) => {
          if (this.retried || !err || typeof err !== "object" || !("status" in err) || err.status !== 503) throw err;
          this.retried = true;
          await delay(2000, undefined, { signal: options.signal });
          return adapter.generate(messages, options, config);
        });
        if (result.model) this.model = result.model;
        const total = result.usage?.totalTokens;
        if (total !== undefined && Number.isSafeInteger(total) && total >= 0) {
          this.tokens = (this.tokens ?? 0) + total;
        }
        return result;
      },
    };
  }

  fields() {
    return { model: this.model, tokenUsage: this.tokens };
  }
}
