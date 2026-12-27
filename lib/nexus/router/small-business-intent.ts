import { isSafetyRequest } from "./safety-intent";

/**
 * Plain requests that belong to the three small-business helpers:
 *   "check my website", "why can't people find my shop on Google"  -> get_found_online
 *   "reply to this customer", "answer this enquiry"                -> customer_reply_helper
 *   "write a quote for ...", "prepare a quotation"                 -> quote_proposal_writer
 * And the four customer-facing helpers added in 0.1.31:
 *   "write a follow-up email to the customer"                     -> email_writer
 *   "write a Facebook post about our new menu"                    -> post_writer
 *   "improve the SEO of my website", "review all pages of my site" -> website_helper
 *   "how do I hire an agent in NEXUS?"                            -> nexus_help
 * And the two Business Systems helpers:
 *   "write a job post for a barista", "draft a leave policy"      -> hr_helper
 *   "check this contract before I sign", "draft a PDPA notice"    -> legal_helper
 * And the Property Agent Pack helper (only when it is in the team):
 *   "which leads are hot?", "book a site visit for Priya"         -> property_agent_assistant
 * The patterns are narrow on purpose so everyday requests ("summarise my email", "reply to my
 * Instagram comments", "send this email") keep going where they went before.
 */

export type SmallBusinessAgentKey =
  | "get_found_online"
  | "customer_reply_helper"
  | "quote_proposal_writer"
  | "email_writer"
  | "post_writer"
  | "website_helper"
  | "nexus_help"
  | "hr_helper"
  | "legal_helper"
  | "property_agent_assistant";

const WEB_PAGE = "(website|web site|web ?page|home ?page|landing page|google (business )?(listing|profile)|google maps listing)";
const CHECK_WEBSITE = new RegExp(`\\b(check|audit|review|look at|improve)\\b[^.?!]{0,20}\\b(my|our)\\b[^.?!]{0,20}\\b${WEB_PAGE}\\b`);
const WEBSITE_HEALTH = new RegExp(`\\bwhat('s| is) wrong with (my|our|the|this) ${WEB_PAGE}\\b`);
/** Visitor numbers live in an analytics app, not on the public page this helper reads. */
const SITE_NUMBERS = /\b(traffic|analytics|search console)\b/;
const SEARCH_PLACE =
  "(google maps|google(?! (drive|calendar|sheets?|docs?|mail|photos|meet|play|pay|translate|flights|scholar|analytics))|bing|chatgpt|gemini|ai chatbots?|the internet|search)";
const BUSINESS = "(business|company|shop|store|stall|cafe|restaurant|bakery|salon|clinic|studio|firm|agency|practice|website|site|page|listing|brand|services?)";
/** The business is what shows up: "my cafe does not show up on Google Maps". */
const SHOWS_UP = new RegExp(
  `\\b(show(s|ing)? up|appear(s|ing)?|com(e|es|ing) up|(be|is|are|get|gets|getting|not|never) found)\\b[^.?!]{0,60}\\b(on|in|at) ${SEARCH_PLACE}\\b`
);
/**
 * Someone else is looking: "why can't people find my shop on Google". The user looking something
 * up ("find my nearest clinic on Google Maps", "find my order on the internet") is left alone.
 */
const OTHERS_FIND = new RegExp(
  `\\b(customers?|clients?|people|anyone|no ?one|nobody|buyers?|shoppers?|they)\\b[^.?!]{0,30}\\b(find|finding|found)\\b[^.?!]{0,60}\\b(on|in|at) ${SEARCH_PLACE}\\b`
);
const FIND_ME_ONLINE = new RegExp(
  `\\b(get|be|being|getting) (found|seen|noticed) (online|on google|by customers online)\\b|\\bfind (me|us|(my|our) ${BUSINESS}) online\\b`
);
/** The thing being found must be the user's own business, not a fact to look up. */
const OWN_BUSINESS = /\b(my|our|me|us)\b/;
const WEB_LOOKUP = /\b(search|google) for\b|\bfind (a|an|the|some|out|me a|me an|me some|cheap|best)\b/;
const CODE_WORK = /\b(bug|deploy|build|code|repo|github|css|javascript|typescript|server|hosting|domain|dns)\b/;

