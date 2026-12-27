import { db } from "@/lib/auth/db";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { settingsSchema } from "@/lib/auth/validation";
export const runtime = "nodejs";
export async function GET() { try { return json({ settings: (await apiUser()).settings }); } catch (error) { return failure(error); } }
export async function PATCH(request: Request) {
  try {
    assertOrigin(request); const user = await apiUser(); const data = settingsSchema.parse(await readJson(request));
    await db.userSettings.update({ where: { userId: user.id }, data });
    return json({ user: { ...user, settings: { ...user.settings, ...data } } });
  } catch (error) { return failure(error); }
}
