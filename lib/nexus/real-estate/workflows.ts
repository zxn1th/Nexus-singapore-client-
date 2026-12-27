/**
 * The two n8n workflows behind Real Estate Automator, described once and used twice: as the
 * read-only node diagram on the Workflows tab, and as an n8n workflow file the user can import.
 *
 * The export follows n8n's workflow file format (nodes, connections keyed by node name, settings).
 * It carries NO credentials: after importing, the user picks their own Claude, WhatsApp, Google
 * Sheets and Google Calendar credentials inside n8n and fills in the sheet, calendar and phone
 * number ids. NEXUS has not run these workflows in a live n8n. Pure data, no server imports.
 */

export type WorkflowTool = "Claude" | "n8n" | "WhatsApp Cloud API" | "Google Sheets" | "Google Calendar" | "Speech-to-text";
export type WorkflowNodeKind = "trigger" | "action" | "decision" | "ai" | "approval";

export interface WorkflowNode {
  name: string;
  kind: WorkflowNodeKind;
  tool: WorkflowTool;
  /** Plain-English explanation shown when the node is clicked. */
  detail: string;
  /** What the user must fill in inside n8n after importing. Empty when nothing. */
  setup: string;
  /** Grid position for the diagram (and, scaled, for the n8n canvas). */
  col: number;
  row: number;
  n8n: { type: string; typeVersion: number; parameters: Record<string, unknown>; alwaysOutputData?: boolean };
}
export interface WorkflowEdge {
  from: string;
  to: string;
  /** For a decision node: which answer this path is. */
  label?: "Yes" | "No";
}
export interface WorkflowDefinition {
  key: "lead_capture" | "visits_follow_ups";
  name: string;
  summary: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

const resource = (mode: "id" | "name") => ({ __rl: true, value: "", mode });
const notEmpty = (id: string, leftValue: string) => ({
  conditions: { options: { caseSensitive: true, leftValue: "", typeValidation: "loose", version: 2 }, conditions: [{ id, leftValue, rightValue: "", operator: { type: "string", operation: "notEmpty", singleValue: true } }], combinator: "and" },
  options: {},
});
const isTrue = (id: string, leftValue: string) => ({
  conditions: { options: { caseSensitive: true, leftValue: "", typeValidation: "loose", version: 2 }, conditions: [{ id, leftValue, rightValue: "", operator: { type: "boolean", operation: "true", singleValue: true } }], combinator: "and" },
  options: {},
});

const CLAUDE_MODEL = "claude-sonnet-5-5";
const claude = (system: string, user: string) => ({
  type: "n8n-nodes-base.httpRequest",
  typeVersion: 4.2,
  parameters: {
    method: "POST",
    url: "https://api.anthropic.com/v1/messages",
    authentication: "predefinedCredentialType",
    nodeCredentialType: "anthropicApi",
    sendHeaders: true,
    headerParameters: { parameters: [{ name: "anthropic-version", value: "2023-06-01" }] },
    sendBody: true,
    specifyBody: "json",
    jsonBody: `={{ JSON.stringify({ model: "${CLAUDE_MODEL}", max_tokens: 400, system: ${JSON.stringify(system)}, messages: [{ role: "user", content: ${user} }] }) }}`,
    options: {},
  },
});
const whatsappSend = () => ({
  type: "n8n-nodes-base.httpRequest",
  typeVersion: 4.2,
  parameters: {
    method: "POST",
    url: "=https://graph.facebook.com/v21.0/{{ $json.body.whatsappPhoneNumberId }}/messages",
    authentication: "predefinedCredentialType",
    nodeCredentialType: "whatsAppApi",
    sendBody: true,
    specifyBody: "json",
    jsonBody: '={{ JSON.stringify({ messaging_product: "whatsapp", to: $json.body.phone, type: "text", text: { body: $json.body.approvedText } }) }}',
    options: {},
  },
});
const waitForApproval = () => ({ type: "n8n-nodes-base.wait", typeVersion: 1.1, parameters: { resume: "webhook", httpMethod: "POST", options: {} } });
const sheet = (parameters: Record<string, unknown>) => ({ type: "n8n-nodes-base.googleSheets", typeVersion: 4.5, parameters: { resource: "sheet", documentId: resource("id"), sheetName: resource("name"), ...parameters } });

const AGENT_RULES =
  "You write one short WhatsApp message for a Singapore property agent. Ask only the question you are given. Never state or suggest a price unless it is in the listings given to you. Never state a CPF, loan, stamp duty, grant or eligibility rule. Never promise anything. No links.";

const SETUP_SHEET = "Pick your Google Sheets credential, your CRM spreadsheet and the Leads sheet.";
const SETUP_CLAUDE = "Pick your Anthropic credential. Change the model if you prefer another.";
const SETUP_WHATSAPP = "Pick your WhatsApp Business Cloud credential. The phone number id, the buyer's phone and the approved text come from the approval call. Check the Graph API version in the address.";
const SETUP_APPROVAL = "n8n gives this step a resume address. When the agent decides, call it with: approved (true or false), approvedText, phone and whatsappPhoneNumberId. Switch on header authentication for it.";
const SETUP_WEBHOOK_AUTH = " Switch on header authentication on this address so only your own tools can call it.";
const approvedCheck = (id: string) => ({ type: "n8n-nodes-base.if", typeVersion: 2.2, parameters: isTrue(id, "={{ $json.body.approved === true }}") });
const stopNode = () => ({ type: "n8n-nodes-base.noOp", typeVersion: 1, parameters: {} });

const LEAD_CAPTURE: WorkflowDefinition = {
  key: "lead_capture",
  name: "NEXUS Real Estate 1: Lead capture and WhatsApp qualifying",
  summary: "A new lead comes in, is checked for duplicates and saved. The AI drafts the next of the 6 questions, the agent approves it, and it goes out on WhatsApp. Buyer replies (typed or voice) are read and saved. Scoring is a placeholder for you to fill in.",
  nodes: [
    { name: "New lead arrives", kind: "trigger", tool: "n8n", detail: "A Facebook lead form, your website form or a WhatsApp message calls this address with the buyer's name, phone and source.", setup: "Copy this node's address into your Facebook lead form, website form or WhatsApp set-up." + SETUP_WEBHOOK_AUTH, col: 0, row: 0, n8n: { type: "n8n-nodes-base.webhook", typeVersion: 2, parameters: { httpMethod: "POST", path: "nexus-new-lead", options: {} } } },
    {
      name: "Tidy the lead",
      kind: "action",
      tool: "n8n",
      detail: "Puts the phone number in +65 form so the same person is always recognised, and keeps the name, source and consent.",
      setup: "",
      col: 1,
      row: 0,
      n8n: {
        type: "n8n-nodes-base.code",
        typeVersion: 2,
        parameters: {
          jsCode:
            "const b = $input.first().json.body || $input.first().json;\nlet digits = String(b.phone || '').replace(/\\D/g, '');\nif (digits.length === 8) digits = '65' + digits;\nreturn [{ json: { name: String(b.name || '').trim(), phone: digits ? '+' + digits : '', email: String(b.email || '').trim().toLowerCase(), source: String(b.source || 'Website'), consent: String(b.consent || 'Not recorded') } }];",
        },
      },
    },
    { name: "Find this phone in the CRM sheet", kind: "action", tool: "Google Sheets", detail: "Looks for a row with the same phone number. This is the duplicate check.", setup: SETUP_SHEET, col: 2, row: 0, n8n: { ...sheet({ operation: "read", filtersUI: { values: [{ lookupColumn: "Phone", lookupValue: "={{ $json.phone }}" }] }, options: {} }), alwaysOutputData: true } },
    { name: "Already a lead?", kind: "decision", tool: "n8n", detail: "If the phone is already in the sheet, the new source is added to that row. If not, a new lead is created.", setup: "", col: 3, row: 0, n8n: { type: "n8n-nodes-base.if", typeVersion: 2.2, parameters: notEmpty("a1f0c001-0000-4000-8000-000000000001", "={{ $json.Phone }}") } },
    { name: "Add the new source to the existing lead", kind: "action", tool: "Google Sheets", detail: "Updates the existing row so one buyer is never two leads.", setup: SETUP_SHEET, col: 4, row: 1, n8n: sheet({ operation: "appendOrUpdate", columns: { mappingMode: "defineBelow", value: { Phone: "={{ $('Tidy the lead').item.json.phone }}", Source: "={{ $json.Source }}, {{ $('Tidy the lead').item.json.source }}" }, matchingColumns: ["Phone"], schema: [] }, options: {} }) },
    { name: "Save the new lead", kind: "action", tool: "Google Sheets", detail: "Adds a row with the name, phone, source and consent.", setup: SETUP_SHEET, col: 4, row: 0, n8n: sheet({ operation: "append", columns: { mappingMode: "defineBelow", value: { Name: "={{ $('Tidy the lead').item.json.name }}", Phone: "={{ $('Tidy the lead').item.json.phone }}", Email: "={{ $('Tidy the lead').item.json.email }}", Source: "={{ $('Tidy the lead').item.json.source }}", Consent: "={{ $('Tidy the lead').item.json.consent }}" }, matchingColumns: [], schema: [] }, options: {} }) },
    { name: "Consent on record?", kind: "decision", tool: "n8n", detail: "A new lead is only messaged when the form said the buyer agreed to be contacted (consent: yes). Otherwise the workflow stops for this buyer.", setup: "Send consent as yes or no from your form.", col: 5, row: 0, n8n: { type: "n8n-nodes-base.if", typeVersion: 2.2, parameters: isTrue("a1f0c005-0000-4000-8000-000000000005", "={{ String($('Tidy the lead').item.json.consent).toLowerCase() === 'yes' }}") } },
    { name: "Did the buyer ask to stop?", kind: "decision", tool: "n8n", detail: "If the buyer's reply asked to stop, nothing more is drafted or sent to them.", setup: "", col: 5, row: 3, n8n: { type: "n8n-nodes-base.if", typeVersion: 2.2, parameters: isTrue("a1f0c006-0000-4000-8000-000000000006", "={{ $('Read the answer and score the buyer').item.json.optedOut === true }}") } },
    { name: "Stop: no message for this buyer", kind: "action", tool: "n8n", detail: "Nothing is drafted or sent for this buyer.", setup: "", col: 6, row: 3, n8n: stopNode() },
    { name: "Buyer replies on WhatsApp", kind: "trigger", tool: "WhatsApp Cloud API", detail: "WhatsApp calls this address when the buyer answers, with their text or a voice note.", setup: "Copy this node's address into your WhatsApp Business Cloud webhook settings." + SETUP_WEBHOOK_AUTH, col: 0, row: 3, n8n: { type: "n8n-nodes-base.webhook", typeVersion: 2, parameters: { httpMethod: "POST", path: "nexus-whatsapp-reply", options: {} } } },
    { name: "Is it a voice note?", kind: "decision", tool: "n8n", detail: "Voice notes go to speech-to-text first. Typed replies go straight on.", setup: "", col: 1, row: 3, n8n: { type: "n8n-nodes-base.if", typeVersion: 2.2, parameters: notEmpty("a1f0c002-0000-4000-8000-000000000002", "={{ $json.body.audioUrl }}") } },
    { name: "Turn the voice note into text", kind: "action", tool: "Speech-to-text", detail: "Sends the voice note to your speech-to-text service and gets the words back.", setup: "Type the address of the speech-to-text service you use and pick its credential.", col: 2, row: 4, n8n: { type: "n8n-nodes-base.httpRequest", typeVersion: 4.2, parameters: { method: "POST", url: "", sendBody: true, specifyBody: "json", jsonBody: "={{ JSON.stringify({ audioUrl: $json.body.audioUrl }) }}", options: {} } } },
    {
      name: "Read the answer and score the buyer",
      kind: "action",
      tool: "n8n",
      detail: "Reads the buyer's reply and checks if they asked to stop. It does not score the buyer yet: it uses a score you pass in and marks HOT at 80 and above, WARM at 50 to 79, COLD under 50. Add your own scoring here.",
      setup: "The scoring here is an example to test. Change the points to match your own rules.",
      col: 3,
      row: 3,
      n8n: {
        type: "n8n-nodes-base.code",
        typeVersion: 2,
        parameters: {
          jsCode:
            "const j = $input.first().json;\nconst text = String(j.text || (j.body && j.body.text) || '').trim();\nconst optedOut = /\\b(stop|unsubscribe|do not contact|not interested)\\b/i.test(text);\n// Example rules to test: change them to your own.\nconst score = Number(j.score || 0);\nconst band = score >= 80 ? 'HOT' : score >= 50 ? 'WARM' : 'COLD';\nreturn [{ json: { phone: String(j.phone || (j.body && j.body.from) || ''), text, optedOut, score, band } }];",
        },
      },
    },
    { name: "Save the answer and score", kind: "action", tool: "Google Sheets", detail: "Writes the answer, the score and the HOT, WARM or COLD band on the lead's row. A reply also pauses that lead's follow-ups.", setup: SETUP_SHEET, col: 4, row: 3, n8n: sheet({ operation: "appendOrUpdate", columns: { mappingMode: "defineBelow", value: { Phone: "={{ $json.phone }}", "Last reply": "={{ $json.text }}", Score: "={{ $json.score }}", Band: "={{ $json.band }}", "Opted out": "={{ $json.optedOut }}", "Follow-ups paused": "Yes" }, matchingColumns: ["Phone"], schema: [] }, options: {} }) },
    { name: "Claude drafts the next question", kind: "ai", tool: "Claude", detail: "Claude words the next unanswered question in your tone. It is told the order of the 6 questions and may not quote a price or a rule. Inside NEXUS the order is fixed by code; in this file it depends on that instruction, so check each draft.", setup: SETUP_CLAUDE, col: 6, row: 0, n8n: claude(AGENT_RULES, '"Buyer: " + $json.Name + ". Ask the next unanswered question of: budget, location, property type, timeline, purpose, payment."') },
    { name: "Wait for the agent to approve", kind: "approval", tool: "n8n", detail: "Nothing is sent until the agent approves, edits or rejects the draft. The workflow stops here and waits.", setup: SETUP_APPROVAL, col: 7, row: 0, n8n: waitForApproval() },
    { name: "Approved by the agent?", kind: "decision", tool: "n8n", detail: "Only an approved draft goes on to the send step. A rejected draft stops here.", setup: "", col: 8, row: 0, n8n: approvedCheck("a1f0c004-0000-4000-8000-000000000004") },
    { name: "Stop: draft not approved", kind: "action", tool: "n8n", detail: "The agent rejected the draft. Nothing is sent.", setup: "", col: 9, row: 1, n8n: stopNode() },
    { name: "Send on WhatsApp", kind: "action", tool: "WhatsApp Cloud API", detail: "Sends the approved message to the buyer through the WhatsApp Cloud API.", setup: SETUP_WHATSAPP, col: 9, row: 0, n8n: whatsappSend() },
  ],
  edges: [
    { from: "New lead arrives", to: "Tidy the lead" },
    { from: "Tidy the lead", to: "Find this phone in the CRM sheet" },
    { from: "Find this phone in the CRM sheet", to: "Already a lead?" },
    { from: "Already a lead?", to: "Add the new source to the existing lead", label: "Yes" },
    { from: "Already a lead?", to: "Save the new lead", label: "No" },
    { from: "Save the new lead", to: "Consent on record?" },
    { from: "Consent on record?", to: "Claude drafts the next question", label: "Yes" },
    { from: "Consent on record?", to: "Stop: no message for this buyer", label: "No" },
    { from: "Buyer replies on WhatsApp", to: "Is it a voice note?" },
    { from: "Is it a voice note?", to: "Turn the voice note into text", label: "Yes" },
    { from: "Is it a voice note?", to: "Read the answer and score the buyer", label: "No" },
    { from: "Turn the voice note into text", to: "Read the answer and score the buyer" },
    { from: "Read the answer and score the buyer", to: "Save the answer and score" },
    { from: "Save the answer and score", to: "Did the buyer ask to stop?" },
    { from: "Did the buyer ask to stop?", to: "Stop: no message for this buyer", label: "Yes" },
    { from: "Did the buyer ask to stop?", to: "Claude drafts the next question", label: "No" },
    { from: "Claude drafts the next question", to: "Wait for the agent to approve" },
    { from: "Wait for the agent to approve", to: "Approved by the agent?" },
    { from: "Approved by the agent?", to: "Send on WhatsApp", label: "Yes" },
    { from: "Approved by the agent?", to: "Stop: draft not approved", label: "No" },
  ],
};

const VISITS_FOLLOW_UPS: WorkflowDefinition = {
  key: "visits_follow_ups",
  name: "NEXUS Real Estate 2: Site visits and follow-ups",
  summary: "A booked visit goes on the calendar and the buyer gets a confirmation, after approval. Every morning, leads due a follow-up on day 0, 1, 3, 7 or 14 get a drafted message for approval, unless they replied, opted out or must not be contacted.",
  nodes: [
    { name: "Site visit booked", kind: "trigger", tool: "n8n", detail: "Called when a visit is booked for a HOT or WARM lead, with the buyer, the property, the date and time (Singapore time), the agent, and whether the buyer may be messaged (consent and optedOut).", setup: "Call this node's address from wherever you book visits." + SETUP_WEBHOOK_AUTH, col: 0, row: 0, n8n: { type: "n8n-nodes-base.webhook", typeVersion: 2, parameters: { httpMethod: "POST", path: "nexus-visit-booked", options: {} } } },
    { name: "Put the visit on the calendar", kind: "action", tool: "Google Calendar", detail: "Creates a one-hour calendar event for the agent.", setup: "Pick your Google Calendar credential and the calendar to use.", col: 1, row: 0, n8n: { type: "n8n-nodes-base.googleCalendar", typeVersion: 1.3, parameters: { resource: "event", operation: "create", calendar: resource("id"), start: "={{ $json.body.startsAt }}", end: "={{ $json.body.endsAt }}", additionalFields: { summary: "=Site visit: {{ $json.body.buyerName }}, {{ $json.body.property }}" } } } },
    { name: "May this buyer be messaged?", kind: "decision", tool: "n8n", detail: "The confirmation is only drafted when the booking says consent is yes and the buyer has not opted out. Otherwise the visit stays on the calendar and no message is made.", setup: "Send consent (true or false) and optedOut (true or false) with the booking.", col: 2, row: 0, n8n: { type: "n8n-nodes-base.if", typeVersion: 2.2, parameters: isTrue("a1f0c007-0000-4000-8000-000000000007", "={{ $('Site visit booked').item.json.body.consent === true && $('Site visit booked').item.json.body.optedOut !== true }}") } },
    { name: "Claude drafts the confirmation", kind: "ai", tool: "Claude", detail: "Claude words the visit confirmation. This workflow does not draft the reminder or the after-visit message.", setup: SETUP_CLAUDE, col: 3, row: 0, n8n: claude(AGENT_RULES, '"Confirm a site visit for " + $(\'Site visit booked\').item.json.body.buyerName + " at " + $(\'Site visit booked\').item.json.body.property + " on " + $(\'Site visit booked\').item.json.body.when + "."') },
    { name: "Wait for the agent to approve (visit)", kind: "approval", tool: "n8n", detail: "Nothing is sent until the agent approves, edits or rejects the draft.", setup: SETUP_APPROVAL, col: 4, row: 0, n8n: waitForApproval() },
    { name: "Visit message approved?", kind: "decision", tool: "n8n", detail: "Only an approved confirmation goes on to the send step. A rejected draft stops here.", setup: "", col: 5, row: 0, n8n: approvedCheck("a1f0c008-0000-4000-8000-000000000008") },
    { name: "Stop: draft not approved", kind: "action", tool: "n8n", detail: "The agent rejected the draft. Nothing is sent.", setup: "", col: 7, row: 1, n8n: stopNode() },
    { name: "Send the confirmation on WhatsApp", kind: "action", tool: "WhatsApp Cloud API", detail: "Sends the approved confirmation to the buyer.", setup: SETUP_WHATSAPP, col: 6, row: 0, n8n: whatsappSend() },
    { name: "Every morning at 9am", kind: "trigger", tool: "n8n", detail: "Starts the follow-up check once a day, Singapore time.", setup: "", col: 0, row: 2, n8n: { type: "n8n-nodes-base.scheduleTrigger", typeVersion: 1.2, parameters: { rule: { interval: [{ field: "cronExpression", expression: "0 9 * * *" }] } } } },
    { name: "Read the leads", kind: "action", tool: "Google Sheets", detail: "Reads every lead with the day its follow-ups started.", setup: SETUP_SHEET, col: 1, row: 2, n8n: sheet({ operation: "read", options: {} }) },
    {
      name: "Who is due today?",
      kind: "action",
      tool: "n8n",
      detail: "Keeps the leads whose follow-up falls today: day 0, 1, 3, 7 or 14 after the first approved message. Leads who replied are paused and skipped.",
      setup: "",
      col: 2,
      row: 2,
      n8n: {
        type: "n8n-nodes-base.code",
        typeVersion: 2,
        parameters: {
          jsCode:
            "const DAYS = [0, 1, 3, 7, 14];\nconst today = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Singapore' }));\nconst out = [];\nfor (const item of $input.all()) {\n  const j = item.json;\n  if (!j['Follow-up start'] || String(j['Follow-ups paused']).toLowerCase() === 'yes') continue;\n  const day = Math.round((today - new Date(j['Follow-up start'])) / 86400000);\n  if (!DAYS.includes(day)) continue;\n  const blocked = ['yes', 'true'].includes(String(j['Opted out']).toLowerCase()) || ['yes', 'true'].includes(String(j['Do not contact']).toLowerCase()) || String(j['Consent']).toLowerCase() !== 'yes';\n  out.push({ json: { name: j.Name, phone: j.Phone, day, blocked } });\n}\nreturn out;",
        },
      },
    },
    { name: "Opted out or do not contact?", kind: "decision", tool: "n8n", detail: "Contact check. A buyer who opted out, is marked do not contact, or has no consent on the sheet gets nothing: the workflow stops for that lead.", setup: "", col: 3, row: 2, n8n: { type: "n8n-nodes-base.if", typeVersion: 2.2, parameters: isTrue("a1f0c003-0000-4000-8000-000000000003", "={{ $json.blocked }}") } },
    { name: "Stop: no message for this buyer", kind: "action", tool: "n8n", detail: "Nothing is drafted or sent for this buyer.", setup: "", col: 4, row: 3, n8n: { type: "n8n-nodes-base.noOp", typeVersion: 1, parameters: {} } },
    { name: "Claude drafts the follow-up", kind: "ai", tool: "Claude", detail: "Claude words a short, polite follow-up for that day.", setup: SETUP_CLAUDE, col: 4, row: 2, n8n: claude(AGENT_RULES, '"Write a polite day " + $json.day + " follow-up to " + $json.name + ", who has not replied."') },
    { name: "Wait for the agent to approve (follow-up)", kind: "approval", tool: "n8n", detail: "Nothing is sent until the agent approves, edits or rejects the draft.", setup: SETUP_APPROVAL, col: 5, row: 2, n8n: waitForApproval() },
    { name: "Follow-up approved?", kind: "decision", tool: "n8n", detail: "Only an approved follow-up goes on to the send step. A rejected draft stops here.", setup: "", col: 6, row: 2, n8n: approvedCheck("a1f0c009-0000-4000-8000-000000000009") },
    { name: "Send the follow-up on WhatsApp", kind: "action", tool: "WhatsApp Cloud API", detail: "Sends the approved follow-up to the buyer.", setup: SETUP_WHATSAPP, col: 7, row: 2, n8n: whatsappSend() },
  ],
  edges: [
    { from: "Site visit booked", to: "Put the visit on the calendar" },
    { from: "Put the visit on the calendar", to: "May this buyer be messaged?" },
    { from: "May this buyer be messaged?", to: "Claude drafts the confirmation", label: "Yes" },
    { from: "May this buyer be messaged?", to: "Stop: no message for this buyer", label: "No" },
    { from: "Claude drafts the confirmation", to: "Wait for the agent to approve (visit)" },
    { from: "Wait for the agent to approve (visit)", to: "Visit message approved?" },
    { from: "Visit message approved?", to: "Send the confirmation on WhatsApp", label: "Yes" },
    { from: "Visit message approved?", to: "Stop: draft not approved", label: "No" },
    { from: "Every morning at 9am", to: "Read the leads" },
    { from: "Read the leads", to: "Who is due today?" },
    { from: "Who is due today?", to: "Opted out or do not contact?" },
    { from: "Opted out or do not contact?", to: "Stop: no message for this buyer", label: "Yes" },
    { from: "Opted out or do not contact?", to: "Claude drafts the follow-up", label: "No" },
    { from: "Claude drafts the follow-up", to: "Wait for the agent to approve (follow-up)" },
    { from: "Wait for the agent to approve (follow-up)", to: "Follow-up approved?" },
    { from: "Follow-up approved?", to: "Send the follow-up on WhatsApp", label: "Yes" },
    { from: "Follow-up approved?", to: "Stop: draft not approved", label: "No" },
  ],
};

export const WORKFLOWS: WorkflowDefinition[] = [LEAD_CAPTURE, VISITS_FOLLOW_UPS];

export function getWorkflow(key: string): WorkflowDefinition | null {
  return WORKFLOWS.find((w) => w.key === key) ?? null;
}

const nodeId = (workflowIndex: number, nodeIndex: number) => `0e5a${workflowIndex}000-0000-4000-8000-${String(nodeIndex + 1).padStart(12, "0")}`;

/** The workflow as an n8n workflow file. Inactive, and with no credentials in it. */
export function toN8nJson(workflow: WorkflowDefinition): Record<string, unknown> {
  const index = WORKFLOWS.indexOf(workflow);
  const nodes = workflow.nodes.map((n, i) => ({
    parameters: n.n8n.parameters,
    id: nodeId(index, i),
    name: n.name,
    type: n.n8n.type,
    typeVersion: n.n8n.typeVersion,
    position: [n.col * 260, n.row * 200],
    ...(n.n8n.alwaysOutputData ? { alwaysOutputData: true } : {}),
    notes: [n.detail, n.setup ? `Set up: ${n.setup}` : ""].filter(Boolean).join("\n"),
  }));
  const connections: Record<string, { main: Array<Array<{ node: string; type: "main"; index: number }>> }> = {};
  for (const e of workflow.edges) {
    const from = workflow.nodes.find((n) => n.name === e.from);
    // An IF node has two outputs: 0 is true ("Yes"), 1 is false ("No").
    const output = from?.kind === "decision" && e.label === "No" ? 1 : 0;
    const entry = (connections[e.from] ||= { main: [] });
    while (entry.main.length <= output) entry.main.push([]);
    entry.main[output].push({ node: e.to, type: "main", index: 0 });
  }
  return { name: workflow.name, nodes, connections, active: false, settings: { executionOrder: "v1", timezone: "Asia/Singapore" }, pinData: {} };
}

export function workflowFileName(workflow: WorkflowDefinition): string {
  return `nexus-real-estate-${workflow.key.replace(/_/g, "-")}.n8n.json`;
}
