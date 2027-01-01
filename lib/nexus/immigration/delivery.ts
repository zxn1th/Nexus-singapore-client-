import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { prisma } from "../../prisma";
import { encryptSecret, decryptSecretStrict } from "../../ai/crypto";
import {
  caseAccess,
  caseOrigin,
  ensure,
  hash,
  localMode,
  pilotOn,
  pendingReminder,
  recordEvent,
  CaseError,
  type Scope,
  type Tx,
} from "./policy";
import { currentItems, loadCase, outstanding, type RecordData } from "./rules";
import { issue } from "./intake";
import { kskConsultant, kskWorkflowAvailable, kskPeriod } from "./ksk";
import { enqueueWorkflow } from "./workflow-jobs";
import { runCaseWorkflow } from "./workflow";


const slot = "{{upload_link}}";
const sender = () => process.env.NEXUS_CASE_DELIVERY || "inbox";
// A configuration change cannot redirect a previous approval to another template or provider.
function deliveryBinding() {
  const env = process.env;
  return hash(
    JSON.stringify([
      "case-reminder-v1",
      localMode(),
      caseOrigin(),
      sender(),
      env.NEXUS_CASE_WA_WORKSPACE,
      env.NEXUS_CASE_WA_ACCOUNT,
      env.NEXUS_CASE_WA_PHONE,
      env.NEXUS_CASE_WA_RECIPIENT,
      env.NEXUS_CASE_WA_VERSION,
      env.NEXUS_CASE_WA_TEMPLATE,
      env.NEXUS_CASE_WA_LANGUAGE,
      env.NEXUS_CASE_WA_CONSENT,
    ]),
  );
}
export type WorkflowStage = "initial" | "follow-up";
export const reminderItems = (c: RecordData, workflowStage?: string | null) => workflowStage
  ? currentItems(c).filter(item => item.applicable && item.required && !item.currentId)
  : outstanding(c);

function workflowRecipient(c: RecordData) {
  ensure(kskWorkflowAvailable(c.workspaceId) && !!c.kskVersion &&
    c.channel === "EMAIL" && /@example\.test$/i.test(c.contact), "KSK delivery is restricted to the local test inbox.", 403);
}

async function canApproveReminder(db: Tx, scope: Scope, userId: string, caseRecord: { consultantId: string | null }, stage?: string | null) {
  const actor = await caseAccess(db, scope, userId);
  return stage ? actor.review && userId === (caseRecord.consultantId ?? kskConsultant) : actor.admin;
}

