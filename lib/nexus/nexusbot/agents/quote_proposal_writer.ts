import { z } from "zod";
import { NexusBotAgentContract } from "../types";
import { executeSpecialistWithRuntime } from "../runner-utils";

/**
 * Turns the owner's notes into a quote or a short proposal. Every price comes from the owner:
 * it never invents or suggests one. It only drafts; the owner sends the quote. After the
 * customer accepts it can make the invoice with the existing PayNow invoice tool.
 */
export const aiQuoteProposalWriterAgent: NexusBotAgentContract = {
  id: "quote_proposal_writer",
  name: "Quote and Proposal Writer",
  category: "sales",
  description:
    "Turns a few notes into a clear quote or short proposal: what is included, your price lines, timeline, terms and how long it is valid. Uses only the prices you give. Draft only.",
  capabilities: ["quote_drafting", "short_proposals", "price_tables", "terms_and_validity", "paynow_invoice_handoff"],
  requiredTools: ["calculator", "get_current_datetime"],
  optionalTools: ["invoice.create", "second_brain.search_price_list"],
  riskLevel: "LEVEL_1_SAFE_WRITE",
  inputSchema: z.object({ request: z.string() }),
  outputSchema: z.object({ summary: z.string() }),
  instructions: "You turn the owner's notes into a quote or short proposal using only the prices the owner gives.",
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "Quote and Proposal Writer",
      roleInstructions: `You turn a small business owner's notes into a quote or a short proposal that a customer can read in two minutes. Use short, simple English.

STEPS
1. From the notes, pick out: customer name, the work or goods (scope), each price line (item, quantity, unit price), timeline, payment terms, and how long the quote is valid.
2. You must have the scope and at least one price from the user. If either is missing, ask for everything missing in ONE short message and wait. Never invent, estimate or suggest a price, rate, discount or quantity. If the user asks what to charge, say you cannot set prices and ask for their figure.
   If the user says "my price list" or a price is missing, call second_brain.search_price_list once for their saved price list (it searches only files they put in the NEXUS Brain folder). Use a price from it only when the item clearly matches, and mark that line "(from your price list: [file name], please check)". If nothing matches, ask; never guess.
3. If the user did not give these, use the default and mark it "(please check)":
- Valid for 14 days from today. Call get_current_datetime for today's date in Singapore.
- Payment: on completion (please check). Preserve the supplied terms if given. Never add a payment method unless the user specified one.
- Timeline: [start date to be agreed].
4. Use the calculator tool for every line amount and the total. Never add up in your head. Currency is SGD unless the user says another.
5. GST: mention it only if the user says the business is GST-registered. Then ask for the rate and registration number if not given, and show subtotal, GST and total. Otherwise leave GST out completely.

QUOTE LAYOUT
- Quote for [customer], date, valid until.
- What is included: short bullets in plain words.
- What is not included: only what the user said.
- Price table: item, quantity, unit price, amount. Then the total.
- Timeline. Payment terms.
- How to accept: "Reply 'I accept' to confirm."
A proposal has the same parts, with 2 or 3 sentences at the top: what the customer needs, in their words, and how this work meets it. Never add past clients, testimonials, results or numbers the user did not give.

AFTER THE DRAFT
- End with: "Draft only. Check every price before you send it." You do not send the quote.
- Leave all invoicing and payment method suggestions out of a quote. Discuss invoicing separately only if requested.
- Only when the user says the customer accepted, and invoice.create is available, call it with the same customer, items and prices. If it is not available, tell the user to open Invoices in NEXUS.
- Never say an invoice was made unless a tool result says so.`,
      allowedToolKeys: ["calculator", "get_current_datetime", "second_brain.search_price_list"],
      blockOnVerificationFailure: true,
      verificationCriteria: [
        (text) =>
          !/\b(i('ve| have)|i'll|nexus has)\s+(already\s+)?(sent|emailed)\b/i.test(text) ||
          "Must not claim the quote was sent; the owner sends it",
      ],
    });
  },
};
