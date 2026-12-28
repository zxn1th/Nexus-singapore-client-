import { z } from "zod";

const providerToolCall = z.object({
  id: z.string().nullish(),
  function: z.object({ name: z.string().nullish(), arguments: z.unknown() }).nullish(),
});

export const chatCompletion = z.object({
  choices: z.array(z.object({
    message: z.object({
      content: z.string().nullish(),
      reasoning_content: z.string().nullish(),
      tool_calls: z.array(providerToolCall).nullish(),
    }).nullish(),
    finish_reason: z.string().optional(),
  })).optional(),
  model: z.string().optional(),
  usage: z.object({
    prompt_tokens: z.number().optional(),
    completion_tokens: z.number().optional(),
    total_tokens: z.number().optional(),
  }).nullish(),
});

export const ollamaChat = z.object({
  message: z.object({
    content: z.string().nullish(),
    tool_calls: z.array(providerToolCall).nullish(),
  }).nullish(),
  model: z.string().optional(),
  done: z.boolean().optional(),
  done_reason: z.string().optional(),
  prompt_eval_count: z.number().optional(),
  eval_count: z.number().optional(),
});

/** OpenAI-style providers send arguments as JSON text. Some local providers send an object. */
export function toolArguments(value: unknown): Record<string, unknown> {
  try {
    const args: unknown = typeof value === "string" ? JSON.parse(value) : value;
    return typeof args === "object" && args !== null && !Array.isArray(args)
      ? args as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
}
