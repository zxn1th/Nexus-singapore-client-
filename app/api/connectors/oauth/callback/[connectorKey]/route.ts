import { NextResponse } from "next/server";
import { connectorRegistry } from "@/lib/nexus/connectors/registry";
import { connectorService } from "@/lib/nexus/connectors/service";
import { oauthService } from "@/lib/nexus/connectors/core/oauth-service";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  props: { params: Promise<{ connectorKey: string }> }
) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const providerError = url.searchParams.get("error");
  const errorDescription = url.searchParams.get("error_description");

  const { connectorKey } = await props.params;

  // Default fallback URL
  let redirectTarget = "/app";

  try {
    if (!state) {
      throw new Error("Missing state parameter in OAuth callback.");
    }

    // 1. Validate encrypted state (tamper-proof, checks expiry and connectorKey)
    const statePayload = oauthService.validateState(state, connectorKey);
    redirectTarget = statePayload.returnUrl || `/app/w/${statePayload.workspaceId}/connections`;
    // In the desktop app this request arrives from the system browser, which has no NEXUS session:
    // show a plain "done, go back to NEXUS" page there; the app window refreshes itself.
    if (process.env.NEXUS_DESKTOP === "1") redirectTarget = `/oauth/done?service=${encodeURIComponent(connectorKey)}`;

    if (providerError) {
      const refused = new URL(redirectTarget, request.url);
      refused.searchParams.set("oauth_error", (errorDescription || "Provider sign-in was cancelled or denied.").slice(0, 240));
      return NextResponse.redirect(refused);
    }

    if (!code) {
      throw new Error("Missing authorization code from provider.");
    }

    await requireWorkspaceRole(statePayload.userId, statePayload.workspaceId, ["OWNER", "ADMIN"]);

    // 2. Resolve adapter
    const adapter = connectorRegistry.get(connectorKey);
    if (!adapter || !adapter.handleOAuthCallback) {
      throw new Error(`Connector '${connectorKey}' does not support OAuth callback handling.`);
    }

    // 3. Exchange code for tokens server-side
    const redirectUri = oauthService.getRedirectUri(connectorKey);
    const tokenResult = await adapter.handleOAuthCallback({
      code,
      redirectUri,
      state,
    });

    await connectorRegistry.ensureDefinitions();

    // 4. Save encrypted connection
    const connection = await connectorService.saveConnection({
      workspaceId: statePayload.workspaceId,
      connectorKey,
      connectedByUserId: statePayload.userId,
      displayName: `${adapter.name} (${tokenResult.accountIdentifier || "Primary"})`,
      credentials: {
        accessToken: tokenResult.accessToken,
        refreshToken: tokenResult.refreshToken,
        ...(tokenResult.extraCredentials || {}),
      },
      accountIdentifier: tokenResult.accountIdentifier,
      scopes: tokenResult.scopes,
      metadata: tokenResult.metadata,
      expiresAt: tokenResult.expiresIn
        ? new Date(Date.now() + tokenResult.expiresIn * 1000)
        : undefined,
    });

    // Verification updates the saved connection state before returning the result.
    const test = await connectorService.testConnection(connection.id, statePayload.workspaceId);
    if (!test.success) {
      throw new Error(`The account was saved, but NEXUS could not verify it. Open ${adapter.name} in Integrations to check its status.`);
    }

    const successUrl = new URL(redirectTarget, request.url);
    successUrl.searchParams.set("connected", connectorKey);
    return NextResponse.redirect(successUrl);
  } catch (error) {
    const errorUrl = new URL(redirectTarget, request.url);
    errorUrl.searchParams.set("oauth_error", error instanceof Error ? error.message.slice(0, 240) : "Sign-in could not be completed.");
    return NextResponse.redirect(errorUrl);
  }
}
