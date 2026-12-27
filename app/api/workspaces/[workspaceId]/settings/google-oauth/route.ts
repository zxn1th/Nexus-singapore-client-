import { NextResponse } from "next/server";
import { apiUser, failure, json } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import fs from "fs/promises";
import path from "path";

export const runtime = "nodejs";

const REDIRECT_URIS = [
  "http://localhost:3000/api/connectors/oauth/callback",
  "http://localhost:3000/api/connectors/oauth/callback/google_gmail",
  "http://localhost:3000/api/connectors/oauth/callback/google_calendar",
  "http://localhost:3000/api/connectors/oauth/callback/google_drive",
];

export async function GET(
  _request: Request,
  props: { params: Promise<{ workspaceId: string }> }
) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN", "MEMBER"]);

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

export async function POST(
  request: Request,
  props: { params: Promise<{ workspaceId: string }> }
) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);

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

    // 1. Update runtime environment memory immediately
    if (newClientId) {
      process.env.GOOGLE_CLIENT_ID = newClientId;
      process.env.GOOGLE_CONNECTOR_CLIENT_ID = newClientId;
    }
    if (newClientSecret) {
      process.env.GOOGLE_CLIENT_SECRET = newClientSecret;
      process.env.GOOGLE_CONNECTOR_CLIENT_SECRET = newClientSecret;
    }

    // 2. Persist to .env file if it exists
    const envPath = path.resolve(process.cwd(), ".env");
    try {
      let content = await fs.readFile(envPath, "utf-8");

      if (newClientId) {
        if (/GOOGLE_CLIENT_ID=.*/.test(content)) {
          content = content.replace(/GOOGLE_CLIENT_ID=.*/, `GOOGLE_CLIENT_ID="${newClientId}"`);
        } else {
          content += `\nGOOGLE_CLIENT_ID="${newClientId}"`;
        }
      }

      if (newClientSecret) {
        if (/GOOGLE_CLIENT_SECRET=.*/.test(content)) {
          content = content.replace(/GOOGLE_CLIENT_SECRET=.*/, `GOOGLE_CLIENT_SECRET="${newClientSecret}"`);
        } else {
          content += `\nGOOGLE_CLIENT_SECRET="${newClientSecret}"`;
        }
      }

      await fs.writeFile(envPath, content, "utf-8");
    } catch {
      // If .env write fails in container, runtime environment was still updated
    }

    return json({
      success: true,
      message: "Google OAuth credentials saved and active in runtime.",
      clientId: newClientId || process.env.GOOGLE_CLIENT_ID || "",
      hasSecret: Boolean(process.env.GOOGLE_CLIENT_SECRET),
      redirectUris: REDIRECT_URIS,
    });
  } catch (error) {
    return failure(error);
  }
}
