import "server-only";
import type { NextRequest } from "next/server";
import { assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import {
  requireAdminUser,
  getAdminOverview,
  listUsersForAdmin,
  getUserDetailForAdmin,
  approveAndActivateUser,
  rejectUser,
  renewUserSubscription,
  revokeUserSubscription,
  suspendUser,
  unsuspendUser,
  banUser,
  unbanUser,
  updateUserNote,
  grantOrExtendTrial,
  listAuditLogs,
  syncFirebaseUsers,
  changeAdminPassword,
  listAllInvoicesForAdmin,
  deleteUserAccount,
} from "@/lib/auth/admin-service";
import { keepThisSessionAfterPasswordChange } from "@/lib/auth/server";

export const runtime = "nodejs";

function pagination(params: URLSearchParams, defaultSize: number) {
  const page = Number(params.get("page") || 1);
  const size = Number(params.get("pageSize") || defaultSize);
  return {
    page: Number.isSafeInteger(page) && page > 0 && page <= 21_474_836 ? page : 1,
    pageSize: Number.isSafeInteger(size) && size > 0 ? Math.min(size, 100) : defaultSize,
  };
}

export async function GET(req: NextRequest) {
  try {
    const admin = await requireAdminUser();
    const { searchParams } = new URL(req.url);
    const tab = searchParams.get("tab") || "overview";

    if (tab === "overview") {
      const stats = await getAdminOverview();
      return json({ stats, adminEmail: admin.email, adminUid: admin.id });
    }

    if (tab === "users") {
      const search = searchParams.get("search") || undefined;
      const status = searchParams.get("status") || undefined;
      const sortByRaw = searchParams.get("sortBy");
      const sortBy = sortByRaw === "subscriptionExpiresAt" || sortByRaw === "email" || sortByRaw === "accessStatus" ? sortByRaw : "createdAt";
      const sortOrderRaw = searchParams.get("sortOrder");
      const sortOrder = sortOrderRaw === "asc" ? "asc" : "desc";
      const { page, pageSize } = pagination(searchParams, 20);

      const data = await listUsersForAdmin({
        search,
        status,
        sortBy,
        sortOrder,
        page,
        limit: pageSize,
      });

      return json(data);
    }

    if (tab === "user") {
      const userId = searchParams.get("userId");
      if (!userId) {
        return json({ error: "userId query parameter is required" }, 400);
      }
      const data = await getUserDetailForAdmin(userId);
      return json(data);
    }

    if (tab === "audit") {
      const targetUserId = searchParams.get("targetUserId") || undefined;
      const { page, pageSize } = pagination(searchParams, 50);

      const data = await listAuditLogs({ targetUserId, page, pageSize });
      return json(data);
    }

    if (tab === "payments") {
      const { page, pageSize } = pagination(searchParams, 25);
      const search = searchParams.get("search") || undefined;
      const status = searchParams.get("status") || undefined;

      const data = await listAllInvoicesForAdmin({ page, pageSize, search, status });
      return json(data);
    }

    return json({ error: "Invalid tab" }, 400);
  } catch (error) {
    return failure(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    assertOrigin(req);
    const admin = await requireAdminUser();
    const body = await readJson<Record<string, unknown>>(req);
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Invalid action." }, 400);
    const action = typeof body.action === "string" ? body.action : "";
    const userId = typeof body.userId === "string" ? body.userId : "";
    const note = typeof body.note === "string" ? body.note : undefined;
    const reason = typeof body.reason === "string" ? body.reason : undefined;
    if (body.customExpiry != null && typeof body.customExpiry !== "string" && typeof body.customExpiry !== "number") {
      return json({ error: "Invalid expiration date." }, 400);
    }
    if (body.months != null && typeof body.months !== "number") return json({ error: "Invalid subscription duration." }, 400);
    const customExpiry = body.customExpiry == null ? undefined : new Date(body.customExpiry);

    if (!action || typeof action !== "string") {
      return json({ error: "Action is required" }, 400);
    }

    if (action === "sync-firebase") {
      const result = await syncFirebaseUsers();
      return json({ success: true, result });
    }

    if (action === "change-password") {
      const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : undefined;
      const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
      const result = await changeAdminPassword(admin.id, { currentPassword, newPassword });
      // The change ended every session of this account. This browser just proved the password, so it stays signed in.
      await keepThisSessionAfterPasswordChange();
      return json({ success: true, result });
    }

    if (!userId || typeof userId !== "string") {
      return json({ error: "Target userId is required" }, 400);
    }

    let result: unknown;

    switch (action) {
      case "approve": {
        const months = typeof body.months === "number" ? body.months : 1;
        result = await approveAndActivateUser(admin.id, userId, { note, reason, months, customExpiry });
        break;
      }
      case "reject": {
        result = await rejectUser(admin.id, userId, { reason: reason || note });
        break;
      }
      case "renew":
      case "custom-premium": {
        const months = typeof body.months === "number" ? body.months : undefined;
        result = await renewUserSubscription(admin.id, userId, {
          months,
          customExpiry,
          note: note || reason,
          reason,
        });
        break;
      }
      case "revoke": {
        result = await revokeUserSubscription(admin.id, userId, { reason: reason || note });
        break;
      }
      case "suspend": {
        result = await suspendUser(admin.id, userId, { reason: reason || note });
        break;
      }
      case "unsuspend": {
        result = await unsuspendUser(admin.id, userId, { note });
        break;
      }
      case "ban": {
        result = await banUser(admin.id, userId, { reason: reason || note });
        break;
      }
      case "unban": {
        result = await unbanUser(admin.id, userId, { note });
        break;
      }
      case "note": {
        result = await updateUserNote(admin.id, userId, note || "");
        break;
      }
      case "extend-trial":
      case "grant-trial": {
        const hours = typeof body.hours === "number" ? body.hours : 72;
        const trialReason = (typeof body.reason === "string" ? body.reason : "") || (typeof body.note === "string" ? body.note : "") || "Manual trial grant/extension by administrator";
        result = await grantOrExtendTrial(admin.id, userId, { hours, reason: trialReason });
        break;
      }
      case "delete":
      case "delete-user": {
        result = await deleteUserAccount(admin.id, userId);
        break;
      }
      default: {
        return json({ error: `Unknown action: ${action}` }, 400);
      }
    }

    return json({ success: true, result });
  } catch (error) {
    return failure(error);
  }
}
