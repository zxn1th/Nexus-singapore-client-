import "server-only";
import { NextRequest, NextResponse } from "next/server";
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
import { AuthFailure, keepThisSessionAfterPasswordChange } from "@/lib/auth/server";

export const runtime = "nodejs";

function errorResponse(error: unknown) {
  if (error instanceof AuthFailure) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  const message = error instanceof Error ? error.message : "Admin operation failed";
  console.error("[ADMIN API ERROR]", error);
  return NextResponse.json({ error: message }, { status: 400 });
}

export async function GET(req: NextRequest) {
  try {
    const admin = await requireAdminUser();
    const { searchParams } = new URL(req.url);
    const tab = searchParams.get("tab") || "overview";

    if (tab === "overview") {
      const stats = await getAdminOverview();
      return NextResponse.json({ stats, adminEmail: admin.email, adminUid: admin.id });
    }

    if (tab === "users") {
      const search = searchParams.get("search") || undefined;
      const status = searchParams.get("status") || undefined;
      const sortByRaw = searchParams.get("sortBy");
      const sortBy = sortByRaw === "subscriptionExpiresAt" || sortByRaw === "email" || sortByRaw === "accessStatus" ? sortByRaw : "createdAt";
      const sortOrderRaw = searchParams.get("sortOrder");
      const sortOrder = sortOrderRaw === "asc" ? "asc" : "desc";
      const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
      const pageSize = Math.min(100, Math.max(1, parseInt(searchParams.get("pageSize") || "20", 10)));

      const data = await listUsersForAdmin({
        search,
        status,
        sortBy,
        sortOrder,
        page,
        limit: pageSize,
      });

      return NextResponse.json(data);
    }

    if (tab === "user") {
      const userId = searchParams.get("userId");
      if (!userId) {
        return NextResponse.json({ error: "userId query parameter is required" }, { status: 400 });
      }
      const data = await getUserDetailForAdmin(userId);
      return NextResponse.json(data);
    }

    if (tab === "audit") {
      const targetUserId = searchParams.get("targetUserId") || undefined;
      const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
      const pageSize = Math.min(100, Math.max(1, parseInt(searchParams.get("pageSize") || "50", 10)));

      const data = await listAuditLogs({ targetUserId, page, pageSize });
      return NextResponse.json(data);
    }

    if (tab === "payments") {
      const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
      const pageSize = Math.min(100, Math.max(1, parseInt(searchParams.get("pageSize") || "25", 10)));
      const search = searchParams.get("search") || undefined;
      const status = searchParams.get("status") || undefined;

      const data = await listAllInvoicesForAdmin({ page, pageSize, search, status });
      return NextResponse.json(data);
    }

    return NextResponse.json({ error: "Invalid tab" }, { status: 400 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const admin = await requireAdminUser();
    const body = ((await req.json().catch(() => ({}))) || {}) as Record<string, unknown>;
    const action = typeof body.action === "string" ? body.action : "";
    const userId = typeof body.userId === "string" ? body.userId : "";
    const note = typeof body.note === "string" ? body.note : undefined;
    const reason = typeof body.reason === "string" ? body.reason : undefined;
    const customExpiry = typeof body.customExpiry === "string" || typeof body.customExpiry === "number" ? body.customExpiry : undefined;

    if (!action || typeof action !== "string") {
      return NextResponse.json({ error: "Action is required" }, { status: 400 });
    }

    if (action === "sync-firebase") {
      const result = await syncFirebaseUsers();
      return NextResponse.json({ success: true, result });
    }

    if (action === "change-password") {
      const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : undefined;
      const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
      const result = await changeAdminPassword(admin.id, { currentPassword, newPassword });
      // The change ended every session of this account. This browser just proved the password, so it stays signed in.
      await keepThisSessionAfterPasswordChange();
      return NextResponse.json({ success: true, result });
    }

    if (!userId || typeof userId !== "string") {
      return NextResponse.json({ error: "Target userId is required" }, { status: 400 });
    }

    let result: unknown;

    switch (action) {
      case "approve": {
        const months = typeof body.months === "number" ? body.months : 1;
        result = await approveAndActivateUser(admin.id, userId, { note, reason, months });
        break;
      }
      case "reject": {
        result = await rejectUser(admin.id, userId, { reason: reason || note });
        break;
      }
      case "renew":
      case "custom-premium": {
        const months = typeof body.months === "number" ? body.months : undefined;
        const expiryDate = customExpiry ? new Date(customExpiry) : undefined;
        result = await renewUserSubscription(admin.id, userId, {
          months,
          customExpiry: expiryDate,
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
        return NextResponse.json({ error: `Unknown action: ${action}` }, { status: 400 });
      }
    }

    return NextResponse.json({ success: true, result });
  } catch (error) {
    return errorResponse(error);
  }
}
