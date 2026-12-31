import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { secondBrainStore } from "@/lib/nexus/second-brain/store";
import { SupportedFileFormat } from "@/lib/nexus/second-brain/types";
import { assertOrigin, failure } from "@/lib/auth/http";

export const runtime = "nodejs";

const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB

const SUPPORTED_EXTENSIONS: Record<string, SupportedFileFormat> = {
  pdf: "pdf",
  docx: "docx",
  xlsx: "xlsx",
  csv: "csv",
  pptx: "pptx",
  txt: "txt",
  md: "md",
  html: "html",
  htm: "html",
};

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

    const bytes = Number(req.headers.get("content-length"));
    if (!Number.isSafeInteger(bytes) || bytes < 1) return NextResponse.json({ error: "Missing upload length." }, { status: 411 });
    if (bytes > MAX_FILE_SIZE_BYTES + 65536) return NextResponse.json({ error: "The upload is too large." }, { status: 413 });
    const formData = await req.formData().catch(() => null);
    const file = formData?.get("file");
    const collection = formData?.get("collection") || "Uploaded Documents";
    const tagsRaw = formData?.get("tags") || "";
    if (!(file instanceof File) || file.size === 0 || formData?.getAll("file").length !== 1 ||
        typeof collection !== "string" || collection.length > 200 || typeof tagsRaw !== "string" || tagsRaw.length > 2000) {
      return NextResponse.json({ error: "Choose one nonempty document and check the collection and tags." }, { status: 400 });
    }
    const tags = tagsRaw.split(",").map(t => t.trim()).filter(Boolean);

    if (file.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        { error: `File exceeds maximum allowed size of 25MB (Received: ${(file.size / 1024 / 1024).toFixed(1)}MB)` },
        { status: 400 }
      );
    }

    const fileName = file.name || "document.txt";
    const ext = fileName.split(".").pop()?.toLowerCase() || "";
    const format = Object.hasOwn(SUPPORTED_EXTENSIONS, ext) ? SUPPORTED_EXTENSIONS[ext] : undefined;

    if (!format) {
      return NextResponse.json(
        {
          error: `Unsupported file extension .${ext}. Supported formats: PDF, DOCX, XLSX, CSV, PPTX, TXT, Markdown, HTML.`,
        },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const doc = await secondBrainStore.ingestDocument({
      workspaceId,
      userId: user.id,
      title: fileName.replace(/\.[^/.]+$/, ""),
      sourceType: "FILE_UPLOAD",
      fileFormat: format,
      mimeType: file.type || `application/${format}`,
      originalFileName: fileName,
      buffer,
      collection,
      tags,
    });

    if (doc.status !== "INDEXED") {
      return NextResponse.json({ success: false, error: "The document could not be indexed. Check its format and try again.", document: doc }, { status: 422 });
    }
    return NextResponse.json({ success: true, document: doc });
  } catch (err) {
    return failure(err);
  }
}
