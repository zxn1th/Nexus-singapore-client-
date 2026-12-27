import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { AuthFailure } from "@/lib/auth/types";
import { getUsageConsent, setUsageConsent } from "@/lib/nexus/telemetry/client";

export const runtime = "nodejs";

/** One answer for this PC, so only its owner (an admin) changes it. */
const ConsentSchema = z.object({ consent: z.boolean() });

export async function GET() {
  try {
    const user = await apiUser();
    return json({ ...(await getUsageConsent()), canChange: user.isAdmin === true });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    if (user.isAdmin !== true) throw new AuthFailure(403, "Only the owner of this NEXUS can change this.");
    const { consent } = ConsentSchema.parse(await readJson(request));
    return json({ ...(await setUsageConsent(consent)), canChange: true });
  } catch (error) {
    return failure(error);
  }
}
