import { AsyncLocalStorage } from "node:async_hooks";
import type { ConnectorToolDefinition } from "../connectors/core/types";

/**
 * The "from a phone" rule set. A request that arrives from the paired phone may read, ask and
 * prepare things. It may never change settings, connect or disconnect accounts, export data,
 * delete anything, or manage users or the licence: those stay on the PC. Anything that sends,
 * posts or pays still goes to the approval queue exactly as it does on the PC.
 *
 * Two layers: the request text is checked before NEXUS runs it, and while it runs every tool
 * call is checked again (deletes and account administration are refused, whatever the wording).
 */

// One store for the whole process, even if this module is bundled more than once.
const globalStore = globalThis as unknown as { __nexusPhoneOrigin?: AsyncLocalStorage<true> };
const phoneOrigin = (globalStore.__nexusPhoneOrigin ??= new AsyncLocalStorage<true>());

/** Runs `fn` marked as a request that came from the phone. */
export function runAsPhone<T>(fn: () => Promise<T>): Promise<T> {
  return phoneOrigin.run(true, fn);
}

export function isPhoneOrigin(): boolean {
  return phoneOrigin.getStore() === true;
}

export const PHONE_REFUSAL = "For safety, this can only be done on your PC, not from the phone.";

const BLOCKED_ACTION_CLASSES = new Set(["DELETE_EXTERNAL", "ACCOUNT_ADMIN"]);

/** A tool the phone may not start, even through the approval queue. */
export function phoneBlocksTool(tool: Pick<ConnectorToolDefinition, "actionClass" | "key">): boolean {
  if (BLOCKED_ACTION_CLASSES.has(tool.actionClass)) return true;
  return /(^|[._])(export|disconnect|revoke)([._]|$)/i.test(tool.key);
}

/**
 * Tools that run straight away on the PC but must wait for the owner's Approve when the request
 * came from the phone: they change money records (an invoice marked paid or cancelled).
 */
const PHONE_APPROVAL_TOOLS = new Set(["invoice.mark_paid", "invoice.cancel"]);

export function phoneNeedsApproval(tool: Pick<ConnectorToolDefinition, "key">): boolean {
  return PHONE_APPROVAL_TOOLS.has(tool.key);
}

const SUBJECT =
  "(settings?|preferences|password|passcode|account|accounts|connection|connections|connector|connectors|integration|integrations|api key|api keys|token|tokens|licen[cs]e|subscription|billing|user|users|member|members|team ?mates?|workspace|workspaces|backup|database|gmail|google|outlook|telegram|instagram|whatsapp|stripe|drive|calendar)";

const RULES: RegExp[] = [
  // delete or wipe anything
  /\b(delete|erase|wipe|purge|destroy|trash|clear out|empty)\b/i,
  /\bremove\b(?!.*\bfrom (my|the) (shopping )?list\b)/i,
  // export or take data out
  /\b(export|back ?up|dump)\b/i,
  /\bdownload (all|everything|my data|the database)\b/i,
  // connect or disconnect accounts
  new RegExp(`\\b(connect|reconnect|disconnect|unlink|link|sign (in|out)|log ?(in|out)|authori[sz]e|revoke)\\b[^.]*\\b${SUBJECT}\\b`, "i"),
  // change settings, users or the licence
  new RegExp(`\\b(change|update|edit|set|reset|turn (on|off)|switch (on|off)|enable|disable|add|invite|create|make|upgrade|downgrade|cancel|activate|deactivate|manage)\\b[^.]*\\b(settings?|preferences|password|passcode|api keys?|tokens?|licen[cs]e|subscription|billing|users?|members?|team ?mates?|admins?|workspaces?)\\b`, "i"),
  /\b(unpair|pair (a|my|another) phone)\b/i,
];

/** The refusal for a request the phone may not make, or null when it may run. */
export function phoneRefusal(text: string): string | null {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  return RULES.some((rule) => rule.test(clean)) ? PHONE_REFUSAL : null;
}
