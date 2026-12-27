import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { connectorFetch, type HttpRequestOptions } from "./http-client";

/**
 * Guards for tools that open a web address chosen by the AI or found in outside content.
 *  1. The address must be on the public internet: never this computer, the home or office network,
 *     or a cloud metadata service. Names are resolved first, and every redirect is checked again.
 *  2. An address that could be carrying private data out (a query string, a long token in the path)
 *     is flagged so the caller can ask the person to approve it.
 * Known limit: a name could change where it points between the check and the request. The check
 * still removes the easy routes (direct private addresses, redirects, names that resolve privately).
 */

const MAX_REDIRECTS = 5;
const MAX_PLAIN_PATH_LENGTH = 160;
const MAX_PLAIN_SEGMENT_LENGTH = 60;

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeUrlError";
  }
}

function ipv4ToNumber(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let n = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const v = Number(part);
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n;
}

const PRIVATE_V4: Array<[string, number]> = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3], // multicast and reserved, up to 255.255.255.255
];

function isPrivateV4(ip: string): boolean {
  const n = ipv4ToNumber(ip);
  if (n === null) return true; // not a clean dotted address: refuse
  return PRIVATE_V4.some(([base, bits]) => {
    const b = ipv4ToNumber(base) as number;
    const size = 2 ** (32 - bits);
    return n >= b && n < b + size;
  });
}

function isPrivateV6(raw: string): boolean {
  const ip = raw.toLowerCase().split("%")[0];
  if (ip === "::" || ip === "::1") return true;
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(ip);
  if (mapped) return isPrivateV4(mapped[1]);
  if (ip.startsWith("::ffff:")) return true; // hex form of a mapped IPv4 address: refuse rather than parse
  const first = parseInt(ip.split(":")[0] || "0", 16);
  if (Number.isNaN(first)) return true;
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link local
  if ((first & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (ip.startsWith("64:ff9b:")) return true; // NAT64 can reach IPv4 private ranges
  if (first === 0x2002) return true; // 6to4 wraps an IPv4 address
  if (first === 0x2001 && parseInt(ip.split(":")[1] || "0", 16) === 0) return true; // Teredo 2001:0::/32
  if (first === 0x0100) return true; // 100::/64 discard-only
  if (first === 0) return true; // ::/8 covers IPv4-compatible forms such as ::7f00:1
  return false;
}

/** True when an IP address is this computer, a private network, link-local or otherwise not public. */
export function isPrivateAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return isPrivateV4(ip);
  if (kind === 6) return isPrivateV6(ip);
  return true;
}

function hostOf(url: URL): string {
  return url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
}

/** Checks that do not need the network. Throws UnsafeUrlError with a message safe to show. */
export function parsePublicUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(String(raw || "").trim());
  } catch {
    throw new UnsafeUrlError("That is not a valid web address.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new UnsafeUrlError("Only http and https web addresses can be opened.");
  if (url.username || url.password) throw new UnsafeUrlError("Web addresses with a sign-in name or password in them can't be opened.");
  const host = hostOf(url);
  if (!host) throw new UnsafeUrlError("That is not a valid web address.");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".lan") || host.endsWith(".home.arpa")) {
    throw new UnsafeUrlError("NEXUS only opens public websites, not this computer or your home network.");
  }
  if (isIP(host) && isPrivateAddress(host)) throw new UnsafeUrlError("NEXUS only opens public websites, not this computer or your home network.");
  return url;
}

type Resolver = (host: string) => Promise<string[]>;

const systemResolver: Resolver = async (host) => (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);

/** Full check including name resolution: every address the name points to must be public. */
export async function assertPublicUrl(raw: string, resolve: Resolver = systemResolver): Promise<URL> {
  const url = parsePublicUrl(raw);
  const host = hostOf(url);
  if (isIP(host)) return url;
  let addresses: string[];
  try {
    addresses = await resolve(host);
  } catch {
    throw new UnsafeUrlError("NEXUS couldn't find that website.");
  }
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) {
    throw new UnsafeUrlError("NEXUS only opens public websites, not this computer or your home network.");
  }
  return url;
}

/**
 * Fetches a public page, following redirects by hand so each new address is checked too.
 * `resolve` is only for tests.
 */
export async function safePublicFetch(raw: string, options: HttpRequestOptions = {}, resolve: Resolver = systemResolver): Promise<Response> {
  let current = (await assertPublicUrl(raw, resolve)).toString();
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await connectorFetch(current, { ...options, redirect: "manual" });
    if (res.status < 300 || res.status >= 400 || res.status === 304) return res;
    const location = res.headers.get("location");
    if (!location) return res;
    current = (await assertPublicUrl(new URL(location, current).toString(), resolve)).toString();
  }
  throw new UnsafeUrlError("That page redirected too many times.");
}

/**
 * True when a web address could be carrying information out: it has a query string or fragment, or
 * its path is unusually long or contains a long unbroken token. Plain page addresses are not flagged.
 * An address that can't be read at all is flagged, so the caller fails safe.
 */
export function urlMayCarryData(raw: unknown): boolean {
  let url: URL;
  try {
    url = new URL(String(raw ?? "").trim());
  } catch {
    return true;
  }
  if (url.search.length > 1 || url.hash.length > 1) return true;
  if (url.username || url.password) return true;
  let path = url.pathname;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return true;
  }
  if (path.length > MAX_PLAIN_PATH_LENGTH) return true;
  if (path.split("/").some((segment) => segment.length > MAX_PLAIN_SEGMENT_LENGTH)) return true;
  // A long subdomain label can smuggle data the same way a path can.
  if (hostOf(url).split(".").some((label) => label.length > 40)) return true;
  return false;
}
