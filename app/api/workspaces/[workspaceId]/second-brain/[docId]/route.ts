import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { secondBrainStore } from "@/lib/nexus/second-brain/store";
import { assertOrigin, failure } from "@/lib/auth/http";

export const runtime = "nodejs";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ workspaceId: string; docId: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { workspaceId, docId } = await context.params;
    await requireWorkspaceAccess(user.id, workspaceId);

    const doc = secondBrainStore.getDocument(workspaceId, docId);
    if (!doc) {
      return NextResponse.json({ error: "Document not found" }, { status: 404 });
    }

    const chunks = secondBrainStore.getChunks(workspaceId, docId);

    return NextResponse.json({
      success: true,
      document: doc,
      chunks,
    });
  } catch (err) {
    return failure(err);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ workspaceId: string; docId: string }> }
) {
  try {
    assertOrigin(req);
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { workspaceId, docId } = await context.params;
    await requireWorkspaceAccess(user.id, workspaceId);

    const success = secondBrainStore.deleteDocument(workspaceId, docId);
    if (!success) {
      return NextResponse.json({ error: "Document not found or deletion failed" }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      message: "Document and index entries safely purged.",
    });
  } catch (err) {
    return failure(err);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ workspaceId: string; docId: string }> }
) {
  try {
    assertOrigin(req);
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { workspaceId, docId } = await context.params;
    await requireWorkspaceAccess(user.id, workspaceId);

    const updated = await secondBrainStore.reindexDocument(workspaceId, docId);
    if (!updated) {
      return NextResponse.json({ error: "Reindexing failed" }, { status: 500 });
    }

    if (updated.status !== "INDEXED") {
      return NextResponse.json({ success: false, error: "The document could not be indexed. Check its format and try again.", document: updated }, { status: 422 });
    }
    return NextResponse.json({ success: true, document: updated });
  } catch (err) {
    return failure(err);
  }
}
