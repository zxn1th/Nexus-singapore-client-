import { NextResponse } from "next/server";
import { db } from "@/lib/auth/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  try {
    // Non-intrusive DB ping to verify persistence connectivity
    await db.user.findFirst({ select: { id: true } });

    return NextResponse.json(
      {
        status: "ok",
        environment: process.env.NODE_ENV === "production" ? "production" : "development",
        timestamp: new Date().toISOString(),
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );
  } catch {
    // Sanitized degraded response without exposing errors, paths, or secrets
    return NextResponse.json(
      {
        status: "degraded",
        timestamp: new Date().toISOString(),
      },
      {
        status: 503,
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );
  }
}
