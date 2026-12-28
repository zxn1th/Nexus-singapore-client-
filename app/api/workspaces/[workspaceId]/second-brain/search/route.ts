import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/server";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { secondBrainRetrieval } from "@/lib/nexus/second-brain/retrieval";
import { assertOrigin, failure } from "@/lib/auth/http";

export const runtime = "nodejs";

const searchBody = z.object({
  query: z.string().trim().min(1, "Search query is required"),
  limit: z.number().nullish(),
  collection: z.string().nullish(),
  fileFormats: z.array(z.enum(["pdf", "docx", "xlsx", "csv", "pptx", "txt", "md", "html"])).nullish(),
  tags: z.array(z.string()).nullish(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ workspaceId: string }> }
) {
  try {
    assertOrigin(req);
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(user.id, workspaceId);

    const body = searchBody.safeParse(await req.json().catch(() => null));
    if (!body.success) {
      return NextResponse.json({ error: body.error.issues[0]?.message ?? "Invalid search request" }, { status: 400 });
    }
    const { query, limit, collection, fileFormats, tags } = body.data;

    const results = await secondBrainRetrieval.search({
      workspaceId,
      userId: user.id,
      query,
      limit: limit || 10,
      collection: collection ?? undefined,
      fileFormats: fileFormats ?? undefined,
      tags: tags ?? undefined,
    });

    return NextResponse.json({
      success: true,
      query,
      totalMatches: results.length,
      evidenceSummary: secondBrainRetrieval.buildEvidenceContext(results),
      results,
    });
  } catch (err) {
    return failure(err);
  }
}
