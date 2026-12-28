import { importPage } from "@/lib/nexus/second-brain/import-page";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/server";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { secondBrainStore } from "@/lib/nexus/second-brain/store";
import { assertOrigin, failure } from "@/lib/auth/http";

export const runtime = "nodejs";

const documentStatus = z.enum(["UPLOADED", "PROCESSING", "INDEXED", "FAILED", "REINDEX_REQUIRED"]);
const createNoteBody = z.object({
  title: z.string().trim().min(1, "Title is required").max(512),
  content: z.string().trim().min(1).max(1_000_000).optional(),
  sourceType: z.enum(["FILE_UPLOAD", "TEXT_NOTE", "URL_IMPORT"]).nullish(),
  collection: z.string().nullish(),
  tags: z.array(z.string()).nullish(),
  sourceUrl: z.string().url().max(2048).nullish(),
});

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
    const requestedStatus = searchParams.get("status");
    const parsedStatus = documentStatus.safeParse(requestedStatus);
    if (requestedStatus && !parsedStatus.success) {
      return NextResponse.json({ error: "Invalid document status" }, { status: 400 });
    }
    const status = parsedStatus.data;

    const docs = secondBrainStore.listDocuments(workspaceId, { collection, status });

    return NextResponse.json({
      success: true,
      workspaceId,
      count: docs.length,
      documents: docs,
    });
  } catch (err) {
    return failure(err);
  }
}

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

    const body = createNoteBody.safeParse(await req.json().catch(() => null));
    if (!body.success) {
      return NextResponse.json({ error: body.error.issues[0]?.message ?? "Invalid knowledge entry" }, { status: 400 });
    }
    const { title, content, sourceType, collection, tags, sourceUrl } = body.data;

    if (sourceType === "URL_IMPORT" ? !sourceUrl : !content) {
      return NextResponse.json({ error: sourceType === "URL_IMPORT" ? "A public URL is required." : "Note text is required." }, { status: 400 });
    }
    const text = sourceType === "URL_IMPORT" ? await importPage(sourceUrl!) : content!;
    const buffer = Buffer.from(text, "utf8");
    const doc = await secondBrainStore.ingestDocument({
      workspaceId,
      userId: user.id,
      title,
      sourceType: sourceType === "URL_IMPORT" ? "URL_IMPORT" : "TEXT_NOTE",
      fileFormat: "md",
      buffer,
      collection: collection || "Notes",
      tags: tags || [],
      sourceUrl: sourceType === "URL_IMPORT" ? sourceUrl ?? undefined : undefined,
    });

    if (doc.status !== "INDEXED") {
      return NextResponse.json({ success: false, error: "The document could not be indexed. Check its format and try again.", document: doc }, { status: 422 });
    }
    return NextResponse.json({ success: true, document: doc });
  } catch (err) {
    return failure(err);
  }
}
