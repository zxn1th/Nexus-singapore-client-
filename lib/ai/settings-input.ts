import { z } from "zod";
import { validateAndNormalizeBaseUrl } from "./security";

export const settingsInput = z.object({
  provider: z.enum(["auto", "openai", "gemini", "deterministic"]).optional(),
  model: z.string().trim().min(1).max(256).optional(),
  apiKey: z.string().trim().max(8192).refine(value => !value.startsWith("enc:v1:"), "Enter the original provider key.").optional(),
  baseUrl: z.string().trim().max(2048).transform(value => validateAndNormalizeBaseUrl(value, { allowLocalhost: true })).optional(),
  temperature: z.number().min(0).max(2).optional(),
  timeoutMs: z.number().int().min(1000).max(180000).optional(),
}).strict();
