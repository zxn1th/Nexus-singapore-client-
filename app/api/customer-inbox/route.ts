import { inboxConfig, receiveText } from "@/lib/nexus/customer-work/inbox";
export const runtime = "nodejs";

function reply(status: number, body = "") {
  return new Response(body, { status, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
}
export function GET(request: Request) {
  const config = inboxConfig();
  if (!config) return reply(404);
  const params = new URL(request.url).searchParams;
  const challenge = params.get("hub.challenge") || "";
  if (params.get("hub.mode") !== "subscribe" || params.get("hub.verify_token") !== config.verify ||
      !/^\d{1,100}$/.test(challenge)) return reply(403);
  return reply(200, challenge);
}
export async function POST(request: Request) {
  try { return reply(await receiveText(request)); }
  catch (error) { return reply(error instanceof SyntaxError ? 400 : 503); }
}
