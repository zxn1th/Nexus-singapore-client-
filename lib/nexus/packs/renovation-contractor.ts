import type { TradePackDefinition } from "./types";

/**
 * Contractor and Renovation Pack: quotes by work item, progress claims with PayNow, and progress
 * updates for the client (the contractor attaches the site photos). It reuses the Quote and
 * Proposal Writer, the PayNow invoice tools (finance agent) and the Email Writer; it adds no agent,
 * no connector and no new tool. Nothing is sent: every quote, invoice and update is a draft.
 *
 * TODO(Durga checklist): this pack states no BCA, HDB, URA, town council or permit rule, and no
 * safety rule. Safety paperwork lives on the Site Safety page. Do not write rule text from memory.
 */
export const RENOVATION_CONTRACTOR_PACK: TradePackDefinition = {
  key: "renovation_contractor",
  name: "Contractor and Renovation Pack",
  oneLine:
    "For contractors and renovation firms: write quotes from your own prices, bill progress claims with PayNow, and send clients a short progress update with your site photos.",
  jobs: [
    {
      id: "quote",
      title: "Write a quote",
      what: "From your notes and your own prices, line by line. Draft only: you check and send it.",
      starter:
        "Write a quote for [client name] at [site address]. Work: [item] [quantity], [item] [quantity]. My prices: [item] $[price]. Payment stages: [stage] [percent]%.",
      agentKey: "quote_proposal_writer",
      routedBy: "rules",
    },
    {
      id: "progress_claim",
      title: "Make a progress claim invoice",
      what: "An invoice for one stage of the work, with a PayNow QR for the exact amount.",
      starter: "Make an invoice for [client name], progress claim for [stage name] at [site address], $[amount], due in [number] days",
      agentKey: "finance",
      alsoWorksWith: ["personal_finance"],
      routedBy: "ai",
      extra: { label: "Who has not paid", starter: "Who has not paid me yet?" },
    },
    {
      id: "progress_update",
      title: "Write a progress update for the client",
      what: "A short update on what was done and what is next. You attach your own site photos and send it.",
      starter:
        "Write a progress update email to [client name] about the work at [site address]. Done this week: [work done]. Next: [next work and date]. I will attach the site photos myself.",
      agentKey: "email_writer",
      routedBy: "rules",
    },
  ],
  templates: [
    {
      id: "quote_by_item",
      title: "Quote layout by work item",
      body: [
        "EXAMPLE LAYOUT. Put your own work and prices in the [gaps].",
        "",
        "Quote for [client name]   Date: [date]   Valid until: [date]",
        "Site: [address]",
        "",
        "1. [work item]   [quantity] x $[your price] = $[amount]",
        "2. [work item]   [quantity] x $[your price] = $[amount]",
        "3. [work item]   [quantity] x $[your price] = $[amount]",
        "",
        "Not included: [what is not included]",
        "Total: $[total]   (GST only if you are GST-registered)",
        "Payment stages: see the progress claim schedule",
        "To accept, reply \"I accept\".",
      ].join("\n"),
    },
    {
      id: "claim_schedule",
      title: "Progress claim schedule",
      body: [
        "EXAMPLE LAYOUT. You choose the stages and the percentages. They should add up to 100%.",
        "",
        "Claim 1: [stage name]   [percent]%   $[amount]   When: [when the stage is done]",
        "Claim 2: [stage name]   [percent]%   $[amount]   When: [when the stage is done]",
        "Claim 3: [stage name]   [percent]%   $[amount]   When: [when the stage is done]",
        "Total: 100%   $[quote total]",
      ].join("\n"),
    },
    {
      id: "variation",
      title: "Variation (extra work) note",
      body: [
        "EXAMPLE LAYOUT. Agree the extra work in writing before you start it.",
        "",
        "Variation [number] for [client name]   Site: [address]   Date: [date]",
        "What changes: [the extra or changed work]",
        "Price: $[your price]   Extra days: [number]",
        "Please reply \"OK\" to go ahead with this variation.",
      ].join("\n"),
    },
    {
      id: "photo_log",
      title: "Site photo log",
      body: [
        "EXAMPLE LAYOUT. One line per photo, so you can find it later.",
        "",
        "Date: [date]   Area: [area]   Before / during / after: [stage]   File name: [file name]",
        "Date: [date]   Area: [area]   Before / during / after: [stage]   File name: [file name]",
      ].join("\n"),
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
        "The client's name and site address are spelled right.",
      ],
    },
    {
      id: "site_photos",
      title: "Site photos for each stage",
      items: [
        "Take before photos of each area on the first day.",
        "Name each photo with the date and the area.",
        "Keep each job's photos in one folder on your PC.",
        "Attach the photos to the progress update yourself. NEXUS does not attach them.",
      ],
    },
  ],
  agents: ["quote_proposal_writer", "email_writer", "customer_reply_helper", "finance", "personal_finance"],
  context:
    "The user is a contractor or renovation firm in Singapore. Quotes are often listed by work item and paid in progress claims, and clients get progress updates with site photos.",
  rules: [
    "Never set, estimate or suggest a price, rate, quantity or payment percentage. Use only the owner's figures and ask for any that are missing.",
    "Never state a BCA, HDB, URA, town council, permit or safety rule as fact. If one comes up, leave a gap like [check the permit rules] for the owner.",
    "Never promise a completion date or a warranty the owner did not give.",
    "Never say photos are attached. You cannot attach files: write \"[attach your site photos]\" where they go.",
    "Extra or changed work is a variation: write it only with the owner's price and days, and ask the client to agree before the work starts.",
    "For a defect, delay, refund or compensation message, the draft only acknowledges and says when the owner will reply. The owner decides the rest.",
  ],
  notIncluded: [
    "Safety paperwork: risk assessments, permits to work and toolbox talks are on the Site Safety page",
    "Renovation permits, approvals or checks on which rules apply",
    "Drawings or plans",
    "Project schedules",
    "Supplier orders",
    "Attaching photos: you add them yourself",
    "Sending anything: you send every quote, invoice and update yourself",
  ],
  dataNote:
    "Client names, site addresses and phone numbers you type are kept in NEXUS on this PC. When you ask for a quote or an update, that text goes to the AI service you chose in AI Setup so it can write the draft. Your site photos stay in your own folders: NEXUS does not read them for this pack. When the quote writer looks up your price list, it searches only the files in your NEXUS Brain folder, and short matching parts of them go to that AI service too. To remove a client's invoice, delete it on the Invoices page.",
};
