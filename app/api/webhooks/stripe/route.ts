import "server-only";
import { NextResponse } from "next/server";
import { readStripeWebhook } from "@/lib/stripe/webhook";
import { processStripeWebhookEvent } from "@/lib/stripe/service";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const event = await readStripeWebhook(req);
  if (event instanceof Response) return event;

  try {
    const outcome = await processStripeWebhookEvent(event);
    return NextResponse.json(outcome);
  } catch {
    console.error("[BILLING] Webhook processing failed.");
    return new Response("Webhook processing failed", { status: 500 });
  }
}