export async function draft(
  db: Tx,
  scope: Scope,
  c: RecordData,
  userId: string,
  workflowStage?: WorkflowStage,
) {
  if (workflowStage) workflowRecipient(c);
  const missing = reminderItems(c, workflowStage);
  ensure(
    c.confirmedAt && missing.length,
    "No outstanding required items.",
    409,
  );
  ensure(
    !(await db.caseReminder.count({
      where: {
        ...scope,
        OR: [pendingReminder, { status: { in: ["DISPATCHING", "UNKNOWN"] } }],
      },
    })),
    "Review the existing reminder first.",
    409,
  );
  if (!workflowStage && c.followUpAt) await db.immigrationCase.update({
    where: { id: scope.caseId }, data: { followUpAt: null, followUpBy: null },
  });
  const itemIds = missing.map((i) => i.id);
  const { grant, link } = await issue(db, c, userId, itemIds, false, workflowStage ? new Date(Date.now() + kskPeriod) : undefined);
  const labels = missing.map(i => i.label).join(", ");
  const text = workflowStage
    ? `${workflowStage === "initial" ? "Please upload" : "Following up on"} ${labels}. Use your private upload link: ${slot}`
    : `Please upload the following outstanding documents for review: ${labels}. Use your private upload link within one hour: ${slot}`;
  await db.caseReminder.create({
    data: {
      ...scope,
      revision: c.revision,
      text,
      recipient: c.contact,
      channel: c.channel,
      itemIds,
      grantId: grant.id,
      sealedLink: encryptSecret(link),
      deliveryBinding: deliveryBinding(),
      status: "DRAFT",
      workflowStage,
    },
  });
  await recordEvent(db, scope, userId, "Prepared a reminder for approval.");
  return link;
}
export function sandboxConfig() {
  const env = process.env;
  const config = {
    workspace: env.NEXUS_CASE_WA_WORKSPACE,
    account: env.NEXUS_CASE_WA_ACCOUNT,
    phone: env.NEXUS_CASE_WA_PHONE,
    to: env.NEXUS_CASE_WA_RECIPIENT,
    token: env.NEXUS_CASE_WA_TOKEN,
    version: env.NEXUS_CASE_WA_VERSION,
    template: env.NEXUS_CASE_WA_TEMPLATE,
    lang: env.NEXUS_CASE_WA_LANGUAGE,
    secret: env.NEXUS_CASE_WA_SECRET,
    verify: env.NEXUS_CASE_WA_VERIFY,
  };
  ensure(
    pilotOn() &&
      !localMode() &&
      sender() === "whatsapp-sandbox" &&
      Object.values(config).every(Boolean) &&
      /^v\d+\.\d+$/.test(config.version!) &&
      /^\d+$/.test(config.phone!) &&
      /^\+\d{8,15}$/.test(config.to!) &&
      process.env.NEXUS_CASE_WA_CONSENT === "approved-test-template",
    "WhatsApp sandbox unavailable.",
    503,
  );
  return config as Record<keyof typeof config, string>;
}
function destination(scope: Scope, channel: string, recipient: string) {
  if (localMode()) {
    ensure(
      sender() === "inbox" &&
        ((channel === "EMAIL" && /@example\.test$/i.test(recipient)) ||
          (channel === "WHATSAPP" && recipient === "+6590000000")),
      "Test inbox accepts only example.test addresses and the sample number.",
      409,
    );
  } else {
    const config = sandboxConfig();
    ensure(
      scope.workspaceId === config.workspace &&
        channel === "WHATSAPP" &&
        recipient === config.to,
      "Use the approved sandbox workspace and test recipient.",
      409,
    );
  }
}
async function valid(db: Tx, id: string) {
  const r = await db.caseReminder.findUniqueOrThrow({
    where: { id },
    include: { grant: true, record: { include: loadCase } },
  });
  const scope = { workspaceId: r.workspaceId, caseId: r.caseId };
  const c = r.record;
  if (r.workflowStage) workflowRecipient(c);
  const link = decryptSecretStrict(r.sealedLink);
  ensure(
    r.deliveryBinding === deliveryBinding() &&
      r.revision === c.revision &&
      c.confirmedAt &&
      r.recipient === c.contact &&
      c.channel === r.channel &&
      r.grant.checklistVersion === c.checklistVersion &&
      !r.grant.revokedAt &&
      r.grant.expiresAt.getTime() > Date.now() + 5000 &&
      JSON.stringify(r.itemIds) ===
        JSON.stringify(reminderItems(c, r.workflowStage).map((i) => i.id)) &&
      JSON.stringify(r.itemIds) === JSON.stringify(r.grant.itemIds) &&
      link?.startsWith(caseOrigin() + "/intake#") &&
      hash(link.split("#")[1]) === r.grant.verifier,
    "The reminder changed or expired. Cancel and draft it again.",
    409,
  );
  ensure((await caseAccess(db, scope, r.grant.issuedBy)).prepare);
  if (r.approvedBy) ensure(await canApproveReminder(db, scope, r.approvedBy, c, r.workflowStage));
  return { r, scope, link: link! };
}
export async function decide(
  db: Tx,
  scope: Scope,
  userId: string,
  action: string,
  id: string,
  text?: string,
) {
  const actor = await caseAccess(db, scope, userId);
  const r = await db.caseReminder.findFirst({ where: { ...scope, id }, include: { record: { select: { consultantId: true } } } });
  ensure(r);
  const canApprove = await canApproveReminder(db, scope, userId, r.record, r.workflowStage);
  if (action === "reconcile") {
    ensure(canApprove);
    ensure(
      text && !/https?:|www\.|\/intake#|[A-Za-z0-9_-]{43,}/i.test(text),
      "Describe the evidence you checked without links or credentials.",
      400,
    );
    const closed = await db.caseReminder.updateMany({
      where: { ...scope, id, status: "UNKNOWN" },
      data: { status: "REVIEWED", sealedLink: null, leaseUntil: null, error: null },
    });
    ensure(closed.count === 1, "This outcome is no longer awaiting review.", 409);
    // Preserve UNKNOWN on the original attempt. A staff decision is never
    // provider evidence of delivery and must not enqueue a second message.
    await db.caseUploadGrant.updateMany({
      where: { ...scope, id: r.grantId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await recordEvent(
      db,
      scope,
      userId,
      `Reviewed uncertain reminder ${id} and revoked its link. ${text}`,
    );
    return;
  }
  const approving = action === "approve" || action === "retry";
  ensure(
    action === "cancel"
      ? actor.prepare || canApprove
      : action === "edit"
        ? actor.prepare
        : canApprove,
  );
  ensure(
    action === "cancel"
      ? ["DRAFT", "APPROVED"].includes(r.status) ||
        (r.status === "FAILED" && r.sealedLink && !r.providerId)
      : r.status === (action === "retry" ? "FAILED" : "DRAFT"),
    "This reminder is no longer awaiting that action.",
    409,
  );
  if (approving) {
    ensure(
      r.sealedLink && !r.providerId,
      "Create a fresh draft for review.",
      409,
    );
    await valid(db, id);
    destination(scope, r.channel, r.recipient);
    await db.caseReminder.update({
      where: { id },
      data: {
        status: "APPROVED",
        approvedBy: userId,
        error: null,
        nextAttempt: new Date(),
      },
    });
  } else if (action === "edit") {
    ensure(
      text &&
        text.split(slot).length === 2 &&
        !/https?:|www\.|\/intake#/i.test(text),
      "Keep one {{upload_link}} and remove other links.",
      400,
    );
    await valid(db, id);
    // New identity makes an approval in a stale tab fail even at the same case revision.
    await db.caseReminder.update({
      where: { id },
      data: { status: "CANCELLED", sealedLink: null },
    });
    await db.caseReminder.create({
      data: {
        ...scope,
        grantId: r.grantId,
        text,
        revision: r.revision,
        recipient: r.recipient,
        channel: r.channel,
        status: "DRAFT",
        itemIds: r.itemIds as string[],
        sealedLink: r.sealedLink,
        deliveryBinding: r.deliveryBinding,
        workflowStage: r.workflowStage,
      },
    });
  } else {
    await db.caseReminder.update({
      where: { id },
      data: {
        status: action === "reject" ? "REJECTED" : "CANCELLED",
        sealedLink: null,
      },
    });
    await db.caseUploadGrant.updateMany({
      where: { id: r.grantId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  await recordEvent(
    db,
    scope,
    userId,
    (
      {
        edit: "Edited reminder. Fresh approval required.",
        approve: "Approved reminder.",
        retry: "Approved another delivery attempt.",
        reject: "Rejected reminder.",
        cancel: "Cancelled reminder.",
      } as Record<string, string>
    )[action],
  );
}
export async function sendSandbox(
  text: string,
  transport: typeof fetch = fetch,
) {
  const config = sandboxConfig();
  const res = await transport(
    `https://graph.facebook.com/${config.version}/${config.phone}/messages`,
    {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(12000),
      headers: {
        Authorization: "Bearer " + config.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: config.to.slice(1),
        type: "template",
        template: {
          name: config.template,
          language: { code: config.lang },
          components: [{ type: "body", parameters: [{ type: "text", text }] }],
        },
      }),
    },
  );
  if (!res.ok)
    return {
      status:
        res.status >= 400 && res.status < 500 && res.status !== 408
          ? "FAILED"
          : "UNKNOWN",
    } as const;
  const response = z
    .object({
      messages: z.array(z.object({ id: z.string().min(1).max(512) })).length(1),
    })
    .safeParse(await res.json());
  return response.success
    ? ({
        status: "ACCEPTED",
        providerId: response.data.messages[0].id,
      } as const)
    : ({ status: "UNKNOWN" } as const);
}
async function cancel(db: Tx, id: string, scope: Scope) {
  await db.caseReminder.update({
    where: { id },
    data: { status: "CANCELLED", sealedLink: null },
  });
  await recordEvent(
    db,
    scope,
    "system",
    "Reminder cancelled because access, destination or case state changed.",
  );
}
type InboxWriter = (db: Tx, id: string) => Promise<unknown>;
const writeInbox: InboxWriter = (db, id) =>
  db.caseDeliveryEvent.create({
    data: { reminderId: id, key: "inbox-" + id, status: "TEST_INBOX" },
  });
async function dispatch(
  id: string,
  transport: typeof fetch,
  writeReceipt: InboxWriter = writeInbox,
) {
  const job = await prisma.$transaction(async (db) => {
    const found = await db.caseReminder.findFirst({
      where: { id, status: "APPROVED", nextAttempt: { lte: new Date() } },
    });
    if (!found) return;
    const scope = { workspaceId: found.workspaceId, caseId: found.caseId };
    try {
      ensure(found.approvedBy);
      await valid(db, id);
      destination(scope, found.channel, found.recipient);
    } catch (e) {
      if (e instanceof CaseError) return cancel(db, id, scope);
      throw e;
    }
    const attempt = await db.caseAttempt.create({
      data: { reminderId: id, status: "DISPATCHING" },
    });
    await db.caseReminder.update({
      where: { id },
      data: { status: "DISPATCHING", leaseUntil: new Date(Date.now() + 60000) },
    });
    await recordEvent(db, scope, "system", "Claimed approved reminder.");
    return { attempt, scope };
  });
  if (!job) return;
  const { attempt, scope } = job;
  // This transaction is the handoff boundary. Inbox insertion is atomic with delivery.
  const message = await prisma.$transaction(async (db) => {
    try {
      const { r, link } = await valid(db, id);
      ensure(r.status === "DISPATCHING" && r.approvedBy);
      destination(scope, r.channel, r.recipient);
      if (!localMode()) return r.text.replace(slot, link);
      // Only the atomic receipt in this transaction constitutes an inbox delivery.
      try {
        await writeReceipt(db, id);
      } catch {
        const n = await db.caseAttempt.count({ where: { reminderId: id } });
        await db.caseAttempt.update({
          where: { id: attempt.id },
          data: { status: "FAILED" },
        });
        await db.caseReminder.update({
          where: { id },
          data: {
            status: n >= 3 ? "FAILED" : "APPROVED",
            leaseUntil: null,
            nextAttempt: new Date(Date.now() + 5000 * 2 ** Math.min(n - 1, 4)),
            error:
              n >= 3
                ? "Local inbox unavailable. Check storage and retry."
                : "Local inbox unavailable. Retrying.",
          },
        });
        await recordEvent(
          db,
          scope,
          "system",
          "Local inbox unavailable on attempt " + n + ".",
        );
        return;
      }

      await db.caseReminder.update({
        where: { id },
        data: {
          status: "DELIVERED",
          sealedLink: r.workflowStage ? r.sealedLink : null,
          leaseUntil: null,
          error: null,
        },
      });
      await db.caseAttempt.update({
        where: { id: attempt.id },
        data: { status: "DELIVERED" },
      });
      if (r.workflowStage) {
        const receipt = await db.caseDeliveryEvent.findFirstOrThrow({
          where: { reminderId: id, status: "TEST_INBOX" }, select: { createdAt: true },
        });
        const deadline = new Date(receipt.createdAt.getTime() + kskPeriod);
        await db.caseUploadGrant.update({
          where: { id: r.grantId },
          data: { expiresAt: new Date(deadline.getTime() + (r.workflowStage === "initial" ? kskPeriod : 0)) },
        });
        if (r.workflowStage === "initial") {
          await db.immigrationCase.update({
            where: { id: scope.caseId }, data: { kskDeadline: deadline, followUpAt: deadline, followUpBy: r.approvedBy },
          });
          await enqueueWorkflow(db, scope, r.revision, "FOLLOWUP_DUE", deadline);
          await recordEvent(db, scope, "system", "Scheduled the outstanding document check 48 hours after the test inbox receipt.");
        }
      }
      await recordEvent(
        db,
        scope,
        "system",
        "Delivered once to local test inbox. No external message sent.",
      );
    } catch (e) {
      if (!(e instanceof CaseError)) throw e;
      await db.caseAttempt.update({
        where: { id: attempt.id },
        data: { status: "CANCELLED" },
      });
      await cancel(db, id, scope);
    }
  });
  if (!message) return;
  const result = await sendSandbox(message, transport).catch(
    () => ({ status: "UNKNOWN" }) as const,
  );
  await prisma.$transaction(async (db) => {
    const failed = result.status === "FAILED";
    const current = await db.caseReminder.findUniqueOrThrow({
      where: { id },
      include: { record: { select: { revision: true } } },
    });
    if (current.record.revision !== current.revision) {
      await recordEvent(
        db,
        scope,
        "system",
        "Case changed after provider handoff. The message may already have been sent.",
      );
    }
    await db.caseReminder.update({
      where: { id },
      data: {
        ...result,
        leaseUntil: null,
        ...(failed ? {} : { sealedLink: null }),
        error: failed
          ? "Sandbox rejected the request. Check configuration before retrying."
          : null,
      },
    });
    await db.caseAttempt.update({
      where: { id: attempt.id },
      data: { status: result.status },
    });
    await recordEvent(
      db,
      scope,
      "provider",
      "Sandbox handoff result " + result.status + ".",
    );
  });
}
// Claim once, then recompute the actual outstanding list under the same transaction.
// A scheduled draft never confers approval or authorizes a provider call.
async function prepareScheduled(now: Date) {
  const due = await prisma.immigrationCase.findMany({
    where: { kskVersion: null, followUpAt: { lte: now } },
    select: { id: true, workspaceId: true, followUpAt: true, followUpBy: true },
    orderBy: { followUpAt: "asc" }, take: 20,
  });
  for (const row of due) {
    await prisma.$transaction(async db => {
      const claimed = await db.immigrationCase.updateMany({
        where: row, data: { followUpAt: null, followUpBy: null },
      });
      if (!claimed.count) return;
      const scope = { caseId: row.id, workspaceId: row.workspaceId };
      const actor = row.followUpBy;
      try {
        ensure(actor && (await caseAccess(db, scope, actor)).prepare);
        const record = await db.immigrationCase.findUniqueOrThrow({
          where: { id: row.id }, include: loadCase,
        });
        await draft(db, scope, record, actor);
      } catch (error) {
        if (!(error instanceof CaseError)) throw error;
        await recordEvent(db, scope, "system", "Skipped scheduled draft. Check access, outstanding items and existing reminders.");
      }
    });
  }
}

export async function runOutbox(
  transport: typeof fetch = fetch,
  writeReceipt: InboxWriter = writeInbox,
  now = new Date(),
) {
  if (!pilotOn()) return;
  await runCaseWorkflow(now);
  await prepareScheduled(now);
  // An interrupted write never becomes evidence. The same operation can reconcile its object.
  const abandoned = await prisma.caseUpload.findMany({
    where: { status: "PENDING", leaseUntil: { lt: now } },
    take: 20,
  });
  for (const upload of abandoned)
    await prisma.$transaction(async (db) => {
      const failed = await db.caseUpload.updateMany({
        where: { id: upload.id, status: "PENDING", leaseUntil: { lt: now } },
        data: { status: "FAILED" },
      });
      if (failed.count)
        await recordEvent(
          db,
          { caseId: upload.caseId, workspaceId: upload.workspaceId },
          "system",
          "Storage confirmation timed out. Retry the same upload.",
        );
    });
  const pending = await prisma.caseReminder.findMany({
    where: { OR: [pendingReminder, { status: "DISPATCHING" }] },
    select: {
      id: true,
      workspaceId: true,
      caseId: true,
      status: true,
      leaseUntil: true,
    },
  });
  for (const r of pending) {
    const scope = { workspaceId: r.workspaceId, caseId: r.caseId };
    if (r.status === "DISPATCHING") {
      if (r.leaseUntil && r.leaseUntil < now)
        await prisma.$transaction(async (db) => {
          if (
            !(
              await db.caseReminder.updateMany({
                where: { id: r.id, status: r.status, leaseUntil: { lt: now } },
                data: { status: "UNKNOWN", sealedLink: null },
              })
            ).count
          )
            return;
          await db.caseAttempt.updateMany({
            where: { reminderId: r.id, status: "DISPATCHING" },
            data: { status: "UNKNOWN" },
          });
          await recordEvent(
            db,
            scope,
            "system",
            "Dispatch interrupted. Confirm outcome manually before resending.",
          );
        });
    } else if (r.status === "APPROVED")
      await dispatch(r.id, transport, writeReceipt);
    else
      await prisma.$transaction(async (db) => {
        if (
          !(await db.caseReminder.count({
            where: { id: r.id, status: r.status },
          }))
        )
          return;
        try {
          await valid(db, r.id);
        } catch (e) {
          if (e instanceof CaseError) await cancel(db, r.id, scope);
          else throw e;
        }
      });
  }
}
export function startOutbox() {
  let busy = false;
  async function poll() {
    if (busy) return;
    busy = true;
    try {
      await runOutbox();
    } catch {
      console.warn("Case outbox paused. Check database availability.");
    } finally {
      busy = false;
    }
  }
  setInterval(poll, 5000).unref();
}
const eventSchema = z.object({
  object: z.literal("whatsapp_business_account"),
  entry: z.array(
    z.object({
      id: z.string(),
      changes: z.array(
        z.object({
          field: z.literal("messages"),
          value: z.object({
            metadata: z.object({ phone_number_id: z.string() }),
            statuses: z
              .array(
                z.object({
                  id: z.string(),
                  recipient_id: z.string(),
                  status: z.enum(["sent", "delivered", "read", "failed"]),
                }),
              )
              .optional(),
          }),
        }),
      ),
    }),
  ),
});
export async function callback(raw: Buffer, signature: string) {
  const cfg = sandboxConfig();
  ensure(
    /^sha256=[a-f0-9]{64}$/.test(signature) &&
      timingSafeEqual(
        Buffer.from(signature.slice(7), "hex"),
        createHmac("sha256", cfg.secret).update(raw).digest(),
      ),
    "Invalid callback.",
    403,
  );
  const payload = eventSchema.parse(JSON.parse(raw.toString()));
  await prisma.$transaction(async (db) => {
    for (const entry of payload.entry)
      for (const { value } of entry.changes) {
        ensure(
          entry.id === cfg.account &&
            value.metadata.phone_number_id === cfg.phone,
        );
        for (const s of value.statuses ?? []) {
          ensure(s.recipient_id === cfg.to.slice(1));
          const r = await db.caseReminder.findFirst({
            where: {
              providerId: s.id,
              workspaceId: cfg.workspace,
              channel: "WHATSAPP",
              recipient: cfg.to,
            },
          });
          if (!r) continue;
          const key = hash(JSON.stringify([entry.id, s.id, s.status]));
          if (await db.caseDeliveryEvent.findUnique({ where: { key } }))
            continue;
          const status =
            s.status === "read" ? "DELIVERED" : s.status.toUpperCase();
          await db.caseDeliveryEvent.create({
            data: { key, reminderId: r.id, status },
          });
          if (
            r.status === "DELIVERED" ||
            r.status === status ||
            (r.status === "FAILED" && status !== "DELIVERED")
          )
            continue;
          await db.caseReminder.update({
            where: { id: r.id },
            data: {
              status,
              error:
                status === "FAILED"
                  ? "Provider reported failure. Prepare a new draft."
                  : null,
            },
          });
          await recordEvent(
            db,
            { workspaceId: r.workspaceId, caseId: r.caseId },
            "provider",
            "Authenticated message status " + status + ".",
          );
        }
      }
  });
}
