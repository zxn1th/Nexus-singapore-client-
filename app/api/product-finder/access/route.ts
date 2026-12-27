import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { FINDER_MODES } from "@/lib/nexus/product-finder/rules";
import { finderAccess, setFinderMode } from "@/lib/nexus/product-finder/service";

export const runtime = "nodejs";

/** Whether this user sees Product Finder (a test feature, on for the NEXUS Owner only). */
export async function GET() {
  try {
    const user = await apiUser();
    const access = await finderAccess(user);
    // Other users only learn "not available": not the switch, not its setting.
    return json(access.canSwitch ? access : { allowed: false, mode: null, canSwitch: false });
  } catch (error) {
    return failure(error);
  }
}

const Post = z.object({ mode: z.enum(FINDER_MODES) });

/** The Owner's switch: OWNER (on for the Owner only) or OFF. */
export async function POST(request: Request) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const body = Post.parse(await readJson(request));
    return json(await setFinderMode(user, body.mode));
  } catch (error) {
    return failure(error);
  }
}
