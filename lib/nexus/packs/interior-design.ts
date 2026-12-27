import type { TradePackDefinition } from "./types";

/**
 * Interior Design Pack: quotes from the designer's own notes and prices, progress invoices with
 * PayNow, and replies to difficult client messages. It reuses the Quote and Proposal Writer,
 * the PayNow invoice tools (finance agent) and the Customer Reply Helper; it adds no agent.
 *
 * TODO(Durga checklist): this pack states no HDB, BCA, town council or renovation permit rule.
 * If a permit or renovation-rule checklist is ever added here, Durga writes it from the official
 * source pages and the Owner reads it once before release. Do not write rule text from memory.
 */
export const INTERIOR_DESIGN_PACK: TradePackDefinition = {
  key: "interior_design",
  name: "Interior Design Pack",
  oneLine: "For interior designers and renovation firms: write quotes from your own prices, bill progress payments with PayNow, and answer difficult client messages.",
  jobs: [
    {
      id: "quote",
      title: "Write a quote",
      what: "From your notes and your own prices, split by area. Draft only: you check and send it.",
      starter:
        "Write a quote for [client name]. Areas and work: kitchen [work], bathroom [work], carpentry [work], electrical [work]. My prices: [item] $[price]. Payment stages: [stage] [percent]%.",
      agentKey: "quote_proposal_writer",
      routedBy: "rules",
    },
    {
      id: "progress_invoice",
      title: "Make a progress invoice",
      what: "An invoice for one payment stage, with a PayNow QR for the exact amount.",
      starter: "Make an invoice for [client name], progress payment for [stage name], $[amount], due in [number] days",
      agentKey: "finance",
      alsoWorksWith: ["personal_finance"],
      routedBy: "ai",
      extra: { label: "Who has not paid", starter: "Who has not paid me yet?" },
    },
    {
      id: "client_reply",
      title: "Reply to a difficult client message",
      what: "A change request, a delay or a defect. You get a draft; refunds and defects are left for your decision.",
      starter: "Help me reply to this client message. It is about [a change request / a delay / a defect]. Their message: [paste the client's message]",
      agentKey: "customer_reply_helper",
      routedBy: "rules",
    },
  ],
  templates: [
    {
      id: "quote_by_area",
      title: "Quote layout by area",
      body: [
        "EXAMPLE LAYOUT. Put your own work and prices in the [gaps].",
        "",
        "Quote for [client name]   Date: [date]   Valid until: [date]",
        "Site: [address]",
        "",
        "KITCHEN",
        "- [work]   [quantity] x $[your price] = $[amount]",
        "BATHROOM",
        "- [work]   [quantity] x $[your price] = $[amount]",
        "CARPENTRY",
        "- [work]   [quantity] x $[your price] = $[amount]",
        "ELECTRICAL",
        "- [work]   [quantity] x $[your price] = $[amount]",
        "",
        "Not included: [what is not included]",
        "Total: $[total]   (GST only if you are GST-registered)",
        "Payment stages: see the payment schedule",
        "To accept, reply \"I accept\".",
      ].join("\n"),
    },
    {
      id: "payment_schedule",
      title: "Progress payment schedule",
      body: [
        "EXAMPLE LAYOUT. You choose the stages and the percentages. They should add up to 100%.",
        "",
        "Stage 1: [stage name]   [percent]%   $[amount]   Due: [when]",
        "Stage 2: [stage name]   [percent]%   $[amount]   Due: [when]",
        "Stage 3: [stage name]   [percent]%   $[amount]   Due: [when]",
        "Total: 100%   $[quote total]",
      ].join("\n"),
    },
    {
      id: "reply_change",
      title: "Reply starter: change request",
      body:
        "Hi [client name], thank you for letting us know you would like to change [the item]. The change is [what changes]. It adds $[amount] and [number] days. Please reply \"OK\" if you would like us to go ahead.",
    },
    {
      id: "reply_delay",
      title: "Reply starter: delay notice",
      body:
        "Hi [client name], we are sorry to tell you that [the stage] will be later than planned because [reason]. The new date is [date]. We will update you again on [date].",
    },
    {
      id: "reply_defect",
      title: "Reply starter: defect complaint",
      body:
        "Hi [client name], thank you for telling us about [the defect]. We are sorry for the trouble. [Your name] will look into it and come back to you by [date].",
    },
  ],
  checklists: [
    {
      id: "before_quote",
      title: "Before you send a quote",
      items: [
        "Every price is yours. NEXUS never sets one.",
        "The validity date is right.",
        "What is not included is written down.",
        "The payment stages are yours and add up to 100%.",
        "GST is shown only if you are GST-registered.",
        "The client's name and address are spelled right.",
      ],
    },
  ],
  agents: ["quote_proposal_writer", "customer_reply_helper", "finance", "personal_finance"],
  context:
    "The user runs an interior design or renovation business in Singapore. Quotes are often split by area (for example kitchen, bathroom, carpentry, electrical) and paid in progress stages.",
  rules: [
    "Never set, estimate or suggest a price, rate, quantity or payment percentage. Use only the owner's figures and ask for any that are missing.",
    "When the notes name areas such as kitchen, bathroom, carpentry or electrical, group the price lines under those areas.",
    "Never state an HDB, BCA, town council or permit rule as fact. If one comes up, leave a gap like [check the permit rules] for the owner.",
    "Never promise a completion date or a warranty the owner did not give.",
    "For a defect, delay, refund or compensation message, the draft only acknowledges and says when the owner will reply. The owner decides the rest.",
  ],
  notIncluded: [
    "Quote revisions with history",
    "Drawings or 3D",
    "Project schedules",
    "Supplier orders",
    "Sending anything: you send every quote, invoice and reply yourself",
  ],
  dataNote:
    "Client names, addresses and phone numbers you type are kept in NEXUS on this PC. When you ask for a quote or a reply, that text goes to the AI service you chose in AI Setup so it can write the draft. When the quote writer looks up your price list, it searches only the files in your NEXUS Brain folder, and short matching parts of them go to that AI service too. To remove a client's invoice, delete it on the Invoices page.",
};