const REPLY_VERB = "(reply|replying|respond|responding|write back|(?<!\\bthe )answer|answering)";
const CUSTOMER = "(customers?|clients?|buyers?|guests?|shoppers?|enquir(y|ies)|inquir(y|ies)|complaints?)";
/**
 * The verb must be an instruction ("answer this enquiry"), not a noun ("the answer to client
 * churn"), and the customer must be a person to write to, not a survey, a list or a phone call.
 */
const CUSTOMER_REPLY = new RegExp(
  `\\b${REPLY_VERB}\\b[^.?!:]{0,60}\\b${CUSTOMER}\\b(?!('s|s')? (surveys?|churn|lists?|data|database|records?|numbers?|count|satisfaction|calls?|phone|invitations?))`
);
/** Instagram comments and DMs belong to the Instagram Manager. */
const SOCIAL_INBOX = /\b(instagram|ig|comments?|dms?|direct messages?|facebook|tiktok)\b/;
/** Sending goes through Communication and the approval queue; a reminder is not a reply. */
const SEND_OR_REMIND = /\bsend\b|\bremind (me|us)\b/;

/** "Write a quote" is the seller speaking. "Get me a quote" is a buyer, so it is left alone. */
const QUOTE_VERB = "(write|make|prepare|draft|create|type|put together)";
const QUOTE_NOUN = "(quotes?|quotations?|proposals?)";
const QUOTE = new RegExp(`\\b${QUOTE_VERB}\\b[^.?!]{0,40}\\b${QUOTE_NOUN}\\b|^\\s*(quotes?|quotations?) for\\b`);
/** Other meanings of "quote" and "proposal". */
const NOT_A_SALES_QUOTE =
  /\b(flights?|hotels?|insurance|travel|famous|inspir\w+|motivat\w+|of the (day|week|month)|stock|share price|said|sayings?|marriage|research proposal|grant|payment proposals?|budget proposal|posts?|images?|pictures?|graphics?|captions?|instagram|linkedin|facebook|tiktok|quotation marks?|quotes? (from|by))\b/;

const WRITE_VERB = "(write|draft|compose|prepare|make|create|give me|come up with|need)";

/** A customer email or follow-up to write (not a reply to their message, and not sending one). */
const EMAIL_NOUN = "(e-?mails?|follow[- ]?ups?|payment reminders?)";
const EMAIL_WRITE = new RegExp(`\\b${WRITE_VERB}\\b[^.?!:]{0,50}\\b${EMAIL_NOUN}\\b`);
const EMAIL_FOR_CUSTOMER =
  /\b(customers?|clients?|buyers?|guests?|follow[- ]?ups?|payment reminders?|remind (him|her|them) to pay|unpaid|overdue|thank[- ]?you|booking confirmation|confirm (the|a|their|his|her) booking)\b/;
const NOT_A_CUSTOMER_EMAIL = /\b(summar\w+|inbox|unread|newsletters?|quote of the (day|week|month)|my boss|resignation|leave application|job application|cover letter)\b/;

/** A social post or caption to write (not posting it, not a blog article or a job ad). */
const POST_NOUN = "(posts?|captions?|status updates?|whatsapp status)";
const POST_WRITE = new RegExp(`\\b${WRITE_VERB}\\b[^.?!:]{0,50}\\b${POST_NOUN}\\b`);
const POST_PUBLISH = /\b(post (it|this|them|that) (to|on)|publish|schedule|upload|go live)\b/;
const NOT_A_SOCIAL_POST = /\b(blog|article|job (post|ad)|post office|forum|reddit|post[- ]?mortem|postcode|postal)\b/;

/** A wider website review with search (SEO) work, beyond the one-page Get Found Online check. */
const SEO = /\bseo\b|\bsearch engine optimi[sz]ation\b/;
const WHOLE_SITE = new RegExp(
  `\\b(all|every|each|the other|more) (the )?pages\\b[^.?!]{0,30}\\b(my|our)\\b[^.?!]{0,20}\\b${WEB_PAGE}\\b|\\b(my|our) (whole|entire|full) ${WEB_PAGE}\\b`
);
const OWN_SITE = new RegExp(`\\b(my|our)\\b[^.?!]{0,30}\\b(${WEB_PAGE}|site|shop|store|business)\\b`);

/** A question about using NEXUS itself. */
const ASKS = /^\s*(how|where|what|why|which|when|can|could|is|are|does|do|should|help)\b/;
const ABOUT_NEXUS = /\bnexus\b/;
const NEXUS_PLACE = /\bnexus (drive|avenue|road|street|way|point|building|tower|mall)\b|\b(one-north|fusionopolis|vista) nexus\b/;

