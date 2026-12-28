import { z } from "zod";
import { googleClient } from "@/lib/nexus/connectors/core/oauth-clients";
import { oauthService } from "@/lib/nexus/connectors/core/oauth-service";
import { requireAdminUser } from "./admin-service";
import { AuthFailure } from "./types";

const googleValue = z.string().trim().max(200)
  .refine(value => !value || /^[A-Za-z0-9._-]{8,200}$/.test(value), "Check the Google client ID and secret.")
  .optional();
const credentials = z.object({ clientId: googleValue, clientSecret: googleValue }).strict();

export function googleSettings(canEdit: boolean) {
  const client = googleClient();
  return {
    canEdit,
    clientId: client.clientId,
    hasSecret: Boolean(client.clientSecret),
    redirectUris: ["google_gmail", "google_calendar", "google_drive"].map(key => oauthService.getRedirectUri(key)),
  };
}

/** All workspaces share the operator's OAuth registration. Never write credentials into project files. */
export async function updateGoogleSettings(userId: string, input: unknown) {
  await requireAdminUser(userId);
  const { clientId, clientSecret } = credentials.parse(input);
  const current = googleClient();
  if (!clientId && !clientSecret) throw new AuthFailure(400, "Enter a Google client ID or secret.");
  if ((!clientId && !current.clientId) || (clientId && clientId !== current.clientId && !clientSecret)) {
    throw new AuthFailure(400, "Enter both the Google client ID and its matching secret.");
  }
  const id = clientId || current.clientId;
  const secret = clientSecret || current.clientSecret;
  if (!secret) throw new AuthFailure(400, "Enter the Google client secret.");
  process.env.GOOGLE_CLIENT_ID = process.env.GOOGLE_CONNECTOR_CLIENT_ID = id;
  process.env.GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CONNECTOR_CLIENT_SECRET = secret;
  return {
    ...googleSettings(true),
    success: true,
    message: "Google settings updated for this server process. Set the environment variables to keep them after restart.",
  };
}
