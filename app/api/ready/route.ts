import { db } from "@/lib/auth/db";
import { databaseReady } from "@/lib/auth/readiness";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const ready = Boolean(process.env.SESSION_SECRET || process.env.JWT_SECRET) && await databaseReady(db);
  return Response.json({ status: ready ? "ready" : "unavailable" }, {
    status: ready ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
