import type { TradePackDefinition } from "./types";

/**
 * Insurance Agent Pack: emails to book a yearly policy review, replies to client messages, and a
 * thank-you with next steps after a meeting. It reuses the Email Writer and the Customer Reply
 * Helper; it adds no agent, no connector and no new tool. Nothing is sent: every email and reply
 * is a draft. The pack never gives advice: it never recommends, compares or prices a product.
 *
 * TODO(Durga checklist): this pack states no MAS, LIA, Financial Advisers Act, CPF, MediShield,
 * tax or claims rule. If a rule checklist is ever added, Durga writes it from the official source
 * pages and the Owner reads it once before release. Do not write rule text from memory.
 */
export const INSURANCE_AGENT_PACK: TradePackDefinition = {
  key: "insurance_agent",
  name: "Insurance Agent Pack",
  oneLine:
    "For insurance agents and advisers: book yearly policy reviews, reply to client messages, and send a clear thank-you after a meeting. NEXUS never gives advice or prices.",
  jobs: [
    {
      id: "review_booking",
      title: "Book a yearly policy review",
      what: "An email asking the client to pick a time for their review. Draft only: you check it and send it.",
      starter: "Write a follow-up email to [client name] to book their yearly policy review. Times I can do: [dates and times].",
      agentKey: "email_writer",
      routedBy: "rules",
    },
    {
      id: "client_reply",
      title: "Reply to a client message",
      what: "A polite reply about a renewal, a claim or a question. Advice, claims and complaints are left for your decision.",
      starter: "Help me reply to this client message about [a renewal / a claim / a question]. Their message: [paste the client's message]",
      agentKey: "customer_reply_helper",
      routedBy: "rules",
    },
    {
      id: "after_meeting",
      title: "Thank-you after a meeting",
      what: "A short thank-you with what you covered, the documents you will send and the next step, all in your words.",
      starter:
        "Write a thank-you email to [client name] after our meeting on [date]. What we covered: [topics]. Documents I will send: [documents]. Next step: [next step].",
      agentKey: "email_writer",
      routedBy: "rules",
    },
  ],
  templates: [
    {
      id: "meeting_notes",
      title: "Meeting notes",
      body: [
        "EXAMPLE LAYOUT. Write what was said in your own words. Keep health and money details out of chat.",
        "",
        "Client: [name]   Date: [date]   Where: [place or video call]",
        "What the client asked about: [topics]",
        "What I will send: [documents]",
        "What the client will send: [documents]",
        "Next meeting: [date]",
      ].join("\n"),
    },
    {
      id: "reply_review_reminder",
      title: "Yearly review reminder",
      body:
        "Hi [client name], it has been about a year since we last went through your policies. Would you like to meet for a short review? I can do [date and time] or [date and time].",
    },
    {
      id: "reply_renewal_reminder",
      title: "Renewal reminder",
      body:
        "Hi [client name], a reminder that your [policy name] is due for renewal on [date]. Please let me know if anything has changed, or if you would like to talk it through before then.",
    },
    {
      id: "reply_claim_ack",
      title: "Reply starter: client wants to make a claim",
      body:
        "Hi [client name], I am sorry to hear about [what happened]. Thank you for letting me know. I will check the next steps with [insurer name] and come back to you by [date].",
    },
  ],
  checklists: [
    {
      id: "before_send",
      title: "Before you send a message",
      items: [
        "Any advice or product suggestion in it is written by you. NEXUS never writes one.",
        "There are no premiums, sums, returns or claim outcomes you did not give.",
        "It does not promise that a claim will be paid.",
        "It carries only the personal details the client needs to see.",
        "It is signed by you. It does not read as if it comes from the insurer.",
        "If your company must approve client messages or templates, this one is approved.",
        "Check it against your company's and the regulator's rules for client messages.",
      ],
    },
  ],
  agents: ["email_writer", "customer_reply_helper"],
  context:
    "The user is an insurance agent or financial adviser representative in Singapore. They book yearly policy reviews, remind clients about renewals, and reply to client questions.",
  rules: [
    "Never recommend, compare, rank or suggest a policy, product, insurer, rider or amount of cover, and never write that the client should buy, keep, switch, lapse or cancel a policy. If the client asks what to do, start with \"Needs your decision:\" and draft only a note that the agent will discuss it with them.",
    "Never write as if the message comes from the insurer or the agent's company, and never use their slogans or claims. The message is from the agent: end it with a gap like [your name and representative details].",
    "Never state a premium, sum assured, return, bonus, payout or claim outcome the agent did not give.",
    "Never state a MAS, LIA, CPF, MediShield, tax or claims rule as fact. If one comes up, leave a gap like [check the current rules] for the agent.",
    "Never promise that a claim will be paid or how long it will take.",
    "Never ask for or repeat NRIC numbers, policy numbers, bank details or health details in a draft. Leave a gap like [policy number] instead.",
  ],
  notIncluded: [
    "Advice, product comparisons or needs analysis",
    "Premium or benefit quotes",
    "Claim forms or claim tracking",
    "Client records or policy look-ups",
    "Sending anything: you send every email and reply yourself",
  ],
  dataNote:
    "Client names and messages you type are kept in NEXUS on this PC. When you ask for an email or a reply, that text goes to the AI service you chose in AI Setup so it can write the draft. Paste only what the reply needs: leave out NRIC numbers, policy numbers, bank details and health details.",
};
