import { NextResponse } from "next/server";
import { oauthService } from "@/lib/nexus/connectors/core/oauth-service";
import { errorMessage } from "@/lib/error-message";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const error = url.searchParams.get("error");
  const errorDescription = url.searchParams.get("error_description");

  if (!state) {
    return NextResponse.redirect(new URL("/app?oauth_error=missing_state", request.url));
  }

  try {
    const payload = oauthService.validateState(state, undefined, { consume: false });
    const targetUrl = new URL(
      `/api/connectors/oauth/callback/${payload.connectorKey}`,
      request.url
    );
    if (code) targetUrl.searchParams.set("code", code);
    if (state) targetUrl.searchParams.set("state", state);
    if (error) targetUrl.searchParams.set("error", error);
    if (errorDescription) targetUrl.searchParams.set("error_description", errorDescription);

    return NextResponse.redirect(targetUrl);
  } catch (err) {
    return NextResponse.redirect(
      new URL(`/app?oauth_error=${encodeURIComponent(errorMessage(err, "Invalid state"))}`, request.url)
    );
  }
}
