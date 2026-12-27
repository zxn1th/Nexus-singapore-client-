import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { buildIntegrationHub } from "@/lib/nexus/gateway/hub";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Connection status and account identifiers are only returned for a workspace the caller belongs to.
    const workspaceId = req.nextUrl.searchParams.get("workspaceId");
    const hub = await buildIntegrationHub(user.id, workspaceId);

    return NextResponse.json({ success: true, ...hub });
  } catch (error: any) {
    if (!error.status) console.error("[GatewayHubAPI] Error:", error);
    return NextResponse.json({ error: error.message || "Failed to load Integration Hub" }, { status: error.status || 500 });
  }
}
