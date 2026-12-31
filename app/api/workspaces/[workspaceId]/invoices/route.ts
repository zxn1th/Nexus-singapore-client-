import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceAccess, requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { createInvoice, getInvoiceSettings, invoicePage, saveInvoiceSettings } from "@/lib/nexus/invoices/invoices";

export const runtime = "nodejs";

const Body = z.object({ settings: z.record(z.string(), z.any()).optional(), invoice: z.record(z.string(), z.any()).optional() });

/** The user's PayNow details and the invoices, newest first, with where each one stands. */
export async function GET(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);
    const search = new URL(request.url).searchParams;
    const filter = z.enum(["UNPAID", "ALL"]).parse(search.get("filter") ?? "ALL");
    const page = z.coerce.number().int().positive().parse(search.get("page") ?? 1);
    return json({ settings: await getInvoiceSettings(workspaceId), ...await invoicePage(workspaceId, filter, page) });
  } catch (error) {
    return failure(error);
  }
}

/** Saves PayNow details ({settings}, owners/admins/managers) or makes an invoice ({invoice}). */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    const body = Body.parse(await readJson(request));
    if (body.settings) {
      await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN", "MANAGER"]);
      return json({ settings: await saveInvoiceSettings(workspaceId, body.settings) });
    }
    await requireWorkspaceAccess(user.id, workspaceId);
    if (!body.invoice) return json({ error: "Nothing to save." }, 400);
    return json({ invoice: await createInvoice(workspaceId, user.id, body.invoice) }, 201);
  } catch (error) {
    return failure(error);
  }
}
