import { apiUser, assertOrigin, failure, json } from "@/lib/auth/http";
import { AuthFailure } from "@/lib/auth/types";
import { clearDesktopStorage, desktopProfileDir, loadDesktopStorage } from "@/lib/storage/desktop";

export const runtime = "nodejs";

async function authorizedProfile() {
  const profile = desktopProfileDir();
  if (!profile) throw new AuthFailure(404, "Device storage is available in the desktop app.");
  await apiUser();
  return profile;
}

export async function GET() {
  try {
    return json({ usage: await loadDesktopStorage(await authorizedProfile()) });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    if (!request.headers.has("origin")) throw new AuthFailure(403, "Open Settings in the desktop app to clear temporary files.");
    assertOrigin(request);
    return json(await clearDesktopStorage(await authorizedProfile()));
  } catch (error) {
    return failure(error);
  }
}
