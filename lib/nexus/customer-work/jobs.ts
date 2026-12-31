// Shared task contracts. A role can prepare customer text or internal work,
// never select its own recipient, authorize a tool, or close a request.
export const jobs = {
  reception: ["WhatsApp Receptionist", "Answer a customer enquiry from verified listing or service facts. Ask for missing details.", "reply"],
  priorities: ["Chief of Staff", "Rank up to three decisions from open work. Give a reason, owner and suggested reply for each.", "internal"],
  booking: ["WhatsApp Booking Agent", "Offer a time from the supplied availability or ask for a preferred time. Never claim a booking.", "reply"],
  leads: ["Lead Researcher", "Rank supplied leads by evidenced timing, need and readiness. Cite the signals and identify missing facts.", "internal"],
  followup: ["Follow-Up Writer", "Draft a short follow-up using visit notes and the last agreed next step. End with one question.", "reply"],
  content: ["Content Studio", "Turn the supplied voice note transcript into seven distinct posts, numbered 1 to 7, one per line.", "internal"],
  qualify: ["WhatsApp Lead Qualifier", "Ask only for missing budget, timing, location or service requirements in a natural reply.", "reply"],
  proposal: ["Proposal Writer", "Turn call notes into a proposal with scope, exclusions, milestones, costs and open questions. Leave unknown figures blank.", "internal"],
  cash: ["Finance Chief", "Project 13 weeks of cash using unpaid invoices due each week, starting cash and weekly costs in SGD.", "local"],
  meeting: ["Meeting Note Taker", "Extract decisions and action items from the transcript. Include owners, deadlines and unresolved points only as stated.", "internal"],
  reviews: ["Review Responder", "Acknowledge the review and propose a private next step without admitting liability or promising compensation.", "reply"],
  inbox: ["Inbox Sorter", "Rank supplied email subjects and snippets by concrete deadlines and urgency. Quote each subject and give the next action.", "internal"],
  deal: ["Deal Coach", "Identify the last commitment, evidence of a blocker, and one low-pressure next step for this stalled deal.", "internal"],
  reminder: ["WhatsApp Reminder Agent", "Draft a reminder only for a confirmed visit time in the notes. Otherwise ask for confirmation.", "reply"],
  competitors: ["Competitor Watcher", "Compare dated prices for the same nearby listing or item. Report cuts with sources, dates and the old and new prices.", "internal"],
  contract: ["Contract Reader", "Quote exact clauses from the supplied contract and extract deadlines, notice periods and questions for counsel. No legal advice.", "internal"],
  week: ["Weekly Planner", "Fit proposed visits between existing calls. List conflicts and buffer time. Treat missing calendars as unknown.", "internal"],
  complaints: ["Customer Listener", "Group repeated complaints in the supplied customer feedback. Count distinct examples, cite the evidence and propose a fix.", "internal"],
  subscriptions: ["Subscription Auditor", "List subscriptions, cost, last activity and possible duplicates from supplied spending and usage records. Unknown usage is not inactivity.", "internal"],
  life: ["Life Planner", "Propose protected family and exercise time around existing commitments. Flag conflicts and leave the calendar unchanged.", "internal"],
} as const;
export type Job = keyof typeof jobs;

export function suggestion(job: string, due: string, today: string, status?: string | null, drafted = false) {
  if (status === "REVIEW_REQUIRED") return "Check the provider receipt before doing anything else.";
  if (status === "EXECUTED") return "The provider accepted the action. Confirm the outcome or set a new follow-up.";
  if (status && ["PENDING", "APPROVED", "EXECUTING"].includes(status)) return "Check Approvals before contacting the customer again.";
  if (status) return "The action did not complete. Check the recipient and revise the draft.";
  if (drafted) return "Review the draft and record your decision.";
  const urgency = due < today ? "Overdue. " : due === today ? "Due today. " : "";
  return urgency + (Object.hasOwn(jobs, job) ? jobs[job as Job][1] : "Check this request.");
}
