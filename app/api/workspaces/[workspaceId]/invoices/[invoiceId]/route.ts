import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { deleteInvoice, getInvoice, setInvoiceStatus } from "@/lib/nexus/invoices/invoices";
import { invoiceDocx, invoiceQrPng } from "@/lib/nexus/invoices/export";

export const runtime = "nodejs";

const Body = z.object({ status: z.enum(["UNPAID", "PAID", "CANCELLED"]), paidOn: z.string().optional() });

function file(body: Buffer, filename: string, contentType: string): Response {
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${filename.replace(/[^A-Za-z0-9._-]/g, "_")}"`,
      "Content-Length": String(body.length),
      "Cache-Control": "no-store",
    },
  });
}

/** ?format=docx downloads the invoice as Word; ?format=png downloads the PayNow QR on its own. */
export async function GET(request: Request, props: { params: Promise<{ workspaceId: string; invoiceId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId, invoiceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);
    const inv = await getInvoice(workspaceId, invoiceId);
    if (!inv) return json({ error: "NEXUS can't find that invoice." }, 404);
    if (!inv.payee) return json({ error: "This invoice has no saved payment details. Verify the original before issuing a replacement." }, 409);
    const format = new URL(request.url).searchParams.get("format");
    if (format === "png") {
      if (inv.status !== "UNPAID") return json({ error: "This invoice is not waiting for payment." }, 400);
      return file(await invoiceQrPng(inv), `PayNow-${inv.number}.png`, "image/png");
    }
    const doc = await invoiceDocx(inv);
    return file(doc.body, doc.filename, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  } catch (error) {
    return failure(error);
  }
}

/** Marks an invoice paid, unpaid or cancelled. */
export async function PATCH(request: Request, props: { params: Promise<{ workspaceId: string; invoiceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId, invoiceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);
    const { status, paidOn } = Body.parse(await readJson(request));
    return json({ invoice: await setInvoiceStatus(workspaceId, invoiceId, status, paidOn) });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, props: { params: Promise<{ workspaceId: string; invoiceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId, invoiceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);
    if (!await deleteInvoice(workspaceId, invoiceId)) {
      return json({ error: "Only an existing paid or cancelled invoice can be deleted. Refresh the list." }, 409);
    }
    return json({ deleted: true });
  } catch (error) {
    return failure(error);
  }
}
