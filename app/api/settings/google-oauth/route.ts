import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireAdminUser } from "@/lib/auth/admin-service";
import { googleSettings, updateGoogleSettings } from "@/lib/auth/google-oauth-settings";

export const runtime = "nodejs";

export async function GET() {
  try {
    await requireAdminUser();
    return json(googleSettings(true));
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    return json(await updateGoogleSettings(user.id, await readJson(request)));
  } catch (error) {
    return failure(error);
  }
}
