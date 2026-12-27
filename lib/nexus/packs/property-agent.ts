import type { TradePackDefinition } from "./types";

/**
 * Property Agent Pack: listing posts from the agent's own details, replies to buyer and tenant
 * enquiries, and follow-ups after a viewing. It reuses the Social Post Writer, the Customer Reply
 * Helper and the Email Writer; it adds no agent, no connector and no new tool. Nothing is posted
 * or sent: every listing, reply and follow-up is a draft.
 *
 * TODO(Durga checklist): this pack states no CEA, HDB, URA, IRAS, stamp duty, loan or eligibility
 * rule, and no market figure. If a rule checklist is ever added, Durga writes it from the official
 * source pages and the Owner reads it once before release. Do not write rule text from memory.
 */
export const PROPERTY_AGENT_PACK: TradePackDefinition = {
  key: "property_agent",
  name: "Property Agent Pack",
  oneLine:
    "For property agents: write listing posts from your own details, reply to buyer and tenant enquiries, and follow up after a viewing.",
  jobs: [
    {
      id: "listing_post",
      title: "Write a listing post",
      what: "A post for your own social pages from the details you give. Draft only: you check it and post it.",
      starter:
        "Write a Facebook post for my listing: [property type] at [area], [bedrooms] bedrooms, [size] sqft, asking $[price]. Highlights: [highlights]. Viewings: [how to book a viewing].",
      agentKey: "post_writer",
      routedBy: "rules",
    },
    {
      id: "enquiry_reply",
      title: "Reply to a buyer or tenant enquiry",
      what: "A short, polite reply that answers only from your details. Anything you did not give is left as a gap.",
      starter: "Help me reply to this buyer enquiry about [listing]. Details I can share: [details]. Their message: [paste the message]",
      agentKey: "customer_reply_helper",
      routedBy: "rules",
    },
    {
      id: "viewing_follow_up",
      title: "Follow up after a viewing",
      what: "A follow-up message after a viewing, with one clear next step.",
      starter: "Write a follow-up email to [buyer or tenant name] after the viewing at [address] on [date]. Next step: [next step].",
      agentKey: "email_writer",
      routedBy: "rules",
    },
  ],
  templates: [
    {
      id: "listing_details",
      title: "Listing details to collect",
      body: [
        "EXAMPLE LAYOUT. Fill it from your own records and the owner's instructions.",
        "",
        "Property: [property type]   Area: [area]",
        "Size: [size] sqft   Bedrooms: [number]   Bathrooms: [number]",
        "Floor: [high / mid / low]   Tenure: [tenure from your records]",
        "Asking: $[price from the owner]",
        "Highlights: [highlight], [highlight], [highlight]",
        "Viewings: [days and times]   Contact: [your name, agency, registration number and how to reach you]",
      ].join("\n"),
    },
    {
      id: "reply_viewing_confirm",
      title: "Viewing confirmation",
      body:
        "Hi [name], your viewing of [address] is confirmed for [date] at [time]. I will meet you at [meeting point]. Please let me know if the time changes.",
    },
    {
      id: "reply_after_viewing",
      title: "Follow-up after a viewing",
      body:
        "Hi [name], thank you for viewing [address] today. If you have any questions, I am happy to help. [Next step, for example: let me know by [date] if you would like a second viewing.]",
    },
    {
      id: "reply_not_available",
      title: "Reply starter: listing no longer available",
      body:
        "Hi [name], thank you for your interest in [address]. It is no longer available. If you tell me what you are looking for, I will let you know when something suitable comes up.",
    },
  ],
  checklists: [
    {
      id: "before_listing",
      title: "Before you post a listing",
      items: [
        "The owner has agreed in writing that you can market the property.",
        "The asking price, size and details come from the owner or your own records. NEXUS never sets them.",
        "The photos are of this property.",
        "Check the post against CEA's current Practice Guidelines on Ethical Advertising (on cea.gov.sg) and your agency's own rules.",
        "The post shows your name, agency and registration number the way your agency asks.",
        "Before you send listings by SMS, WhatsApp or a call, check the Do Not Call rules on pdpc.gov.sg.",
        "The wording does not prefer or exclude anyone by race, religion or nationality.",
      ],
    },
  ],
  agents: ["post_writer", "customer_reply_helper", "email_writer", "property_agent_assistant"],
  context:
    "The user is a property agent in Singapore. They market homes for sale and rent, reply to buyer and tenant enquiries, and follow up after viewings.",
  rules: [
    "Never set, estimate or suggest a price, rent, valuation, price per square foot, rental yield or market trend. Use only the agent's figures and leave a gap for any that are missing.",
    "Never state a CEA, HDB, URA, IRAS, stamp duty, loan or eligibility rule as fact. If one comes up, leave a gap like [check the current rules] for the agent.",
    "Never write that a price, loan, sale or rental is guaranteed, and never invent features, nearby places or travel times the agent did not give.",
    "Never write wording that prefers or excludes buyers or tenants by race, religion or nationality.",
    "Never confirm a viewing time, offer or deal the agent did not confirm. For an offer, a price talk or a complaint, start with \"Needs your decision:\" and draft only a neutral note.",
  ],
  notIncluded: [
    "Property portal uploads",
    "Valuations, market reports or price advice",
    "Loan, stamp duty or eligibility checks",
    "Putting visits on Google Calendar: the visit calendar in Real Estate Automator stays in NEXUS",
    "Sending anything: you post every listing and send every reply yourself",
  ],
  dataNote:
    "Names, phone numbers and addresses you type are kept in NEXUS on this PC. When you ask for a post or a reply, that text goes to the AI service you chose in AI Setup so it can write the draft. Paste only what the reply needs: leave out NRIC numbers and financial details.",
};
