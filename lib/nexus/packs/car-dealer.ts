import type { TradePackDefinition } from "./types";

/**
 * Car Dealer Pack: car listing posts from the dealer's own records, replies to buyer enquiries,
 * and follow-ups after a test drive. It reuses the Social Post Writer, the Customer Reply Helper
 * and the Email Writer; it adds no agent, no connector and no new tool. Nothing is posted or sent:
 * every listing, reply and follow-up is a draft.
 *
 * TODO(Durga checklist): this pack states no COE, ARF, PARF, depreciation, road tax, loan or LTA
 * figure or rule. If a rule checklist is ever added, Durga writes it from the official source pages
 * and the Owner reads it once before release. Do not write rule text from memory.
 */
export const CAR_DEALER_PACK: TradePackDefinition = {
  key: "car_dealer",
  name: "Car Dealer Pack",
  oneLine:
    "For used and new car dealers: write car listing posts from your own records, reply to buyer enquiries, and follow up after a test drive.",
  jobs: [
    {
      id: "listing_post",
      title: "Write a car listing post",
      what: "A post for your own social pages from your records. Draft only: you check it and post it.",
      starter:
        "Write a Facebook post for this car: [make and model], registered [registration date], [mileage] km, [number] owners, COE until [date from your records], asking $[price]. Highlights: [highlights].",
      agentKey: "post_writer",
      routedBy: "rules",
    },
    {
      id: "enquiry_reply",
      title: "Reply to a buyer enquiry",
      what: "A short reply that answers only from your records. Anything you did not give is left as a gap.",
      starter: "Help me reply to this buyer enquiry about [make and model]. Details I can share: [details]. Their message: [paste the message]",
      agentKey: "customer_reply_helper",
      routedBy: "rules",
    },
    {
      id: "test_drive_follow_up",
      title: "Follow up after a test drive",
      what: "A follow-up message after a test drive or a showroom visit, with one clear next step.",
      starter: "Write a follow-up email to [buyer name] after their test drive of the [make and model] on [date]. Next step: [next step].",
      agentKey: "email_writer",
      routedBy: "rules",
    },
  ],
  templates: [
    {
      id: "car_details",
      title: "Car details to collect",
      body: [
        "EXAMPLE LAYOUT. Fill it from your own records and the car's papers.",
        "",
        "Car: [make and model]   Variant: [variant]",
        "Registered: [registration date]   COE until: [date from your records]",
        "Mileage: [mileage] km   Owners: [number]",
        "Asking: $[your price]",
        "Highlights: [highlight], [highlight], [highlight]",
        "Viewing and test drives: [days and times]   Contact: [your name and how to reach you]",
      ].join("\n"),
    },
    {
      id: "reply_test_drive_confirm",
      title: "Test drive confirmation",
      body:
        "Hi [name], your test drive of the [make and model] is confirmed for [date] at [time] at [showroom address]. Please bring your driving licence to show us; there is no need to send a photo of it. Let me know if the time changes.",
    },
    {
      id: "reply_after_test_drive",
      title: "Follow-up after a test drive",
      body:
        "Hi [name], thank you for test driving the [make and model] today. If you have any questions, I am happy to help. [Next step, for example: let me know by [date] if you would like to go ahead.]",
    },
    {
      id: "reply_sold",
      title: "Reply starter: car already sold",
      body:
        "Hi [name], thank you for your interest in the [make and model]. It has been sold. If you tell me what you are looking for, I will let you know when a suitable car comes in.",
    },
  ],
  checklists: [
    {
      id: "before_listing",
      title: "Before you post a car",
      items: [
        "The mileage, registration date, owners and COE date come from your records and the car's papers.",
        "The asking price is yours. NEXUS never sets one.",
        "The photos are of this car.",
        "Past accidents, major repairs and faults you know about are described truthfully. NEXUS writes only what you give it.",
        "Before you send offers by SMS, WhatsApp or a call, check the Do Not Call rules on pdpc.gov.sg.",
        "Loan or trade-in figures are left out unless you wrote them.",
      ],
    },
  ],
  agents: ["post_writer", "customer_reply_helper", "email_writer"],
  context:
    "The user is a car dealer in Singapore. They post car listings, reply to buyer enquiries, and follow up after test drives and showroom visits.",
  rules: [
    "Never set, estimate or suggest a price, depreciation, monthly instalment, loan amount, trade-in value or rebate. Use only the dealer's figures and leave a gap for any that are missing.",
    "Never state a COE, ARF, PARF, road tax, loan or LTA rule or amount as fact. If one comes up, leave a gap like [check the current rules] for the dealer.",
    "Never state mileage, owners, accident history, warranty or condition the dealer did not give, and never write that a loan or a car is guaranteed.",
    "Never confirm a test drive, a reservation or a deal the dealer did not confirm.",
    "For an offer, a price talk, a complaint or a refund, start with \"Needs your decision:\" and draft only a neutral note.",
  ],
  notIncluded: [
    "Car portal uploads",
    "Valuations, depreciation or loan calculations",
    "Plate number or car history look-ups",
    "Test drive calendars",
    "Sending anything: you post every listing and send every reply yourself",
  ],
  dataNote:
    "Buyer names and phone numbers you type are kept in NEXUS on this PC. When you ask for a post or a reply, that text goes to the AI service you chose in AI Setup so it can write the draft. Paste only what the reply needs: leave out NRIC numbers, licence numbers and financial details.",
};
