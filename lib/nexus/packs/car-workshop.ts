import type { TradePackDefinition } from "./types";

/**
 * Car Workshop Pack: repair quotes from the workshop's own parts and labour prices, invoices with
 * PayNow, and service reminders. It reuses the Quote and Proposal Writer, the PayNow invoice tools
 * (finance agent) and the Email Writer; it adds no agent, no connector and no new tool. Nothing is
 * sent: every quote, invoice and reminder is a draft.
 *
 * TODO(Durga checklist): this pack states no LTA, inspection, road tax, COE or insurance rule. If a
 * rule checklist is ever added, Durga writes it from the official source pages and the Owner reads
 * it once before release. Do not write rule text from memory.
 */
export const CAR_WORKSHOP_PACK: TradePackDefinition = {
  key: "car_workshop",
  name: "Car Workshop Pack",
  oneLine:
    "For car workshops: write repair quotes from your own parts and labour prices, make invoices with PayNow, and remind customers when their next service is due.",
  jobs: [
    {
      id: "repair_quote",
      title: "Write a repair quote",
      what: "Parts and labour from your own prices. Draft only: you check it and send it.",
      starter:
        "Write a quote for [customer name], car [plate number] [make and model]. Work: [job] [quantity]. My prices: parts [part] $[price], labour [hours] hours at $[rate] per hour.",
      agentKey: "quote_proposal_writer",
      routedBy: "rules",
    },
    {
      id: "invoice",
      title: "Make an invoice",
      what: "An invoice for the work done, with a PayNow QR for the exact amount.",
      starter: "Make an invoice for [customer name], car [plate number], [work done], $[amount], due in [number] days",
      agentKey: "finance",
      alsoWorksWith: ["personal_finance"],
      routedBy: "ai",
      extra: { label: "Who has not paid", starter: "Who has not paid me yet?" },
    },
    {
      id: "service_reminder",
      title: "Write a service reminder",
      what: "A short reminder that the next service is due, with how to book.",
      starter:
        "Write a service reminder email to [customer name] for car [plate number]. Last service: [date]. Next service due: [date or mileage]. How to book: [how to book].",
      agentKey: "email_writer",
      routedBy: "rules",
    },
  ],
  templates: [
    {
      id: "repair_quote",
      title: "Repair quote layout",
      body: [
        "EXAMPLE LAYOUT. Put your own parts, labour and prices in the [gaps].",
        "",
        "Quote for [customer name]   Date: [date]   Valid until: [date]",
        "Car: [plate number]   [make and model]   Mileage: [mileage] km",
        "",
        "PARTS",
        "- [part]   [quantity] x $[your price] = $[amount]",
        "LABOUR",
        "- [job]   [hours] hours x $[your rate] = $[amount]",
        "",
        "Total: $[total]   (GST only if you are GST-registered)",
        "To go ahead, reply \"OK\".",
      ].join("\n"),
    },
    {
      id: "job_card",
      title: "Job card",
      body: [
        "EXAMPLE LAYOUT. One card per car visit.",
        "",
        "Date in: [date]   Car: [plate number]   [make and model]   Mileage: [mileage] km",
        "Customer: [name]   Contact: [how to reach them]",
        "What the customer reported: [problem in their words]",
        "What we found: [your findings]",
        "Work done: [work]   Parts used: [parts]",
        "Ready on: [date]",
      ].join("\n"),
    },
    {
      id: "reply_extra_work",
      title: "Extra work found: ask before you do it",
      body:
        "Hi [customer name], while working on your car [plate number] we found [the problem]. Fixing it costs $[your price] and adds [time]. Please reply \"OK\" if you would like us to go ahead. We will not do it without your OK.",
    },
    {
      id: "reply_car_ready",
      title: "Car ready for collection",
      body:
        "Hi [customer name], your car [plate number] is ready for collection at [workshop address]. We are open [opening hours]. The total is $[amount].",
    },
  ],
  checklists: [
    {
      id: "before_work",
      title: "Before you start the work",
      items: [
        "The customer has agreed to the quote in writing.",
        "Every price and labour rate is yours. NEXUS never sets one.",
        "Extra work is done only after the customer says OK.",
        "Old parts are kept or returned the way you agreed with the customer.",
        "GST is shown only if you are GST-registered.",
      ],
    },
  ],
  agents: ["quote_proposal_writer", "email_writer", "customer_reply_helper", "finance", "personal_finance"],
  context:
    "The user runs a car workshop in Singapore. Quotes list parts and labour, customers are reminded when a service is due, and extra work needs the customer's OK first.",
  rules: [
    "Never set, estimate or suggest a price, labour rate, number of hours or part. Use only the workshop's figures and ask for any that are missing.",
    "Never diagnose a fault as certain. Describe only what the workshop wrote in its notes.",
    "Never state an LTA, inspection, road tax, COE or insurance rule as fact. If one comes up, leave a gap like [check the current rules] for the owner.",
    "Never promise a ready date or a warranty the workshop did not give.",
    "For extra work, write it only with the workshop's price and ask the customer to agree before the work starts. For a complaint, refund or damage claim, start with \"Needs your decision:\" and draft only a neutral note.",
  ],
  notIncluded: [
    "Booking calendars",
    "Parts ordering or stock",
    "Insurance claims",
    "Car history or plate number look-ups",
    "Sending anything: you send every quote, invoice and reminder yourself",
  ],
  dataNote:
    "Customer names, phone numbers and plate numbers you type are kept in NEXUS on this PC. When you ask for a quote or a reminder, that text goes to the AI service you chose in AI Setup so it can write the draft. When the quote writer looks up your price list, it searches only the files in your NEXUS Brain folder, and short matching parts of them go to that AI service too. To remove a customer's invoice, delete it on the Invoices page.",
};
