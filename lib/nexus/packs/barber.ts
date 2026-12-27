import type { TradePackDefinition } from "./types";

/**
 * Barber Pack: social posts for the shop's own offers and news, replies to booking requests, and
 * a message to bring back regulars who have not visited for a while. It reuses the Social Post
 * Writer, the Customer Reply Helper and the Email Writer; it adds no agent, no connector, no
 * booking system and no new tool. Nothing is posted or sent: every post and message is a draft.
 *
 * TODO(Durga checklist): this pack states no licence, hygiene or health rule, and no product
 * claim. If a rule checklist is ever added, Durga writes it from the official source pages and the
 * Owner reads it once before release. Do not write rule text from memory.
 */
export const BARBER_PACK: TradePackDefinition = {
  key: "barber",
  name: "Barber Pack",
  oneLine:
    "For barbers and hair salons: write posts about your offers and news, reply to booking requests, and invite regulars back when they have not visited for a while.",
  jobs: [
    {
      id: "shop_post",
      title: "Write a post for your shop",
      what: "A post about your offer, new service or opening hours. Draft only: you check it and post it.",
      starter: "Write an Instagram post for my barbershop: [offer or news], [dates]. How to book: [how to book].",
      agentKey: "post_writer",
      routedBy: "rules",
    },
    {
      id: "booking_reply",
      title: "Reply to a booking request",
      what: "A short reply that offers only the free slots you give. NEXUS does not book anything.",
      starter: "Help me reply to this customer asking for a booking. My free slots: [day and time], [day and time]. Their message: [paste the customer's message]",
      agentKey: "customer_reply_helper",
      routedBy: "rules",
    },
    {
      id: "win_back",
      title: "Invite a regular back",
      what: "A friendly message for a customer you have not seen for a while. You send it by email or WhatsApp yourself.",
      starter: "Write a follow-up email to [customer name], a regular who has not visited since [month]. Offer: [your offer, or none]. How to book: [how to book].",
      agentKey: "email_writer",
      routedBy: "rules",
    },
  ],
  templates: [
    {
      id: "price_board",
      title: "Price board",
      body: [
        "EXAMPLE LAYOUT. Put your own services and prices in the [gaps].",
        "",
        "[Shop name]   Open: [days and hours]",
        "[service]   $[your price]",
        "[service]   $[your price]",
        "[service]   $[your price]",
        "Book: [how to book]",
      ].join("\n"),
    },
    {
      id: "reply_booking_confirm",
      title: "Booking confirmation",
      body:
        "Hi [name], you are booked for [service] on [day] at [time] with [barber name]. See you at [shop address]. If you cannot make it, please tell us by [time].",
    },
    {
      id: "reply_fully_booked",
      title: "Reply starter: fully booked",
      body:
        "Hi [name], sorry, we are fully booked at that time. We have [day and time] or [day and time] free. Would one of those work for you?",
    },
    {
      id: "reply_late_policy",
      title: "Late and no-show note",
      body:
        "Hi [name], a small note from [shop name]: if you are more than [number] minutes late, we may need to move your booking. [Your own no-show rule, if you have one.] Thank you for understanding.",
    },
  ],
  checklists: [
    {
      id: "before_post",
      title: "Before you post an offer",
      items: [
        "The price and the offer dates are yours. NEXUS never sets them.",
        "The photos are of your own work, and the customer agreed to be shown.",
        "There are no health claims or promised results, such as a product stopping hair loss or regrowing hair.",
        "Any \"was\" price is a price you really charged, and the offer's end date and conditions are written down.",
        "Before you send offers by SMS or WhatsApp, check the Do Not Call rules on pdpc.gov.sg.",
        "The booking details are right.",
      ],
    },
  ],
  agents: ["post_writer", "customer_reply_helper", "email_writer"],
  context:
    "The user runs a barbershop or hair salon in Singapore. They post offers and news, reply to booking requests, and invite regular customers back.",
  rules: [
    "Never set, estimate or suggest a price, discount or offer. Use only the shop's figures and leave a gap for any that are missing.",
    "Never confirm a booking slot the shop did not list as free, and never say a booking was made.",
    "Never write health or medical claims or promise a result for a haircut, a treatment or a product, such as stopping hair loss, regrowing hair or treating a scalp condition.",
    "Never write a \"was\" price, an end date or a \"limited\" claim the shop did not give.",
    "Never invent reviews, awards, ratings or customer numbers.",
    "For a complaint or a refund, start with \"Needs your decision:\" and draft only a neutral note.",
  ],
  notIncluded: [
    "Booking calendars or queue systems",
    "Payments or deposits",
    "Stock of hair products",
    "Sending anything: you publish every post and send every message yourself",
  ],
  dataNote:
    "Customer names and messages you type are kept in NEXUS on this PC. When you ask for a post or a reply, that text goes to the AI service you chose in AI Setup so it can write the draft. Customers' photos stay in your own folders: NEXUS does not read them for this pack.",
};