/** HR paperwork for the owner's own staff: job posts, offer letters, leave policies and the like. */
const HR_DRAFT = new RegExp(
  `\\b${WRITE_VERB}\\b[^.?!:]{0,50}\\b(job (posts?|postings?|ads?|adverts?|advertisements?|descriptions?)|hiring posts?|offer letters?|(leave|staff|employee|hr|overtime|attendance|work from home) polic(y|ies)|staff handbooks?|interview questions?|onboarding (checklists?|plans?|lists?))\\b`
);
/** A reply to the owner's own staff (not a customer). */
const STAFF_REPLY = /\b(reply|respond|answer|write back)\b[^.?!:]{0,40}\b(staff|employees?|workers?|team members?)\b/;
/** Questions about employing people in Singapore. The helper never gives a number; it points to MOM. */
const HR_TOPIC =
  /\b(annual leave|sick leave|medical leave|hospitali[sz]ation leave|maternity leave|paternity leave|childcare leave|overtime pay|notice period|probation period|retrenchment|key employment terms|cpf contributions?|employment pass|s pass|work permits?)\b/;
const HR_CONTEXT = /\b(staff|employees?|workers?|hire|hiring|employer|singapore|mom|my (business|company|shop)|minimum|how (many|much|long))\b/;

/** A contract or agreement to read, or a PDPA notice to draft. */
const CONTRACT_READ = new RegExp(
  `\\b(check|review|read|look (at|over|through)|explain|go through|summari[sz]e|understand)\\b[^.?!:]{0,40}\\b(contracts?|agreements?|terms and conditions|t&cs?|tenancy agreement|lease|nda)\\b`
);
const NOT_A_BUSINESS_CONTRACT = /\b(smart contracts?|solidity|ethereum|blockchain|phone contract|mobile plan)\b/;
const PDPA = /\bpdpa\b|\bpdpc\b|\b(data protection|privacy) (notice|policy|statement)\b|\bpersonal data (notice|policy|protection)\b|\bdata protection officer\b/;

export function isHrRequest(command: string): boolean {
  const text = String(command || "").toLowerCase();
  const instruction = text.split(":")[0].slice(0, 200);
  if (/\bsend\b/.test(instruction) && !/\b(draft|write)\b/.test(instruction)) return false;
  if (HR_DRAFT.test(instruction) || STAFF_REPLY.test(instruction)) return true;
  return HR_TOPIC.test(text) && HR_CONTEXT.test(text);
}

export function isLegalRequest(command: string): boolean {
  const text = String(command || "").toLowerCase();
  if (NOT_A_BUSINESS_CONTRACT.test(text) || CODE_WORK.test(text.split(":")[0])) return false;
  return CONTRACT_READ.test(text.split(":")[0].slice(0, 200)) || PDPA.test(text);
}

const PROPERTY_LEADS = /\b(hot|warm|cold|my|our|new|property|real estate)\s+(leads?|buyers?|prospects?)\b|\b(leads?|buyers?|prospects?)\b[^.?!]{0,40}\b(hot|warm|cold|score[sd]?|due|follow[- ]?ups?)\b/;
const PROPERTY_VISIT = /\b(book|schedule|arrange|set up)\b[^.?!]{0,30}\b(site visit|viewing)\b/;
const PROPERTY_PAGE = /\breal estate automator\b/;
const PROPERTY_ADD_LEAD = /\badd\b[^.?!]{0,30}\b(as )?(a |new )?(lead|buyer)\b/;
const PROPERTY_FOLLOW_UP = /\bfollow[- ]?ups?\b[^.?!]{0,30}\b(due|today|leads?|buyers?)\b/;

/** Questions about the agent's own leads, site visits and follow-ups in Real Estate Automator. */
export function isPropertyLeadRequest(command: string): boolean {
  const text = String(command || "").toLowerCase();
  if (CODE_WORK.test(text.split(":")[0])) return false;
  const instruction = text.split(":")[0].slice(0, 200);
  return PROPERTY_PAGE.test(text) || PROPERTY_LEADS.test(instruction) || PROPERTY_VISIT.test(instruction) || PROPERTY_ADD_LEAD.test(instruction) || PROPERTY_FOLLOW_UP.test(instruction);
}

