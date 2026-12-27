import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { secondBrainStore } from "@/lib/nexus/second-brain/store";

export const runtime = "nodejs";

export async function GET(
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

    const { searchParams } = new URL(req.url);
    const collection = searchParams.get("collection") || undefined;
    const status = searchParams.get("status") as any;

    const docs = secondBrainStore.listDocuments(workspaceId, { collection, status });

    return NextResponse.json({
      success: true,
      workspaceId,
      count: docs.length,
      documents: docs,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Failed to list knowledge documents" }, { status: 500 });
  }
}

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
    const { title, content, sourceType, collection, tags, sourceUrl } = body;

    if (!title || !title.trim()) {
      return NextResponse.json({ error: "Title is required" }, { status: 400 });
    }
    if (!content || !content.trim()) {
      return NextResponse.json({ error: "Content is required" }, { status: 400 });
    }

    const buffer = Buffer.from(content, "utf8");
    const doc = await secondBrainStore.ingestDocument({
      workspaceId,
      userId: user.id,
      title: title.trim(),
      sourceType: sourceType === "URL_IMPORT" ? "URL_IMPORT" : "TEXT_NOTE",
      fileFormat: "md",
      buffer,
      collection: collection || "Notes",
      tags: tags || [],
      sourceUrl,
    });

    return NextResponse.json({
      success: true,
      document: doc,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Failed to create knowledge entry" }, { status: 500 });
  }
}
