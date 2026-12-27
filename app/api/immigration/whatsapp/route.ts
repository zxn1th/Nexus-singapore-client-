import { handle, bounded } from "@/lib/nexus/immigration/http";
import { sandboxConfig, callback } from "@/lib/nexus/immigration/delivery";
import { ensure } from "@/lib/nexus/immigration/policy";
export const runtime = "nodejs";
export const GET = (req: Request) =>
  handle(
    req,
    async () => {
      const q = new URL(req.url).searchParams;
      ensure(
        q.get("hub.mode") === "subscribe" &&
          q.get("hub.verify_token") === sandboxConfig().verify &&
          /^\d+$/.test(q.get("hub.challenge") || ""),
      );
      return new Response(q.get("hub.challenge"), {
        headers: { "Content-Type": "text/plain" },
      });
    },
    true,
  );
export const POST = (req: Request) =>
  handle(
    req,
    async () => {
      await callback(
        await bounded(req, 256000),
        req.headers.get("x-hub-signature-256") || "",
      );
      return { ok: true };
    },
    true,
  );
