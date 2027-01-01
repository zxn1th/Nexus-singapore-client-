export type Assignment = "PREPARER" | "REVIEWER" | "BOTH";
export type ChecklistInput = {
  label: string;
  required: boolean;
  applicable: boolean;
  category: "OFFICIAL" | "SUPPORTING" | "OPTIONAL";
  source: string;
  checkedAt: string;
};
export type CaseSummary = {
  id: string;
  reference: string;
  applicant: string;
  owner: string;
  ownerId: string;
  revision: number;
  confirmed: boolean;
  verified: number;
  required: number;
  missing: number;
  missingItems: string[];
  profileReceived: boolean;
  followUpAt: string | null;
  followUp: string | null;
  expiredItems: string[];
  needsReview: boolean;
  ready: boolean;
  approvalPending?: boolean;
  nextAction: string;
  updatedAt: string;
};
export type CaseDocument = {
  id: string;
  version: number;
  current: boolean;
  expiresOn: string | null;
  createdAt: string;
  mime: string;
  pages: number;
  verifiedAt: string | null;
  verifiedBy: string | null;
  facts: {
    field: string;
    value: string;
    page: number;
    excerpt: string;
    method: string;
    confidence: number;
  }[];
};
export type ChecklistItem = ChecklistInput & {
  id: string;
  status: "Missing" | "Received" | "Needs review" | "Verified";
  documents: CaseDocument[];
  uploadStatus?: "PENDING" | "FAILED";
};
export type Finding = {
  id: string;
  kind: string;
  message: string;
  reason: string | null;
  resolvedAt: string | null;
  sources: { documentId: string; page: number }[];
};
export type Reminder = {
  id: string;
  status:
    | "DRAFT"
    | "APPROVED"
    | "DISPATCHING"
    | "CANCELLED"
    | "REJECTED"
    | "ACCEPTED"
    | "SENT"
    | "DELIVERED"
    | "FAILED"
    | "REVIEWED"
    | "UNKNOWN";
  retryable: boolean;
  text: string;
  createdAt: string;
  error: string | null;
  testInbox: boolean;
};
export type CaseDetail = CaseSummary & {
  profile: import("./profile").Profile | null;
  channel: "EMAIL" | "WHATSAPP";
  contact: string;
  checklistVersion: number;
  canPrepare: boolean;
  canReview: boolean;
  canApprove: boolean;
  items: ChecklistItem[];
  findings: Finding[];
  reminders: Reminder[];
  events: { id: string; at: string; actor: string; message: string }[];
  grants: {
    id: string;
    expiresAt: string;
    revoked: boolean;
    expired: boolean;
  }[];
  assignments: { userId: string; role: Assignment; name: string }[];
  packId: string | null;
  draftPackId: string | null;
  coverLetterDraft: string | null;
  canSignOff: boolean;
  signedOffAt: string | null;
  signedOffBy: string | null;
  workflow: { id: string; label: string; status: string; dueAt: string; lastError: string | null }[];

  ksk: {
    version: string;
    deadline: string | null;
    declaration: string;
    fields: import("./ksk").KskField[];
    answers: Record<string, string>;
    corrections: Record<string, string>;
    declaredAt: string | null;
  } | null;
};
export type Dashboard = {
  localAI: boolean;
  workspaceName: string;
  userId: string;
  userName: string;
  admin: boolean;
  enabled: boolean;
  local: boolean;
  kskDemo?: boolean;
  canApproveTemplate: boolean;
  kskTemplates: { version: string; label: string }[];
  storage: string;
  scanner: string;
  delivery: string;
  members: { id: string; name: string; admin: boolean }[];
  cases: CaseSummary[];
  selected: CaseDetail | null;
};
export type ActionResult = {
  ok: true;
  caseId?: string;
  link?: string;
  packId?: string;
};
export type Intake = {
  questionnaire?: boolean;
  localAI?: boolean;
  items: { id: string; label: string }[];
  expiresAt: string;
  fixtures: string[];
  local: boolean;
  ksk?: {
    revision: number;
    version: string;
    declaration: string;
    fields: (Omit<import("./ksk").KskField, "sources"> & {
      sources: Pick<import("./ksk").KskSource, "label" | "version" | "page" | "value" | "method" | "confidence">[];
    })[];
    canConfirm: boolean;
    confirmed: boolean;
    answers: Record<string, string>;
    corrections: Record<string, string>;
  };
};
