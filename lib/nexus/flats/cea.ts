import { connectorFetch } from "../connectors/core/http-client";

/**
 * CEA Public Register check: is this person a registered property salesperson, with which agency,
 * and until when. Reads the Council for Estate Agencies dataset on data.gov.sg (open data).
 */

const RESOURCE = "d_07c63be0f37e6e59c07a4ddc2fd87fcb"; // CEA salespersons information
const BASE = "https://data.gov.sg/api/action/datastore_search";
const MAX_RESULTS = 8;

export interface CeaSalesperson {
  name: string;
  registrationNo: string;
  registeredFrom: string | null;
  registeredUntil: string | null;
  agency: string;
  agencyLicenceNo: string;
  /** Registration end date is today or later. */
  current: boolean;
}

let fetchImpl: typeof connectorFetch = connectorFetch;
export function setCeaFetchForTests(fn: typeof connectorFetch | null): void {
  fetchImpl = fn || connectorFetch;
}

function clean(text: unknown): string {
  return String(text || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

/** Looks a salesperson up by name or registration number (e.g. R012345A). */
export async function checkAgent(nameOrRegNo: string, now = new Date()): Promise<{ query: string; matches: CeaSalesperson[]; source: string }> {
  const query = clean(nameOrRegNo);
  if (query.length < 3) throw new Error("Give the agent's name or CEA registration number, e.g. R012345A.");
  const isRegNo = /^R\d{6}[A-Z]$/i.test(query);
  const url = new URL(BASE);
  url.searchParams.set("resource_id", RESOURCE);
  url.searchParams.set("limit", String(MAX_RESULTS));
  if (isRegNo) url.searchParams.set("filters", JSON.stringify({ registration_no: query.toUpperCase() }));
  else url.searchParams.set("q", query);
  const res = await fetchImpl(url.toString(), { method: "GET", headers: { Accept: "application/json" }, timeoutMs: 20000, maxRetries: 1 });
  const body = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    result?: { records?: { salesperson_name?: string; registration_no?: string; registration_start_date?: string; registration_end_date?: string; estate_agent_name?: string; estate_agent_license_no?: string }[] };
  };
  if (!res.ok || !body?.success) throw new Error("The CEA register could not be read right now. Try again in a minute.");
  const today = now.toISOString().slice(0, 10);
  const matches: CeaSalesperson[] = (body.result?.records || []).map((r) => {
    const until = r.registration_end_date ? String(r.registration_end_date).slice(0, 10) : null;
    return {
      name: String(r.salesperson_name || ""),
      registrationNo: String(r.registration_no || ""),
      registeredFrom: r.registration_start_date ? String(r.registration_start_date).slice(0, 10) : null,
      registeredUntil: until,
      agency: String(r.estate_agent_name || ""),
      agencyLicenceNo: String(r.estate_agent_license_no || ""),
      current: Boolean(until && until >= today),
    };
  });
  return { query, matches, source: "CEA Public Register via data.gov.sg" };
}
