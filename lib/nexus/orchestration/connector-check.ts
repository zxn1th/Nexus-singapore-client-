/**
 * Decides which connectors a request needs that the workspace does not have. Kept separate from the
 * orchestration service so it can be tested without an AI router.
 */

export interface AvailableConnector {
  key: string;
  name: string;
  displayName?: string;
}

/** Router hints that always resolve to built-in public tools. */
const PUBLIC_TOOL_HINTS = [
  "public_browser",
  "public_wikipedia",
  "public_fx",
  "public_weather",
  "browser",
  "duckduckgo",
  "wikipedia",
  "fx",
  "weather",
  "flights",
  "google_flights",
  "booking_com",
  "booking",
];

/**
 * @param required connector hints from the router (keys or loose names such as "travel_prices")
 * @param available connected connectors plus every no-login connector
 */
export function findMissingConnectors(required: string[], available: AvailableConnector[]): string[] {
  const keys = available.map((c) => c.key.toLowerCase());
  // Matchable by display names and name tokens too, so "travel_prices" satisfies the
  // "flight_prices" connector named "Travel Prices (Flights, Hotels & Transport)".
  const nameTokens = new Set<string>();
  for (const c of available) {
    const label = `${c.key} ${c.name} ${c.displayName || ""}`.toLowerCase();
    for (const t of label.split(/[^a-z0-9]+/)) if (t.length >= 4) nameTokens.add(t);
  }
  return required.filter((rc) => {
    const lower = rc.toLowerCase();
    if (PUBLIC_TOOL_HINTS.some((pt) => lower === pt || lower.includes(pt))) return false;
    const norm = lower.replace(/^(google_|microsoft_)/, "");
    if (keys.some((k) => k.includes(norm) || norm.includes(k))) return false;
    const tokens = norm.split(/[^a-z0-9]+/).filter((t) => t.length >= 4);
    return !tokens.some((t) => nameTokens.has(t));
  });
}
