import type { AIProvider } from "@/lib/ai/types";
import { WorkflowExecutionResult, WorkflowKind, isDemoWorkflowsEnabled } from "./types";
import { executeDocumentDataWorkflow } from "./data-workflow";
import { executeTravelPlanningWorkflow } from "./travel-workflow";
import { executeContentMarketingWorkflow } from "./marketing-workflow";
import type { ToolExecutionEvent } from "@/lib/ai/tools/executor";

export * from "./types";
export * from "./data-workflow";
export * from "./travel-workflow";
export * from "./marketing-workflow";

export function detectSpecializedWorkflow(command: string): WorkflowKind | null {
  if (!isDemoWorkflowsEnabled()) return null;
  const lower = command.toLowerCase();

  // 1. Data and Document Workflow detection (Workflow A)
  // Specific to customer complaints dataset / spreadsheet analysis
  if (
    (lower.includes("complaint") || lower.includes("customer complaints")) &&
    (lower.includes("dataset") || lower.includes("analyse") || lower.includes("analyze") || lower.includes("presentation") || lower.includes("report") || lower.includes("breakdown"))
  ) {
    return "DOCUMENT_DATA";
  }

  // 2. Travel Planning Workflow detection (Workflow B)
  // Specific to Vienna & Hallstatt itinerary planning
  if (
    (lower.includes("vienna") || lower.includes("hallstatt")) &&
    (lower.includes("plan") || lower.includes("trip") || lower.includes("itinerary") || lower.includes("travel"))
  ) {
    return "TRAVEL_PLANNING";
  }

  // 3. Content & Marketing Workflow detection (Workflow C)
  // Specific to complete product launch campaign with hooks, pillars, timeline
  if (
    (lower.includes("hooks") || lower.includes("content pillars") || lower.includes("launch timeline")) &&
    (lower.includes("campaign") || lower.includes("product") || lower.includes("launch"))
  ) {
    return "CONTENT_MARKETING";
  }

  return null;
}

export async function tryExecuteSpecializedWorkflow(
  command: string,
  options?: {
    aiProvider?: Pick<AIProvider, "generate">;
    signal?: AbortSignal;
    workspaceContext?: Record<string, unknown>;
    /** Receives the workflow's real connector calls (only the travel workflow makes any) */
    onToolEvent?: (event: ToolExecutionEvent) => void;
  }
): Promise<WorkflowExecutionResult | null> {
  const kind = detectSpecializedWorkflow(command);
  if (!kind) return null;

  switch (kind) {
    case "DOCUMENT_DATA":
      return await executeDocumentDataWorkflow({ aiProvider: options?.aiProvider });
    case "TRAVEL_PLANNING":
      return await executeTravelPlanningWorkflow({ signal: options?.signal, aiProvider: options?.aiProvider, onToolEvent: options?.onToolEvent });
    case "CONTENT_MARKETING":
      return await executeContentMarketingWorkflow({ aiProvider: options?.aiProvider });
  }
}
