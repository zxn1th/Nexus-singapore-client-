import { productStorage } from "@/lib/production/config.mjs";
import { db } from "@/lib/auth/db";
import { databaseReady } from "@/lib/auth/readiness";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const session = process.env.SESSION_SECRET || process.env.JWT_SECRET;
  const storage = process.env.NEXUS_HOSTED !== "1" ||
    productStorage(process.env);
  const ready = storage && !!session?.trim() && (process.env.NODE_ENV !== "production" ||
    (session.trim().length >= 32 && !process.env.FIREBASE_AUTH_EMULATOR_HOST)) && await databaseReady(db);
  return Response.json({ status: ready ? "ready" : "unavailable" }, {
    status: ready ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