export function isEmailWriteRequest(command: string): boolean {
  const text = String(command || "").toLowerCase();
  if (NOT_A_CUSTOMER_EMAIL.test(text)) return false;
  // Only the instruction counts: pasted notes after ":" may say "send" freely.
  const instruction = text.split(":")[0].slice(0, 160);
  if (/\bsend\b/.test(instruction) && !/\bdraft/.test(instruction)) return false;
  return EMAIL_WRITE.test(instruction) && EMAIL_FOR_CUSTOMER.test(text);
}

export function isPostWriteRequest(command: string): boolean {
  const text = String(command || "").toLowerCase();
  if (NOT_A_SOCIAL_POST.test(text)) return false;
  const instruction = text.split(":")[0].slice(0, 160);
  if (POST_PUBLISH.test(instruction)) return false;
  return POST_WRITE.test(instruction);
}

export function isWebsiteReviewRequest(command: string): boolean {
  const text = String(command || "").toLowerCase();
  if (CODE_WORK.test(text) || SITE_NUMBERS.test(text)) return false;
  if (WHOLE_SITE.test(text)) return true;
  return SEO.test(text) && OWN_SITE.test(text);
}

export function isNexusHelpRequest(command: string): boolean {
  const text = String(command || "").toLowerCase().trim();
  if (text.length < 8 || text.length > 300) return false;
  return ASKS.test(text) && ABOUT_NEXUS.test(text) && !NEXUS_PLACE.test(text);
}

export function isGetFoundRequest(command: string): boolean {
  const text = String(command || "").toLowerCase();
  if (CODE_WORK.test(text)) return false;
  if (SITE_NUMBERS.test(text)) return false;
  if (CHECK_WEBSITE.test(text) || WEBSITE_HEALTH.test(text)) return true;
  if (FIND_ME_ONLINE.test(text)) return OWN_BUSINESS.test(text) || /\bget found\b/.test(text);
  return (SHOWS_UP.test(text) || OTHERS_FIND.test(text)) && OWN_BUSINESS.test(text) && !WEB_LOOKUP.test(text);
}

export function isCustomerReplyRequest(command: string): boolean {
  const text = String(command || "").toLowerCase();
  if (SOCIAL_INBOX.test(text)) return false;
  // Only the instruction counts: a pasted customer message after ":" may say "send" freely.
  const instruction = text.split(":")[0].slice(0, 160);
  if (SEND_OR_REMIND.test(instruction) && !/\bdraft/.test(instruction)) return false;
  return CUSTOMER_REPLY.test(text);
}

export function isQuoteRequest(command: string): boolean {
  const text = String(command || "").toLowerCase();
  if (NOT_A_SALES_QUOTE.test(text)) return false;
  return QUOTE.test(text);
}

/** Which small-business helper, if any, this request is for. Site safety paperwork always wins. */
export function smallBusinessAgentFor(command: string): SmallBusinessAgentKey | undefined {
  if (isSafetyRequest(command)) return undefined;
  if (isCustomerReplyRequest(command)) return "customer_reply_helper";
  // A follow-up email about a quote is an email, so this comes before the quote check.
  if (isEmailWriteRequest(command)) return "email_writer";
  if (isQuoteRequest(command)) return "quote_proposal_writer";
  if (isPostWriteRequest(command)) return "post_writer";
  // Lead, site visit and follow-up questions go to the Property Agent Assistant. Replies, emails,
  // quotes and posts are checked first, so those keep going to their own helpers. The router only
  // uses this helper when it is in the team, which needs the Property Agent Pack.
  if (isPropertyLeadRequest(command)) return "property_agent_assistant";
  if (isWebsiteReviewRequest(command)) return "website_helper";
  if (isGetFoundRequest(command)) return "get_found_online";
  if (isHrRequest(command)) return "hr_helper";
  if (isLegalRequest(command)) return "legal_helper";
  if (isNexusHelpRequest(command)) return "nexus_help";
  return undefined;
}

export const SMALL_BUSINESS_ROUTE_REASON: Record<SmallBusinessAgentKey, string> = {
  get_found_online: "this request is about customers finding your business online",
  customer_reply_helper: "this request is about replying to a customer",
  quote_proposal_writer: "this request is about a quote or proposal",
  email_writer: "this request is about writing an email to a customer",
  post_writer: "this request is about writing a social media post",
  website_helper: "this request is about reviewing your website",
  nexus_help: "this is a question about using NEXUS",
  hr_helper: "this request is about staff or hiring paperwork",
  legal_helper: "this request is about a contract or customers' personal data",
  property_agent_assistant: "this request is about your property leads, site visits or follow-ups",
};
