import "server-only";
import { apiUser, assertOrigin, json } from "@/lib/auth/http";
import { AuthFailure } from "@/lib/auth/types";
import { BillingRequestError, createSubscriptionCheckoutSession } from "@/lib/stripe/service";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    assertOrigin(req);
    const user = await apiUser();
    return json(await createSubscriptionCheckoutSession(user.id));
  } catch (error: unknown) {
    if (error instanceof AuthFailure || error instanceof BillingRequestError) {
      return json({ error: error.message }, error.status);
    }
    console.error("[BILLING] Unable to start subscription checkout.");
    return json({ error: "Unable to start subscription checkout." }, 502);
  }
}
