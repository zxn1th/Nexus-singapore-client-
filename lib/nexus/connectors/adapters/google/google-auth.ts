import { connectorFetch } from "../../core/http-client";
import { googleClient, pkceChallenge, pkceVerifier } from "../../core/oauth-clients";

export class GoogleOAuthSetupError extends Error {}

/** Google sign-in shared by Gmail, Calendar and Drive: PKCE plus the app's client, one tap for the user. */
export class GoogleAuthHelper {
  private static AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
  private static TOKEN_URL = "https://oauth2.googleapis.com/token";

  static readonly NOT_SET_UP = "Google sign-in is not configured. Ask your administrator to set up Google OAuth or use a NEXUS release with Google sign-in.";

  static getClientId(): string {
    return googleClient().clientId;
  }

  static getClientSecret(): string {
    return googleClient().clientSecret;
  }

  static getAuthorizationUrl(params: { state: string; redirectUri: string; scopes: string[] }): string {
    const { clientId } = googleClient();
    if (!clientId) throw new GoogleOAuthSetupError(GoogleAuthHelper.NOT_SET_UP);

    const url = new URL(this.AUTH_URL);
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("redirect_uri", params.redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", params.scopes.join(" "));
    url.searchParams.set("access_type", "offline"); // gives a refresh token, so the connection keeps working
    url.searchParams.set("prompt", "consent select_account");
    url.searchParams.set("include_granted_scopes", "true");
    url.searchParams.set("code_challenge", pkceChallenge(params.state));
    url.searchParams.set("code_challenge_method", "S256");
    url.searchParams.set("state", params.state);
    return url.toString();
  }

  /** Google's own reason, one line, never with tokens in it. */
  private static async reason(res: Response): Promise<string> {
    const err = (await res.json().catch(() => ({}))) as { error?: string; error_description?: string };
    return String(err.error_description || err.error || `HTTP ${res.status}`).split("\n")[0].trim().slice(0, 300);
  }

  static async exchangeCode(params: { code: string; redirectUri: string; state?: string }): Promise<{
    accessToken: string;
    refreshToken?: string;
    expiresIn: number;
    scopes: string[];
  }> {
    const { clientId, clientSecret } = googleClient();
    if (!clientId) throw new Error(GoogleAuthHelper.NOT_SET_UP);
    if (!params.state) throw new Error("The Google sign-in came back without its state. Try connecting again.");

    const body = new URLSearchParams({
      code: params.code,
      client_id: clientId,
      redirect_uri: params.redirectUri,
      grant_type: "authorization_code",
      code_verifier: pkceVerifier(params.state),
    });
    if (clientSecret) body.set("client_secret", clientSecret);

    const res = await connectorFetch(this.TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    if (!res.ok) throw new Error(`Google did not complete the sign-in: ${await GoogleAuthHelper.reason(res)}`);

    const data = (await res.json()) as { access_token: string; refresh_token?: string; expires_in?: number; scope?: string };
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: data.expires_in || 3600,
      scopes: (data.scope || "").split(" ").filter(Boolean),
    };
  }

  static async refreshAccessToken(refreshToken: string): Promise<{ accessToken: string; expiresIn: number }> {
    const { clientId, clientSecret } = googleClient();
    if (!clientId) throw new Error(GoogleAuthHelper.NOT_SET_UP);

    const body = new URLSearchParams({
      client_id: clientId,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    });
    if (clientSecret) body.set("client_secret", clientSecret);

    const res = await connectorFetch(this.TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    if (!res.ok) throw new Error(`Google token refresh failed: ${await GoogleAuthHelper.reason(res)}`);

    const data = (await res.json()) as { access_token: string; expires_in?: number };
    return { accessToken: data.access_token, expiresIn: data.expires_in || 3600 };
  }
}
