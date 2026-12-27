import { apiUser, failure, json } from "@/lib/auth/http";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { allRegistersXlsx, recordDocx, registerXlsx, type ExportFile } from "@/lib/nexus/safety/export";
import { getSafetyRecord, getSafetySettings, listSafetyRecords } from "@/lib/nexus/safety/registers";
import { isSafetyKind } from "@/lib/nexus/safety/types";

export const runtime = "nodejs";

function download(file: ExportFile): Response {
  return new Response(new Uint8Array(file.body), {
    status: 200,
    headers: {
      "Content-Type": file.contentType,
      "Content-Disposition": `attachment; filename="${file.filename.replace(/[^A-Za-z0-9._-]/g, "_")}"`,
      "Content-Length": String(file.body.length),
      "Cache-Control": "no-store",
    },
  });
}

/**
 * Downloads safety paperwork:
 *   ?record=<id>   one record as a Word document
 *   ?kind=<KIND>   one register as an Excel workbook
 *   (neither)      all five registers in one Excel workbook
 */
export async function GET(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);
    const params = new URL(request.url).searchParams;
    const { siteName } = await getSafetySettings(workspaceId);

    const recordId = params.get("record");
    if (recordId) {
      const record = await getSafetyRecord(workspaceId, recordId);
      if (!record) return json({ error: "NEXUS can't find that record." }, 404);
      const file = recordDocx(record, siteName);
      if (!file) return json({ error: "This record has no Word form. Download the register as Excel instead." }, 400);
      return download(file);
    }

    const kind = params.get("kind");
    if (kind) {
      if (!isSafetyKind(kind)) return json({ error: "Unknown register." }, 400);
      return download(registerXlsx(kind, await listSafetyRecords(workspaceId, kind, 500)));
    }
    return download(allRegistersXlsx(await listSafetyRecords(workspaceId, undefined, 2500)));
  } catch (error) {
    return failure(error);
  }
}
