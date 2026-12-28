import { z } from "zod";

// Only these non-secret, editable values belong in a view model or model prompt.
// Existing credentials and provider IDs stay in the deployment row.
const editable = z.object({
  temperature: z.number().min(0).max(1).optional(),
  reasoningMode: z.string().trim().min(1).max(50).optional(),
  autonomousBoundary: z.enum(["draft_only", "autonomous"]).optional(),
  enableMemoryMesh: z.boolean().optional(),
  approvalMode: z.string().trim().min(1).max(50).optional(),
  preferredTone: z.string().trim().min(1).max(80).optional(),
});

export const deploymentInput = z.object({
  displayName: z.string().trim().max(100).nullish(),
  configuration: editable.strict().optional(),
}).strict();

export function storedAgentSettings(raw: string | null) {
  if (!raw) return {};
  return z.record(z.string(), z.unknown()).parse(JSON.parse(raw));
}

export function publicAgentSettings(raw: string | null) {
  if (!raw) return null;
  try {
    return editable.parse(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function agentCapabilities(raw: string | null): string[] {
  if (!raw) return [];
  try {
    return z.array(z.string()).parse(JSON.parse(raw));
  } catch {
    return [];
  }
}
