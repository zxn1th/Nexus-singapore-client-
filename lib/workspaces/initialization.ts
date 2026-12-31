import { setTimeout as delay } from "node:timers/promises";

export const initializationTimeouts = { maxWait: 10_000, timeout: 15_000 };

// Only for idempotent setup operations that re-read existing rows on each
// attempt. A concurrent first load can win a unique insert (P2002).
const retryable = new Set(["P1008", "P2002", "P2024", "P2028", "P2034"]);
export async function retryInitialization<T>(initialize: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await initialize();
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
      if (attempt >= 2 || !retryable.has(code)) throw error;
      await delay(100 * 2 ** attempt + Math.floor(Math.random() * 100));
    }
  }
}
