import { expired } from "./dates";
import { z } from "zod";
import { prisma } from "../../prisma";
import { evaluateSubscription } from "../../auth/subscription";
import {
  caseAccess,
  ensure,
  memberAccess,
  localMode,
  fixtureMode,
  storageMode,
  isAdmin,
  recordEvent,
  changeContent,
  cancelPending,
  pendingReminder,
  stale,
  type Actor,
  type Tx,
  type Scope,
} from "./policy";
import {
  packMatchesOrigin,
  loadCase,
  loadSummary,
  loadDetail,
  currentItems,
  isAffected,
  sampleList,
  detail,
  summary,
} from "./rules";
import { profileSchema, suggestedItems } from "./profile";
import { localAIEnabled } from "./assistant-model";
import { issue, flagIssues, checkSession } from "./intake";
import { draft, decide } from "./delivery";
import { original } from "./pack";
import { kskConsultant, kskDemoAvailable, kskDemoTemplate, kskWorkflowAvailable, kskPeriod } from "./ksk";
import { openKskInboxLink } from "./ksk-workflow";
import { approveReviewPack, prepareReviewPack, requireReviewApproval } from "./review-approval";
import { enqueueWorkflow } from "./workflow-jobs";
import { publishedTemplates, templateSchema } from "./ksk-template";
import type { Dashboard, ActionResult, ChecklistInput } from "./types";
import type { EvidenceFact, EvidencePage } from "./evidence";

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,120}$/);
const plain = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\p{Cc}\p{Cf}]+$/u);
const create = z.object({
  reference: plain(50),
  applicant: plain(120),
  ownerId: id,
  consultantId: id.optional(),
  templateVersion: z.string().max(50).optional(),
  channel: z.enum(["EMAIL", "WHATSAPP"]),
  contact: plain(180),
  route: z.literal("EP"),
  family: z.literal(false),
  workflow: z.literal("ksk-demo").optional(),
});
const manualCollection = new Set(["questionnaire", "link", "schedule", "draft"]);
const checklist = z
  .array(
    z.object({
      label: plain(80).refine((s) => !/[{}]|https?:|www\./i.test(s)),
      applicable: z.boolean(),
      required: z.boolean(),
      category: z.enum(["OFFICIAL", "SUPPORTING", "OPTIONAL"]),
      source: plain(180),
      checkedAt: z.string().date(),
    }),
  )
  .min(1)
  .max(18);
