/**
 * A trade pack is plain data: what the pack is for, its ready-made jobs (each opens the chat
 * with a starter sentence), copyable layouts, checklists, and extra rules added to the named
 * agents' instructions while the pack is on. Packs add no new paywall: they are part of the plan.
 */

/** A ready-made job. The button opens the NEXUS chat with `starter` typed in for the user to finish. */
export interface PackJob {
  id: string;
  title: string;
  /** One plain line on what the job does. */
  what: string;
  /** Typed into the chat box. Gaps in [square brackets] are for the user to fill. */
  starter: string;
  /** The agent that does this job. */
  agentKey: string;
  /** Other agents that can do it when `agentKey` is not in the team. */
  alsoWorksWith?: string[];
  /**
   * "rules": the fixed router rules send the starter to `agentKey` (checked by the tests).
   * "ai": the AI router picks the agent, as for any other request of this kind.
   */
  routedBy: "rules" | "ai";
  /** A second, smaller button on the same job. */
  extra?: { label: string; starter: string };
}

/** A layout the user can copy. Always an example layout with gaps, never real customers or prices. */
export interface PackTemplate {
  id: string;
  title: string;
  body: string;
}

export interface PackChecklist {
  id: string;
  title: string;
  items: string[];
}

export interface TradePackDefinition {
  key: string;
  name: string;
  /** Who the pack is for and what it does, in one line. */
  oneLine: string;
  jobs: PackJob[];
  templates: PackTemplate[];
  checklists: PackChecklist[];
  /** Agents whose instructions get `rules` while the pack is on. */
  agents: string[];
  /** One line telling the agent who the user is. */
  context: string;
  /** "Must not" lines added to those agents' instructions while the pack is on. */
  rules: string[];
  /** Plain lines shown on the page: what this pack does not do. */
  notIncluded: string[];
  /** Shown on the page: where personal data in this pack goes. */
  dataNote: string;
}
