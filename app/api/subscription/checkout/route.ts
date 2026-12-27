import "server-only";
import { NextResponse } from "next/server";
import { apiUser } from "@/lib/auth/http";
import { createSubscriptionCheckoutSession } from "@/lib/stripe/service";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const user = await apiUser();
    const result = await createSubscriptionCheckoutSession(user.id);
    return NextResponse.json(result);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Checkout initiation failed";
    const status = message.includes("restricted") ? 403 : 400;
    console.error("[STRIPE CHECKOUT API ERROR]", error);
    return NextResponse.json({ error: message }, { status });
  }
}
