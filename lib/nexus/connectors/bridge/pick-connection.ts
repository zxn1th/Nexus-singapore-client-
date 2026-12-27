/**
 * Chooses which of a workspace's connections a tool call should use when the
 * same connector is connected more than once (e.g. a personal and a brand
 * Instagram account). Tools that declare an `account` input must name the
 * account when there is more than one; other tools keep the first connection.
 */

export interface CandidateConnection {
  id: string;
  displayName: string;
  accountIdentifier: string | null;
}

function normalise(value: string): string {
  return value.trim().replace(/^@/, "").toLowerCase();
}

function labelOf(c: CandidateConnection): string {
  return c.accountIdentifier || c.displayName;
}

export function pickConnection<T extends CandidateConnection>(
  connections: T[],
  requestedAccount: unknown,
  options: { connectorName: string; requiresAccountChoice: boolean }
): T {
  if (connections.length === 0) {
    throw new Error(`No active connection found for '${options.connectorName}' in this workspace. Please connect it in Integrations.`);
  }

  const wanted = typeof requestedAccount === "string" && requestedAccount.trim() ? normalise(requestedAccount) : "";
  if (wanted) {
    const exact = connections.filter((c) =>
      [c.accountIdentifier, c.displayName].some((v) => v && normalise(v) === wanted)
    );
    const partial = exact.length
      ? exact
      : connections.filter((c) => [c.accountIdentifier, c.displayName].some((v) => v && normalise(v).includes(wanted)));
    if (partial.length === 1) return partial[0];
    throw new Error(
      `No single ${options.connectorName} account matches "${requestedAccount}". Connected accounts: ${connections.map(labelOf).join(", ")}.`
    );
  }

  if (connections.length > 1 && options.requiresAccountChoice) {
    throw new Error(
      `More than one ${options.connectorName} account is connected (${connections.map(labelOf).join(", ")}). Ask the user which account to use and pass it as "account".`
    );
  }
  return connections[0];
}
