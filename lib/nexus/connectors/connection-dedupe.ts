/**
 * Collapse connection rows that point at the same external account
 * (same connector + same account identifier) into one entry for display.
 *
 * Older builds created a new ConnectorConnection row on every reconnect, so a
 * workspace can hold e.g. two Google Drive rows for one account. Rows are not
 * deleted here; the UI just shows one. A CONNECTED row wins over a non-connected
 * one; otherwise the first row in input order (the API returns newest first) wins.
 * Rows without an account identifier are never merged.
 */
export interface DedupableConnection {
  id: string;
  connectorKey: string;
  accountIdentifier?: string | null;
  status?: string;
}

export function connectionAccountKey(connection: DedupableConnection): string {
  const account = (connection.accountIdentifier || "").trim().toLowerCase();
  return account ? `${connection.connectorKey}::${account}` : `id::${connection.id}`;
}

export function dedupeConnectionsByAccount<T extends DedupableConnection>(connections: T[]): T[] {
  const kept = new Map<string, T>();
  for (const connection of connections) {
    const key = connectionAccountKey(connection);
    const current = kept.get(key);
    if (!current || (current.status !== "CONNECTED" && connection.status === "CONNECTED")) {
      kept.set(key, connection);
    }
  }
  return Array.from(kept.values());
}
