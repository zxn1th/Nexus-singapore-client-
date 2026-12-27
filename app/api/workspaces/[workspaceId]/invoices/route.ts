import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceAccess, requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { createInvoice, dueText, getInvoiceSettings, listInvoices, saveInvoiceSettings, sgToday } from "@/lib/nexus/invoices/invoices";

export const runtime = "nodejs";

const Body = z.object({ settings: z.record(z.string(), z.any()).optional(), invoice: z.record(z.string(), z.any()).optional() });

/** The user's PayNow details and the invoices, newest first, with where each one stands. */
export async function GET(_request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);
    const today = sgToday();
    const invoices = await listInvoices(workspaceId, { limit: 500 });
    return json({ settings: await getInvoiceSettings(workspaceId), invoices: invoices.map((i) => ({ ...i, due: dueText(i, today) })) });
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
