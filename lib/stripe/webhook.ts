import type Stripe from "stripe";
import { getStripeClient, getStripeSecretKey, getStripeWebhookSecret, isStripeConfigured } from "./client.ts";

const MAX_WEBHOOK_BYTES = 1024 * 1024;

/** Verify the original bytes before dispatch, including for chunked requests. */
export async function readStripeWebhook(req: Request): Promise<Stripe.Event | Response> {
  const signature = req.headers.get("stripe-signature");
  if (!signature) return new Response("Missing stripe-signature header", { status: 400 });
  if (!isStripeConfigured()) return new Response("Billing is not configured", { status: 503 });
  if (Number(req.headers.get("content-length")) > MAX_WEBHOOK_BYTES) {
    return new Response("Webhook too large", { status: 413 });
  }
  const reader = req.body?.getReader();
  if (!reader) return new Response("Missing webhook body", { status: 400 });
  try {
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > MAX_WEBHOOK_BYTES) {
        void reader.cancel().catch(() => {});
        return new Response("Webhook too large", { status: 413 });
      }
      chunks.push(chunk.value);
    }
    const event = getStripeClient().webhooks.constructEvent(Buffer.concat(chunks, bytes), signature, getStripeWebhookSecret());
    if (event.livemode !== /^(sk|rk)_live_/.test(getStripeSecretKey())) {
      return new Response("Billing mode mismatch", { status: 400 });
    }
    return event;
  } catch {
    return new Response("Webhook signature verification failed", { status: 400 });
  } finally {
    reader.releaseLock();
  }
}
