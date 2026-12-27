import "server-only";
import { NextResponse } from "next/server";
import { apiUser } from "@/lib/auth/http";
import { createSubscriptionPortalSession } from "@/lib/stripe/service";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const user = await apiUser();
    const result = await createSubscriptionPortalSession(user.id);
    return NextResponse.json(result);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Customer portal session failed";
    console.error("[STRIPE PORTAL API ERROR]", error);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
