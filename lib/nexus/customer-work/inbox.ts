import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { prisma } from "../../prisma";
import { containsSecretCredential } from "../../ai/crypto";
import { requireWorkspaceRole } from "../../workspaces/authorization";
import { singaporeDate } from "../brief/rules";
import { productProfile } from "../product-profile";
import { connectorService } from "../connectors/service";
import { doWork } from "./service";

// A single hosted installation maps one verified business number to one
// workspace. Neither sender-controlled fields nor URL parameters choose it.
export function inboxConfig() {
  const { NEXUS_WA_WORKSPACE: workspaceId, NEXUS_WA_ACCOUNT: account, NEXUS_WA_PHONE: phone,
    NEXUS_WA_SECRET: secret, NEXUS_WA_VERIFY: verify } = process.env;
  if (process.env.NEXUS_HOSTED !== "1" || !workspaceId || !account || !phone ||
    !/^\d{1,30}$/.test(account) || !/^\d{1,30}$/.test(phone) ||
    !secret || secret.length < 32 || !verify || verify.length < 32 || secret === verify) return null;
  return { workspaceId, account, phone, secret, verify };
}
type Config = NonNullable<ReturnType<typeof inboxConfig>>;
const message = z.object({ type: z.literal("text"), id: z.string().min(1).max(512),
  from: z.string().regex(/^[1-9]\d{7,14}$/), text: z.object({ body: z.string().trim().min(1).max(5000) }) });
const payload = z.object({
  object: z.literal("whatsapp_business_account"),
  entry: z.array(z.object({ id: z.string(), changes: z.array(z.object({
    field: z.string(), value: z.object({ metadata: z.object({ phone_number_id: z.string() }).optional(),
      messages: z.array(z.unknown()).max(100).optional() }),
  })).max(100) })).max(100),
});

async function owner(config: Config) {
  const { workspaceId } = config;
  const workspace = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { ownerId: true, type: true } });
  if (workspace.type !== "BUSINESS") throw Error("Business workspace required.");
  await requireWorkspaceRole(workspace.ownerId, workspaceId, ["OWNER"]);
  const accounts = await prisma.connectorConnection.findMany({
    where: { workspaceId, status: "CONNECTED", connectorDefinition: { key: "whatsapp_business" } },
    select: { id: true, metadata: true },
  });
  for (const row of accounts) {
    const metadata = JSON.parse(row.metadata || "{}");
    const credentials = await connectorService.getDecryptedCredentials(row.id);
    if (String(metadata?.phoneNumberId || credentials.phoneNumberId || credentials.phoneId) === config.phone)
      return { workspaceId, userId: workspace.ownerId };
  }
  throw Error("No matching WhatsApp account.");
}

export async function receiveText(request: Request) {
  const config = inboxConfig();
  if (!config) return 404;
  const signature = request.headers.get("x-hub-signature-256") || "";
  if (!/^sha256=[a-f0-9]{64}$/.test(signature)) return 403;
  if (!request.body || Number(request.headers.get("content-length")) > 256000) return 413;
  const reader = request.body.getReader();
  const parts: Uint8Array[] = [];
  let bytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > 256000) { await reader.cancel(); return 413; }
    parts.push(value);
  }
  const raw = Buffer.concat(parts);
  if (!timingSafeEqual(Buffer.from(signature.slice(7), "hex"), createHmac("sha256", config.secret).update(raw).digest())) return 403;
  const event = payload.safeParse(JSON.parse(raw.toString("utf8")));
  if (!event.success) return 400;
  const rows = [];
  const product = productProfile();
  for (const entry of event.data.entry) {
    if (entry.id !== config.account) return 403;
    for (const { field, value } of entry.changes) {
      if (field !== "messages" || !value.messages?.length) continue;
      if (value.metadata?.phone_number_id !== config.phone) return 403;
      for (const data of value.messages) {
        const parsed = message.safeParse(data);
        if (!parsed.success || containsSecretCredential(parsed.data.text.body)) continue;
        const { id, from, text } = parsed.data;
        const key = createHash("sha256").update(JSON.stringify([config.workspaceId, product, config.phone, id])).digest("hex");
        rows.push({ id: "wa-" + key, workspaceId: config.workspaceId, product, job: "reception",
          customer: "WhatsApp · " + from.slice(-4), contact: "+" + from, request: text.body,
          dueOn: singaporeDate(), createdBy: "whatsapp" });
        if (rows.length > 100) return 413;
      }
    }
  }
  if (rows.length) {
    await owner(config);
    await prisma.$transaction(rows.map(row => prisma.customerTask.upsert({ where: { id: row.id }, update: {}, create: row })));
  }
  return 200;
}

// Auto-preparation is a separate opt-in. Only inbound text and same-contact
// memory are used. Never include external sources or initiate an approval here.
let busy = false;
let timer: ReturnType<typeof setInterval> | undefined;
export async function draftInbound() {
  const config = inboxConfig();
  if (!config || process.env.NEXUS_WA_DRAFTS !== "on" || busy) return 0;
  busy = true;
  try {
    const tasks = await prisma.customerTask.findMany({ where: { workspaceId: config.workspaceId, product: productProfile(),
      createdBy: "whatsapp", job: "reception", revision: 1, draft: null, completedAt: null, actionId: null,
      createdAt: { gte: new Date(Date.now() - 86400000) } },
      select: { id: true }, orderBy: { createdAt: "asc" }, take: 3 });
    if (!tasks.length) return 0;
    const actor = await owner(config);
    let completed = 0;
    for (const { id } of tasks) {
      // Reserve before making a billable model call. If interrupted the task
      // stays visible for manual recovery, with no automatic repeat charge.
      const claim = await prisma.customerTask.updateMany({ where: { id, revision: 1, completedAt: null }, data: { revision: 2 } });
      if (!claim.count) continue;
      try {
        await doWork(actor, { action: "prepare", id, revision: 2 });
        completed++;
      } catch {
        console.warn("[Customer work] An inbound task needs manual preparation.");
      }
    }
    return completed;
  } finally { busy = false; }
}
export function startInbox() {
  if (timer || !inboxConfig() || process.env.NEXUS_WA_DRAFTS !== "on") return;
  timer = setInterval(() => void draftInbound().catch(() => console.warn("[Customer work] Check inbox configuration.")), 60000);
  timer.unref();
}
