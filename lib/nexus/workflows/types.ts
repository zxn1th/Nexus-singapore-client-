export type WorkflowKind = "DOCUMENT_DATA" | "TRAVEL_PLANNING" | "CONTENT_MARKETING";

export interface WorkflowDeliverable {
  name: string;
  type: "markdown" | "html" | "json" | "csv" | "text";
  content: string;
  downloadUrl?: string;
  fileSize: number;
  checksum: string;
  validationStatus: "VALIDATED" | "FAILED";
}

export interface VerificationCheck {
  name: string;
  status: "PASS" | "FAIL";
  details?: string;
}

export interface WorkflowVerificationResult {
  passed: boolean;
  checks: VerificationCheck[];
  metricsCalculated?: Record<string, number | string>;
}

export interface WorkflowExecutionResult {
  status: "COMPLETED" | "FAILED";
  summary: string;
  content: string;
  artifacts: WorkflowDeliverable[];
  verification: WorkflowVerificationResult;
  sources?: Array<{ title: string; url: string }>;
  handledBy: string[];
}

/**
 * The specialized workflows return built-in sample content (a synthetic complaints
 * dataset, a fixed Vienna/Hallstatt itinerary, a campaign template), not work done
 * on the user's request. They only run when explicitly enabled for demos and tests.
 */
export function isDemoWorkflowsEnabled(): boolean {
  const flag = process.env.NEXUS_DEMO_WORKFLOWS;
  return flag === "true" || flag === "1";
}

export const DEMO_BANNER_MD = `> **DEMO OUTPUT: sample data.** This is a built-in NEXUS demonstration, not work done on your own request or data.

`;

export const DEMO_BANNER_HTML = `<div style="background:#3b2f00;color:#ffd54f;padding:10px 16px;font:600 14px system-ui,sans-serif;text-align:center">DEMO OUTPUT: sample data. This is a built-in NEXUS demonstration, not work done on your own request or data.</div>`;

export const DEMO_SUMMARY_PREFIX = "[DEMO, sample data] ";
