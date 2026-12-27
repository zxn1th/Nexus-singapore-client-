import { db } from "@/lib/auth/db";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { profileSchema } from "@/lib/auth/validation";
export const runtime = "nodejs";
export async function PATCH(request: Request) {
  try {
    assertOrigin(request); const user = await apiUser(); const data = profileSchema.parse(await readJson(request));
    await db.user.update({ where: { id: user.id }, data });
    return json({ user: { ...user, ...data } });
  } catch (error) { return failure(error); }
}
