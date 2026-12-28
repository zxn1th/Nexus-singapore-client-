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

    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const collection = (formData.get("collection") as string) || "Uploaded Documents";
    const tagsRaw = formData.get("tags") as string | null;
    const tags = tagsRaw ? tagsRaw.split(",").map((t) => t.trim()).filter(Boolean) : [];

    if (!file) {
      return NextResponse.json({ error: "No file provided in form-data" }, { status: 400 });
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        { error: `File exceeds maximum allowed size of 25MB (Received: ${(file.size / 1024 / 1024).toFixed(1)}MB)` },
        { status: 400 }
      );
    }

    const fileName = file.name || "document.txt";
    const ext = fileName.split(".").pop()?.toLowerCase() || "";
    const format = SUPPORTED_EXTENSIONS[ext];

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
