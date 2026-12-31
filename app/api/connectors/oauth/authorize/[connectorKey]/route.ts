import { NextResponse } from "next/server";
import { GoogleOAuthSetupError } from "@/lib/nexus/connectors/adapters/google/google-auth";
import { apiUser, failure, json } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { connectorRegistry } from "@/lib/nexus/connectors/registry";
import { oauthService } from "@/lib/nexus/connectors/core/oauth-service";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  props: { params: Promise<{ connectorKey: string }> }
) {
  try {
    const user = await apiUser();
    const { connectorKey } = await props.params;
    const url = new URL(request.url);
    const workspaceId = url.searchParams.get("workspaceId");
    const returnUrl = url.searchParams.get("returnUrl") || undefined;

    if (!workspaceId) {
      return json({ error: "Missing workspaceId parameter." }, 400);
    }

    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);

    const adapter = connectorRegistry.get(connectorKey);
    if (!adapter) {
      return json({ error: `Connector '${connectorKey}' not recognized.` }, 404);
    }

    if (adapter.status !== "ACTIVE" && adapter.status !== "BETA") {
      return json({ error: `Connector '${adapter.name}' is unavailable.` }, 400);
    }

    if (adapter.authType !== "OAUTH2" || !adapter.getAuthorizationUrl) {
      return json(
        { error: `Connector '${connectorKey}' does not use OAuth 2.0 authorization.` },
        400
      );
    }

    const state = oauthService.generateState({
      userId: user.id,
      workspaceId,
      connectorKey,
      returnUrl,
    });

    const redirectUri = oauthService.getRedirectUri(connectorKey);
    const authUrl = await adapter.getAuthorizationUrl({
      state,
      redirectUri,
    });

    // If request asks for JSON redirect, return json; otherwise redirect directly
    if (url.searchParams.get("format") === "json") {
      return json({ authorizationUrl: authUrl });
    }

    return NextResponse.redirect(authUrl);
  } catch (error) {
    if (error instanceof GoogleOAuthSetupError) {
      return json({ error: error.message, code: "GOOGLE_OAUTH_UNAVAILABLE" }, 503);
    }
    return failure(error);
  }
}
