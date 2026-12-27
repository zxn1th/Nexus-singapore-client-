import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { secondBrainRetrieval } from "@/lib/nexus/second-brain/retrieval";

export const runtime = "nodejs";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ workspaceId: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(user.id, workspaceId);

    const body = (await req.json()) as any;
    const { query, limit, collection, fileFormats, tags } = body;

    if (!query || typeof query !== "string" || !query.trim()) {
      return NextResponse.json({ error: "Search query is required" }, { status: 400 });
    }

    const results = await secondBrainRetrieval.search({
      workspaceId,
      userId: user.id,
      query: query.trim(),
      limit: limit || 10,
      collection,
      fileFormats,
      tags,
    });

    return NextResponse.json({
      success: true,
      query: query.trim(),
      totalMatches: results.length,
      evidenceSummary: secondBrainRetrieval.buildEvidenceContext(results),
      results,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Search failed" }, { status: 500 });
  }
}
