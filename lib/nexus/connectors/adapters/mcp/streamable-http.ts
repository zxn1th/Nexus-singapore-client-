import { lookup } from "node:dns";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { isPrivateAddress, parsePublicUrl, urlMayCarryData } from "../../core/safe-url";

const CURRENT_VERSION = "2026-07-28";
const LEGACY_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
const TIMEOUT_MS = 15_000;
const MAX_BODY_BYTES = 256 * 1024;

type JsonObject = Record<string, unknown>;

export function jsonObject(value: unknown): JsonObject | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : undefined;
}

export class McpError extends Error {
  constructor(message: string, readonly code = "MCP_ERROR", readonly status?: number, readonly rpcCode?: number) {
    super(message);
    this.name = "McpError";
  }
}

export function mcpEndpoint(value: unknown): URL {
  if (typeof value !== "string" || value.length > 300 || urlMayCarryData(value)) {
    throw new McpError("Enter an MCP endpoint URL without credentials, query parameters, or a fragment.");
  }
  try {
    const url = new URL(value);
    if (url.search || url.hash || url.href.includes("?") || url.href.includes("#")) {
      throw new Error("Unexpected URL component");
    }
    // An operator can opt in to one exact server bound to a loopback literal.
    if (
      url.protocol === "http:" &&
      (url.hostname === "127.0.0.1" || url.hostname === "[::1]") &&
      url.href === process.env.NEXUS_MCP_LOCAL_ENDPOINT
    ) return url;
    if (url.protocol === "https:") return parsePublicUrl(url.href);
  } catch {
    throw new McpError("Enter a public HTTPS MCP endpoint or the server’s configured local MCP endpoint.");
  }
  throw new McpError("Enter a public HTTPS MCP endpoint or the server’s configured local MCP endpoint.");
}

const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { all: true, order: "verbatim" }, (error, addresses) => {
    if (error) return callback(error, "", 0);
    if (addresses.length === 0 || addresses.some(({ address }) => isPrivateAddress(address))) {
      return callback(new Error("MCP hostname did not resolve to public addresses only."), "", 0);
    }
    // This callback supplies the verified addresses to the socket, with no second lookup.
    if (options.all) return callback(null, addresses);
    const first = addresses[0];
    callback(null, first.address, first.family);
  });
};

function parseJson(text: string): JsonObject {
  try {
    const value = jsonObject(JSON.parse(text));
    if (value) return value;
  } catch {
    // A server may send secrets in its response. Keep provider error bodies out of surfaced errors.
  }
  throw new McpError("The MCP server returned invalid JSON.");
}

async function readResponse(response: IncomingMessage, id: number | undefined): Promise<JsonObject | undefined> {
  const contentType = response.headers["content-type"]?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json" && contentType !== "text/event-stream") return undefined;

  response.setEncoding("utf8");
  let bytes = 0;
  let buffer = "";
  for await (const chunk of response as AsyncIterable<string>) {
    bytes += Buffer.byteLength(chunk);
    if (bytes > MAX_BODY_BYTES) throw new McpError("The MCP server response exceeded 256 KiB.");
    buffer += chunk;
    if (contentType !== "text/event-stream") continue;

    let delimiter = /\r\n\r\n|\r\n\n|\n\r\n|\n\n|\r\r/.exec(buffer);
    while (delimiter) {
      const data = buffer.slice(0, delimiter.index).split(/\r\n|\r|\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).replace(/^ /, "")).join("\n");
      buffer = buffer.slice(delimiter.index + delimiter[0].length);
      if (data) {
        const message = parseJson(data);
        if (message.id === id && (Object.hasOwn(message, "result") || Object.hasOwn(message, "error"))) return message;
      }
      delimiter = /\r\n\r\n|\r\n\n|\n\r\n|\n\n|\r\r/.exec(buffer);
    }
  }
  if (contentType === "application/json" && buffer) return parseJson(buffer);
  return undefined;
}

function statusError(status: number, rpcCode?: number) {
  if (status === 401) return new McpError("The MCP server needs a valid access token.", "AUTH_EXPIRED", status);
  if (status === 429) return new McpError("The MCP server is rate limiting requests. Try again later.", "RATE_LIMITED", status);
  return new McpError(`The MCP server returned HTTP ${status}.`, "MCP_HTTP_ERROR", status, rpcCode);
}

class StreamableMcpClient {
  private readonly deadline = AbortSignal.timeout(TIMEOUT_MS);
  private nextId = 0;
  private sessionId?: string;
  private protocolVersion = CURRENT_VERSION;

  constructor(private readonly endpoint: URL, private readonly token?: string) {}

  private async request(method: string, params: JsonObject = {}): Promise<{
    result?: JsonObject;
    responseSessionId?: string;
  }> {
    const modern = this.protocolVersion === CURRENT_VERSION;
    const notification = method === "notifications/initialized";
    const close = method === "close-session";
    const id = notification || close ? undefined : ++this.nextId;

    const headers: Record<string, string | number> = {
      accept: "application/json, text/event-stream",
    };
    if (this.token) headers.authorization = `Bearer ${this.token}`;
    if (this.sessionId) headers["mcp-session-id"] = this.sessionId;
    if (method !== "initialize") headers["mcp-protocol-version"] = this.protocolVersion;
    if (modern) {
      headers["mcp-method"] = method;
      if (method === "tools/call" && typeof params.name === "string") headers["mcp-name"] = params.name;
      params = {
        ...params,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": this.protocolVersion,
          "io.modelcontextprotocol/clientCapabilities": {},
          "io.modelcontextprotocol/clientInfo": { name: "NEXUS", version: "1" },
        },
      };
    }

