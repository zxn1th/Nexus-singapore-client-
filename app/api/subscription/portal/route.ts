import "server-only";
import { apiUser, assertOrigin, json } from "@/lib/auth/http";
import { AuthFailure } from "@/lib/auth/types";
import { BillingRequestError, createSubscriptionPortalSession } from "@/lib/stripe/service";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    assertOrigin(req);
    const user = await apiUser();
    return json(await createSubscriptionPortalSession(user.id));
  } catch (error: unknown) {
    if (error instanceof AuthFailure || error instanceof BillingRequestError) {
      return json({ error: error.message }, error.status);
    }
    console.error("[BILLING] Unable to open the billing portal.");
    return json({ error: "Unable to open the billing portal." }, 502);
  }
}
