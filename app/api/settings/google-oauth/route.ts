import { failure, json } from "@/lib/auth/http";
import { requireAdminUser } from "@/lib/auth/admin-service";

export const runtime = "nodejs";

const REDIRECT_URIS = [
  "http://localhost:3000/api/connectors/oauth/callback",
  "http://localhost:3000/api/connectors/oauth/callback/google_gmail",
  "http://localhost:3000/api/connectors/oauth/callback/google_calendar",
  "http://localhost:3000/api/connectors/oauth/callback/google_drive",
];

export async function GET() {
  try {
    // Only verified administrators can view OAuth integration status
    await requireAdminUser();

    const clientId =
      process.env.GOOGLE_CONNECTOR_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || "";
    const hasSecret = Boolean(
      process.env.GOOGLE_CONNECTOR_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET
    );

    return json({
      clientId,
      hasSecret,
      redirectUris: REDIRECT_URIS,
    });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    // Only verified administrators can configure OAuth credentials
    await requireAdminUser();

    const body = (await request.json()) as {
      clientId?: string;
      clientSecret?: string;
    };

    const newClientId = (body.clientId || "").trim();
    const newClientSecret = (body.clientSecret || "").trim();

    // Only the characters Google uses. This keeps quotes and line breaks out of the environment and .env.
    const SAFE_GOOGLE_VALUE = /^[A-Za-z0-9._-]{8,200}$/;
    if ((newClientId && !SAFE_GOOGLE_VALUE.test(newClientId)) || (newClientSecret && !SAFE_GOOGLE_VALUE.test(newClientSecret))) {
      return json({ error: "That doesn't look like a Google client ID or secret. Copy it again from Google Cloud." }, 400);
    }

    // Update runtime environment memory
    if (newClientId) {
      process.env.GOOGLE_CLIENT_ID = newClientId;
      process.env.GOOGLE_CONNECTOR_CLIENT_ID = newClientId;
    }
    if (newClientSecret) {
      process.env.GOOGLE_CLIENT_SECRET = newClientSecret;
      process.env.GOOGLE_CONNECTOR_CLIENT_SECRET = newClientSecret;
    }

    return json({
      success: true,
      message: "Google OAuth credentials updated in server runtime.",
      clientId: newClientId || process.env.GOOGLE_CLIENT_ID || "",
      hasSecret: Boolean(process.env.GOOGLE_CLIENT_SECRET),
      redirectUris: REDIRECT_URIS,
    });
  } catch (error) {
    return failure(error);
  }
}