    const body = close ? undefined : JSON.stringify({ jsonrpc: "2.0", id, method, params });
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      headers["content-length"] = Buffer.byteLength(body);
    }
    const send = this.endpoint.protocol === "https:" ? httpsRequest : httpRequest;
    const lookupHost = this.endpoint.protocol === "https:" && !isIP(this.endpoint.hostname.replace(/^\[|\]$/g, ""))
      ? publicLookup : undefined;
    const signal = close
      ? AbortSignal.any([this.deadline, AbortSignal.timeout(1_000)])
      : this.deadline;

    try {
      const response = await new Promise<IncomingMessage>((resolve, reject) => {
        const req = send(this.endpoint, {
          method: close ? "DELETE" : "POST",
          headers,
          lookup: lookupHost,
          signal,
          agent: false,
        }, resolve);
        req.on("error", reject);
        req.end(body);
      });
      try {
        const status = response.statusCode ?? 502;
        // Node's HTTP client does not follow redirects. Fail without reading redirect or auth bodies.
        if (status !== 400 && (status < 200 || status >= 300) && status !== 404) throw statusError(status);
        if (id === undefined && status >= 200 && status < 300) return {};
        let payload: JsonObject | undefined;
        try {
          payload = await readResponse(response, id);
        } catch (error) {
          if (status !== 400) throw error;
        }
        const rpcCode = jsonObject(payload?.error)?.code;
        if (status < 200 || status >= 300) throw statusError(status, typeof rpcCode === "number" ? rpcCode : undefined);
        if (payload?.jsonrpc !== "2.0" || payload.id !== id) {
          throw new McpError("The MCP endpoint did not return a matching JSON-RPC response.");
        }
        if (typeof rpcCode === "number") {
          throw new McpError("The MCP server declined the request.", "MCP_RPC_ERROR", status, rpcCode);
        }
        const result = jsonObject(payload.result);
        if (!result) throw new McpError("The MCP server did not return a result.");
        const sessionId = response.headers["mcp-session-id"];
        return {
          result,
          responseSessionId: typeof sessionId === "string" && /^[!-~]{1,512}$/.test(sessionId) ? sessionId : undefined,
        };
      } finally {
        response.destroy();
      }
    } catch (error) {
      if (signal.aborted) throw new McpError("The MCP server did not respond in time.", "MCP_TIMEOUT");
      if (error instanceof McpError) throw error;
      throw new McpError("Could not reach the MCP server. Check its endpoint and try again.", "MCP_UNREACHABLE");
    }
  }

  async open(): Promise<void> {
    // Probe read-only. Never retry a tool call across versions or following a network failure.
    try {
      const { result } = await this.request("server/discover");
      if (!jsonObject(jsonObject(result?.capabilities)?.tools)) {
        throw new McpError("This MCP server does not advertise tool support.");
      }
      return;
    } catch (error) {
      if (!(error instanceof McpError) ||
        (error.status !== 400 && error.rpcCode !== -32601 && error.rpcCode !== -32600)) throw error;
    }

    this.protocolVersion = LEGACY_VERSIONS[0];
    const { result, responseSessionId } = await this.request("initialize", {
      protocolVersion: this.protocolVersion,
      capabilities: {},
      clientInfo: { name: "NEXUS", version: "1" },
    });
    if (typeof result?.protocolVersion !== "string" || !LEGACY_VERSIONS.includes(result.protocolVersion)) {
      throw new McpError("This MCP server requires an unsupported protocol version.");
    }
    this.protocolVersion = result.protocolVersion;
    this.sessionId = responseSessionId;
    if (!jsonObject(jsonObject(result.capabilities)?.tools)) {
      throw new McpError("This MCP server does not advertise tool support.");
    }
    await this.request("notifications/initialized");
  }

  async invoke(method: "tools/list" | "tools/call", params: JsonObject = {}): Promise<JsonObject> {
    const { result } = await this.request(method, params);
    if (!result) throw new McpError("The MCP server did not return a result.");
    return result;
  }

  async close(): Promise<void> {
    if (!this.sessionId) return;
    // Legacy servers may decline session cleanup. The original tool outcome still applies.
    await this.request("close-session").catch(() => {});
  }
}

export async function withMcpClient<T>(
  endpoint: URL,
  token: unknown,
  operation: (client: Pick<StreamableMcpClient, "invoke">) => Promise<T>,
): Promise<T> {
  if (token !== undefined && (typeof token !== "string" || !/^[!-~]{1,4096}$/.test(token))) {
    throw new McpError("Enter a valid optional MCP bearer token.");
  }
  const client = new StreamableMcpClient(endpoint, token);
  try {
    await client.open();
    return await operation(client);
  } finally {
    await client.close();
  }
}
