import "server-only";
import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { getStripeClient, getStripeWebhookSecret } from "@/lib/stripe/client";
import { processStripeWebhookEvent } from "@/lib/stripe/service";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const signature = req.headers.get("stripe-signature");
  if (!signature) {
    return new Response("Missing stripe-signature header", { status: 400 });
  }

  const rawBody = await req.text();
  let event: Stripe.Event;

  try {
    const stripe = getStripeClient();
    const webhookSecret = getStripeWebhookSecret();
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch {
    return new Response("Webhook signature verification failed", { status: 400 });
  }

  try {
    const outcome = await processStripeWebhookEvent(event);
    return NextResponse.json(outcome);
  } catch {
    console.error("[BILLING] Webhook processing failed.");
    return new Response("Webhook processing failed", { status: 500 });
  }
}
