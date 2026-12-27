import { apiUser, failure, json } from "@/lib/auth/http";
import {
  getUserSubscriptionStatus,
  getValidatedInstagramUrl,
  getSubscriptionPriceDisplay,
} from "@/lib/auth/subscription";

export const runtime = "nodejs";

export async function GET() {
  try {
    const user = await apiUser();
    const status = await getUserSubscriptionStatus(user.id);
    const { url: instagramUrl } = getValidatedInstagramUrl();
    const priceDisplay = getSubscriptionPriceDisplay();

    return json({
      id: user.id,
      email: user.email,
      name: user.displayName || null,
      displayName: user.displayName || null,
      instagramUrl,
      priceDisplay: priceDisplay || "$29 / Month",
      canOpenPortal: Boolean(status.stripeCustomerId),
      hasStripeCustomer: Boolean(status.stripeCustomerId),
      ...status,
    });
  } catch (error) {
    return failure(error);
  }
}