async function snapshot(
  db: Tx,
  scope: Scope,
  items: ChecklistInput[],
  checklistVersion: number,
) {
  ensure(
    items.some((i) => i.applicable && i.required) &&
      items.every((i) => i.category !== "OPTIONAL" || !i.required) &&
      new Set(items.map((i) => i.label.toLowerCase())).size === items.length,
    "Use distinct items and at least one applicable requirement.",
    400,
  );
  await db.checklistItem.createMany({
    data: items.map((item, position) => ({
      ...scope,
      ...item,
      checklistVersion,
      position,
    })),
  });
}
export async function dashboard(
  a: Actor,
  selectedId?: string,
): Promise<Dashboard> {
  const { workspaceId, userId } = a;
  return prisma.$transaction(async (db) => {
    const member = await memberAccess(db, workspaceId, userId, true);
    const admin = isAdmin(member.role),
      enabled = !!member.workspace.immigration?.enabled;
    const where = { workspaceId, assignments: { some: { userId } } };
    const fixtureWorkflow = kskDemoAvailable(workspaceId);
    const workflowEnabled = enabled && kskWorkflowAvailable(workspaceId);
    const templates = publishedTemplates(member.workspace.immigration?.kskTemplates);
    const members = admin || workflowEnabled
      ? (
          await db.workspaceMember.findMany({
            where: { workspaceId, status: "ACTIVE" },
            include: { user: true },
          })
        )
          .filter(
            (m) =>
              m.user.accountStatus === "ACTIVE" &&
              evaluateSubscription(m.user).isAllowed,
          )
          .map((m) => ({
            id: m.userId,
            admin: isAdmin(m.role),
            name: m.user.displayName || m.user.username || "Staff",
          }))
      : [];
    const cases = enabled
      ? await db.immigrationCase.findMany({
          where,
          include: { ...loadSummary, reminders: {
            orderBy: { createdAt: "desc" }, take: 1,
            select: { status: true, createdAt: true },
          } },
          orderBy: { updatedAt: "desc" },
        })
      : [];
    const selected =
      enabled && selectedId
        ? await db.immigrationCase.findFirst({
            where: { ...where, id: selectedId },
            include: loadDetail,
          })
        : null;
    ensure(!selectedId || selected);
    return {
      workspaceName: a.workspaceName,
      userName: a.name,
      userId,
      admin,
      enabled,
      local: localMode(),
      localAI: localAIEnabled(),
      kskDemo: workflowEnabled && (fixtureWorkflow || !!templates.length),
      canApproveTemplate: workflowEnabled && admin,
      kskTemplates: workflowEnabled ? [
        ...(fixtureWorkflow ? [{ version: kskDemoTemplate.version, label: "Synthetic sample checklist" }] : []),
        ...templates.map(({ template }) => ({
          version: template.version, label: "Consultant-approved checklist",
        })),
      ] : [],
      storage:
        storageMode() === "local"
          ? "Private local storage"
          : "Restricted Drive sandbox",
      scanner: fixtureMode()
        ? "Synthetic files only · No malware scan"
        : "ClamAV required",
      delivery: localMode()
        ? "Local test inbox"
        : "Approval required · Sandbox only",
      members,
      cases: cases.map(summary),
      selected: selected ? detail(selected, { ...a, admin }) : null,
    };
  });
}
export async function command(a: Actor, input: unknown): Promise<ActionResult> {
  const { workspaceId, userId } = a;
  const data = z.record(z.string(), z.unknown()).parse(input);
  const action = z.string().parse(data.action);
  // Check original availability outside SQLite. A fresh revision and role check follows inside the transaction.
  if (action === "verify" || action === "export" || action === "approve-pack" || action === "ksk-sign-off") {
    const scope = { workspaceId, caseId: id.parse(data.caseId) };
    ensure((await caseAccess(prisma, scope, userId)).review);
    const docs = await prisma.caseDocument.findMany({
      where: {
        ...scope,
        ...(action === "verify"
          ? { id: id.parse(data.documentId) }
          : { verifiedAt: { not: null } }),
      },
      include: { item: true },
    });
    for (const d of docs.filter((d) => d.id === d.item.currentId))
      await original(d);
  }
  return prisma.$transaction(async (db): Promise<ActionResult> => {
    const member = await memberAccess(
      db,
      workspaceId,
      userId,
      action === "settings",
    );
    if (action === "settings") {
      ensure(isAdmin(member.role));
      const enabled = z.boolean().parse(data.enabled);
      const update = { enabled, updatedBy: userId };
      await db.immigrationSettings.upsert({
        where: { workspaceId },
        create: { workspaceId, ...update },
        update,
      });
      await db.immigrationSettingsEvent.create({
        data: { workspaceId, actorId: userId, enabled },
      });
      if (!enabled) {
        await db.caseWorkflowJob.updateMany({
          where: { workspaceId, status: { in: ["PENDING", "RUNNING", "FAILED"] } },
          data: { status: "CANCELLED", leaseUntil: null, lastError: "Workspace workflow disabled." },
        });
        await db.caseReviewApproval.updateMany({
          where: { workspaceId, revokedAt: null }, data: { revokedAt: new Date() },
        });
        await db.caseUploadGrant.updateMany({
          where: { workspaceId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await db.immigrationCase.updateMany({
          where: { workspaceId, followUpAt: { not: null } },
          data: { followUpAt: null, followUpBy: null },
        });
        await db.caseReminder.updateMany({
          where: {
            workspaceId,
            ...pendingReminder,
          },
          data: { sealedLink: null, status: "CANCELLED" },
        });
      }
      return { ok: true };
    }
    if (action === "approve-template") {
      ensure(isAdmin(member.role) && kskWorkflowAvailable(workspaceId));
      const template = templateSchema.parse(data.template);
      const existing = publishedTemplates(member.workspace.immigration?.kskTemplates);
      ensure(template.version !== kskDemoTemplate.version && !existing.some(entry => entry.template.version === template.version),
        "This template version already exists. Use a new version to make changes.", 409);
      await db.immigrationSettings.update({
        where: { workspaceId },
        data: { kskTemplates: [...existing, { template, approvedBy: userId, approvedAt: new Date().toISOString() }] },
      });
      return { ok: true };
    }
    if (action === "create") {
      const { reference, applicant, contact, ownerId, channel, workflow, consultantId, templateVersion } = create.parse(data);
      ensure(isAdmin(member.role) || workflow);
      const consultant = workflow ? consultantId ?? kskConsultant : null;
      const template = !templateVersion || templateVersion === kskDemoTemplate.version ? kskDemoTemplate :
        publishedTemplates(member.workspace.immigration?.kskTemplates).find(entry => entry.template.version === templateVersion)?.template;
      ensure(template, "Select an approved case template.", 400);
      ensure(
        channel === "EMAIL"
          ? z.string().email().safeParse(contact).success
          : /^\+[1-9]\d{7,14}$/.test(contact),
        "Check the email or international phone number.",
        400,
      );
      if (workflow) ensure(kskWorkflowAvailable(workspaceId) &&
        (kskDemoAvailable(workspaceId) || (consultantId && template.version !== kskDemoTemplate.version)) &&
        channel === "EMAIL" && /@example\.test$/i.test(contact), "Use a fictional @example.test email for KSK demo cases.", 403);
      await memberAccess(db, workspaceId, ownerId);
      if (consultant) {
        const reviewer = await memberAccess(db, workspaceId, consultant);
        ensure(isAdmin(reviewer.role), "Select an active workspace consultant.", 403);
        ensure(isAdmin(member.role) || ownerId === userId, "Staff must create a case that they own.", 403);
      }
      const c = await db.immigrationCase.create({
        data: { workspaceId, reference, applicant, contact, channel, ownerId, ...(workflow && {
          kskVersion: template.version, kskTemplate: template, consultantId: consultant, confirmedAt: new Date(), confirmedBy: consultant,
        }) },
      });
      const scope = { workspaceId, caseId: c.id };
      for (const assigned of new Set([userId, ownerId, ...(consultant ? [consultant] : [])]))
        await db.caseAssignment.create({
          data: { ...scope, userId: assigned, role: workflow && assigned !== consultant ? "PREPARER" : "BOTH" },
        });
      if (workflow) {
        await snapshot(db, scope, template.checklist, 1);
        await recordEvent(db, scope, userId, `Created a ${template.version} case and assigned staff.`);
        await recordEvent(db, scope, "system", `Generated the checklist from version ${template.version}.`);
        await enqueueWorkflow(db, scope, c.revision, "PREPARE_INTAKE");
        return { ok: true, caseId: c.id };
      }
      await snapshot(db, scope, sampleList(), 1);
      await recordEvent(
        db,
        scope,
        userId,
        "Created individual EP case and assigned staff. Checklist pending.",
      );
      return { ok: true, caseId: c.id };
    }
    const caseId = id.parse(data.caseId),
      scope = { workspaceId, caseId };
    const actor = await caseAccess(db, scope, userId);
    const c = await db.immigrationCase.findUnique({
      where: { workspaceId_id: { workspaceId, id: caseId } },
      include: loadCase,
    });
    ensure(c);
    ensure(c.revision === data.revision, stale, 409);
    if (c.kskVersion) {
      ensure(kskWorkflowAvailable(workspaceId));
      ensure(!manualCollection.has(action), "Use the KSK test inbox for this case's automated collection.", 409);
    }
    const change = () => changeContent(db, scope, c.revision);
    const log = (message: string) => recordEvent(db, scope, userId, message);
    const result = { ok: true as const, caseId };
    const items = currentItems(c);
    switch (action) {
      case "assign": {
        ensure(actor.admin);
        const assigned = id.parse(data.userId);
        const role = z
          .enum(["PREPARER", "REVIEWER", "BOTH", "REMOVE"])
          .parse(data.role);
        if (c.kskVersion && assigned === (c.consultantId ?? kskConsultant)) ensure(role === "BOTH", "The pilot consultant must retain collection and review access.", 409);
        const key = { ...scope, userId: assigned };
        ensure(
          assigned !== c.ownerId || role !== "REMOVE",
          "The assigned owner must retain access.",
          409,
        );
        if (role === "REMOVE") {
          if (assigned === userId) {
            const successors = await db.workspaceMember.findMany({
              where: {
                workspaceId,
                userId: { in: c.assignments.map((a) => a.userId).filter((id) => id !== assigned) },
                status: "ACTIVE",
                role: { in: ["OWNER", "ADMIN"] },
                user: { accountStatus: "ACTIVE" },
              },
              include: { user: true },
            });
            ensure(
              successors.some((m) => evaluateSubscription(m.user).isAllowed),
              "Assign another active workspace admin before removing yourself.",
              409,
            );
          }
          await db.caseAssignment.deleteMany({ where: key });
        } else {
          await memberAccess(db, workspaceId, assigned);
          await db.caseAssignment.upsert({
            where: { workspaceId_caseId_userId: key },
            create: { ...key, role },
            update: { role },
          });
        }
        if (role === "REMOVE" || role === "REVIEWER")
          await db.caseUploadGrant.updateMany({
            where: { ...scope, issuedBy: assigned, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        await change();
        await log(
          "Staff access for " +
            assigned +
            " changed to " +
            role.toLowerCase() +
            ".",
        );
        break;
      }
      case "checklist":
      case "confirm": {
        ensure(actor.review);
        ensure(
          !c.confirmedAt,
          "This checklist has already been confirmed.",
          409,
        );
        await change();
        if (action === "confirm") {
          ensure(
            items.some((i) => i.applicable && i.required),
            "At least one requirement must apply.",
            400,
          );
          await db.immigrationCase.update({
            where: { id: caseId },
            data: { confirmedAt: new Date(), confirmedBy: userId },
          });
          await log("Confirmed checklist v" + c.checklistVersion + ".");
        } else {
          await snapshot(
            db,
            scope,
            checklist.parse(data.items),
            c.checklistVersion + 1,
          );
          await db.immigrationCase.update({
            where: { id: caseId },
            data: { checklistVersion: { increment: 1 } },
          });
          await log(
            "Saved checklist v" +
              (c.checklistVersion + 1) +
              " for confirmation.",
          );
        }
        break;
      }
      case "questionnaire":
      case "link": {
        ensure(actor.prepare);
        const { link } = await issue(
          db,
          c,
          userId,
          z.array(id).min(1).max(18).optional().parse(data.itemIds),
          action === "questionnaire",
        );
        return { ...result, link };
      }
      case "revoke": {
        ensure(actor.prepare || actor.admin);
        const grantId = id.parse(data.grantId);
        ensure(
          (
            await db.caseUploadGrant.updateMany({
              where: { ...scope, id: grantId, revokedAt: null },
              data: { revokedAt: new Date() },
            })
          ).count,
        );
        await cancelPending(db, scope, grantId);
        await log("Revoked an upload link and its session.");
        break;
      }
      case "resolve": {
        ensure(actor.review);
        const findingId = id.parse(data.findingId);
        const reason = z.string().trim().min(5).max(1000).parse(data.reason);
        ensure(
          (
            await db.caseFinding.updateMany({
              where: { ...scope, id: findingId, resolvedAt: null },
              data: { reason, resolvedAt: new Date(), resolvedBy: userId },
            })
          ).count,
        );
        await change();
        await log("Resolved a finding with a recorded decision.");
        break;
      }
      case "transcribe":
      case "verify": {
        ensure(actor.review && c.confirmedAt);
        const documentId = id.parse(data.documentId);
        const item = items.find(
          (i) => i.applicable && i.currentId === documentId,
        );
        const doc = item?.documents.find((d) => d.id === documentId);
        ensure(
          item && doc && !item.uploads.length,
          "This version is unavailable or being replaced.",
          409,
        );
        await change();
        if (action === "verify") {
          ensure(
            !doc.verifiedAt && !expired(doc.expiresOn) && !isAffected(c, documentId),
            "Resolve the flagged evidence before verification.",
            409,
          );
          await db.caseDocument.update({
            where: { id: documentId },
            data: { verifiedAt: new Date(), verifiedBy: userId },
          });
          await log("Verified " + item.label + " v" + doc.version + ".");
        } else {
          const page = z
            .number()
            .int()
            .min(1)
            .max((doc.pages as EvidencePage[]).length)
            .parse(data.page);
          const text = z.string().trim().min(1).max(2000).parse(data.text);
          const facts = [
            ...(doc.facts as EvidenceFact[]),
            {
              field: "transcription",
              page,
              value: text,
              excerpt: text,
              confidence: 1,
              method: "MANUAL",
            },
          ];
          await db.caseDocument.update({
            where: { id: documentId },
            data: { facts, verifiedAt: null, verifiedBy: null },
          });
          await flagIssues(db, scope, documentId, []);
          await log(
            `Added manual transcription for ${item.label} v${doc.version}, page ${page}.`,
          );
        }
        break;
      }
      case "schedule": {
        ensure(actor.prepare && c.confirmedAt);
        const hours = z.union([z.literal(0), z.literal(24), z.literal(48), z.literal(72)]).parse(data.hours);
        ensure(!hours || summary(c).missing, "There are no outstanding documents.", 409);
        const when = hours ? new Date(Date.now() + hours * 3600000) : null;
        await db.immigrationCase.update({
          where: { id: caseId },
          data: { followUpAt: when, followUpBy: hours ? userId : null },
        });
        await log(when ? "Scheduled a reminder draft for " + when.toISOString() : "Cancelled the scheduled draft.");
        break;
      }
      case "draft":
        ensure(actor.prepare);
        return { ...result, link: await draft(db, scope, c, userId) };
      case "cancel":
      case "edit":
      case "approve":
      case "reject":
      case "reconcile":
      case "retry":
        await decide(
          db,
          scope,
          userId,
          action,
          id.parse(data.reminderId),
          action === "edit"
            ? z.string().trim().min(1).max(1200).parse(data.text)
            : action === "reconcile"
              ? z.string().trim().min(8).max(500).parse(data.reason)
              : undefined,
        );
        break;
      case "prepare-pack": {
        ensure(actor.review);
        const packId = await prepareReviewPack(db, scope, c, userId);
        ensure(packId, "Finish reviewing the current evidence before preparing a draft.", 409);
        return { ...result, packId };
      }
      case "export": {
        ensure(actor.review && summary(c).ready);
        const pack = await db.caseExport.findFirst({
          where: { ...scope, revision: c.revision, approval: { is: { revokedAt: null } } },
          orderBy: { createdAt: "desc" },
        });
        ensure(pack && packMatchesOrigin(pack.manifest), "Approve the current review pack before export.", 409);
        await requireReviewApproval(db, scope, c.revision, pack.id);
        return { ...result, packId: pack.id };
      }
      case "retry-workflow": {
        ensure(actor.review || actor.prepare);
        const retry = await db.caseWorkflowJob.updateMany({
          where: { ...scope, id: id.parse(data.jobId), status: "FAILED", revision: c.revision },
          data: { status: "PENDING", dueAt: new Date(), attempts: 0, lastError: null, leaseUntil: null },
        });
        ensure(retry.count, "This task is no longer available for retry.", 409);
        await log("Queued a failed workflow task for retry.");
        break;
      }
      case "ksk-inbox-link":
        ensure(c.kskVersion && actor.prepare);
        return { ...result, link: await openKskInboxLink(db, scope, id.parse(data.reminderId)) };
      case "ksk-renew-link": {
        ensure(c.kskVersion && actor.review && userId === (c.consultantId ?? kskConsultant));
        ensure(await db.caseDeliveryEvent.count({
          where: { status: "TEST_INBOX", reminder: { ...scope, status: "DELIVERED" } },
        }), "Approve the initial intake draft before issuing a replacement link.", 409);
        const { link } = await issue(db, c, userId, undefined, false, new Date(Date.now() + kskPeriod));
        return { ...result, link };
      }
      case "ksk-sign-off":
      case "approve-pack":
        await approveReviewPack(db, scope, { ...c, consultantId: c.consultantId ?? (c.kskVersion ? kskConsultant : null) }, userId, id.parse(data.packId));
        break;
      default:
        ensure(false, "Unsupported case action.", 400);
    }
    return result;
  });
}

// Applicant access is scoped to a single untouched proposal. Never replace staff edits.
export async function submitProfile(cookie: string, input: unknown) {
  const profile = profileSchema.parse(input);
  return prisma.$transaction(async db => {
    const { g, scope, questionnaire } = await checkSession(db, cookie);
    ensure(questionnaire);
    await changeContent(db, scope, g.record.revision);
    await snapshot(db, scope, [...sampleList(), ...suggestedItems(profile)], 2);
    await db.immigrationCase.update({
      where: { id: scope.caseId },
      data: { checklistVersion: 2, intakeProfile: profile },
    });
    await db.caseUploadGrant.updateMany({
      where: { ...scope, revokedAt: null }, data: { revokedAt: new Date() },
    });
    await recordEvent(db, scope, "applicant", "Completed the questionnaire. Review the proposed checklist.");
    return { ok: true };
  });
}
