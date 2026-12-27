import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { connectorService } from "@/lib/nexus/connectors/service";
import { runMoneyChaser, setChaserAutoGmail } from "@/lib/nexus/money/chaser";
import { weekReport } from "@/lib/nexus/money/week-report";
import { checkWindowRateLimit, rateLimitMessage } from "@/lib/nexus/rate-limit";

export const runtime = "nodejs";

const MANAGERS = ["OWNER", "ADMIN"] as const;

const Body = z.object({
  saveToGmail: z.boolean().optional(),
  /** The email the user picked for a customer with more than one. Checked against the invoices on the server. */
  recipients: z
    .record(z.string().min(1).max(200), z.string().trim().email().max(254))
    .refine((r) => Object.keys(r).length <= 200, "Too many customers.")
    .optional(),
});

const Settings = z.object({ autoGmail: z.boolean() });

/**
 * Who owes money now (with a reminder draft each) and last week's "What NEXUS did for you". Read
 * only. Owner and admins only: it holds customers' emails and the reminder text.
 */
export async function GET(_request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, [...MANAGERS]);
    const [chaser, report] = await Promise.all([runMoneyChaser(workspaceId, { userId: user.id, persist: false }), weekReport(workspaceId)]);
    return json({ chaser, report });
  } catch (error) {
    return failure(error);
  }
}

/**
 * "Chase payments now": saves this week's reminder drafts and, when asked and Gmail is connected,
 * puts them in Gmail Drafts. It never sends; the user sends each one from Gmail.
 */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, [...MANAGERS]);
    const limit = checkWindowRateLimit(`money-chaser:${user.id}`, 10, 60 * 60 * 1000);
    if (!limit.allowed) return json({ error: rateLimitMessage(limit.retryAfterMs) }, 429);
    const body = Body.parse(await readJson(request));
    const chaser = await runMoneyChaser(workspaceId, {
      userId: user.id,
      saveToGmail: Boolean(body.saveToGmail),
      recipients: body.recipients,
      deps: { executeTool: (call) => connectorService.executeTool(call) },
    });
    return json({ chaser, report: await weekReport(workspaceId) });
  } catch (error) {
    return failure(error);
  }
}

/**
 * "Put Monday reminders in my Gmail Drafts automatically" (off by default). On: the Monday brief
 * also saves the week's reminder DRAFTS in Gmail Drafts. It never sends.
 */
export async function PATCH(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, [...MANAGERS]);
    const body = Settings.parse(await readJson(request));
    return json({ autoGmail: await setChaserAutoGmail(workspaceId, body.autoGmail) });
  } catch (error) {
    return failure(error);
  }
}
