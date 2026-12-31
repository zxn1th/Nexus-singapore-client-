import Stripe from "stripe";

let stripeInstance: Stripe | null = null;

/**
 * Reads the server-only Stripe secret key.
 */
export function getStripeSecretKey(): string {
  const secretKey = process.env.STRIPE_SECRET_KEY?.trim();
  if (!secretKey) {
    throw new Error("STRIPE_SECRET_KEY is not configured in the server environment.");
  }
  return secretKey;
}

/**
 * Returns a configured Stripe SDK client instance.
 * Throws an explicit error if STRIPE_SECRET_KEY is missing.
 */
export function getStripeClient(): Stripe {
  if (stripeInstance) return stripeInstance;

  const secretKey = getStripeSecretKey();

  stripeInstance = new Stripe(secretKey, {
    // Keep the application’s pinned wire version while the SDK types its latest release.
    apiVersion: "2025-02-24.acacia" as Stripe.LatestApiVersion,
    typescript: true,
    timeout: 10000,
    maxNetworkRetries: 1,
  });

  return stripeInstance;
}

/**
 * Reads the server-only Stripe Price ID for the monthly $29 USD subscription.
 */
export function getStripePriceId(): string {
  const priceId = process.env.STRIPE_PRICE_ID?.trim();
  if (!priceId) {
    throw new Error("STRIPE_PRICE_ID is not configured in the server environment.");
  }
  return priceId;
}

/**
 * Reads the server-only Stripe webhook secret for signature verification.
 */
export function getStripeWebhookSecret(): string {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret) {
    throw new Error("STRIPE_WEBHOOK_SECRET is not configured in the server environment.");
  }
  return secret;
}

export function hasStripeSecretKey(): boolean {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  return Boolean(key && /^(sk|rk)_(live|test)_/.test(key) && !/placeholder/i.test(key));
}

/**
 * Helper to check if Stripe is fully configured with required server secrets.
 */
export function isStripeConfigured(): boolean {
  const price = process.env.STRIPE_PRICE_ID?.trim();
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  return Boolean(hasStripeSecretKey() && price?.startsWith("price_") &&
    secret?.startsWith("whsec_") && !/placeholder/i.test(price + secret));
}
