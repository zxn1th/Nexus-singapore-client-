"use client";
import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import {
  Users,
  Clock,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Ban,
  Search,
  RefreshCw,
  ArrowUpRight,
  ChevronRight,
  ChevronLeft,
  Copy,
  Check,
  X,
  History,
  Key,
  Cloud,
  ShieldCheck,
  CreditCard,
  Receipt,
  ExternalLink,
  DollarSign,
  Calendar,
  Sparkles,
  UserCheck,
  UserX,
  Trash2,
} from "lucide-react";
import { NexusMark } from "@/components/nexus/Primitives";
import { MIN_PASSWORD_LENGTH, passwordProblem } from "@/lib/auth/password-policy";

interface OverviewStats {
  totalUsers: number;
  pendingApprovals: number;
  activeSubscriptions: number;
  expiringSoon: number;
  expiredSubscriptions: number;
  suspendedOrBanned: number;
  rejectedUsers: number;
  activeTrials?: number;
  expiredTrials?: number;
  totalRevenueCents?: number;
  totalPaidInvoicesCount?: number;
  stripePayingUsersCount?: number;
}

interface AdminUserRow {
  id: string;
  firebaseUid?: string;
  email: string | null;
  name: string | null;
  displayName?: string | null;
  createdAt: string;
  lastLoginAt?: string | null;
  accessStatus: string;
  subscriptionStatus: string;
  subscriptionStartedAt: string | null;
  subscriptionExpiresAt: string | null;
  subscriptionPlan: string | null;
  approvedAt: string | null;
  approvedBy: string | null;
  accessReason: string | null;
  isAdmin: boolean;
  workspacesCount: number;
  isExpiringSoon?: boolean;
  isSubscriptionValid?: boolean;
  daysRemaining?: number | null;
  effectiveStatus?: string;
  trialStatus?: string;
  trialStartedAt?: string | null;
  trialEndsAt?: string | null;
  trialSecondsRemaining?: number | null;
  trialGrantedBy?: string | null;
  trialReason?: string | null;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  stripePriceId?: string | null;
  stripeCurrentPeriodEnd?: string | null;
  stripeCancelAtPeriodEnd?: boolean;
  totalPaidCents?: number;
  stripeInvoices?: AdminStripeInvoice[];
}

interface AdminStripeInvoice {
  id: string;
  stripeInvoiceId: string;
  stripeSubscriptionId?: string | null;
  stripeCustomerId?: string | null;
  amountPaidCents: number;
  amountDueCents: number;
  currency: string;
  status: string;
  hostedInvoiceUrl?: string | null;
  invoicePdfUrl?: string | null;
  periodStart?: string | null;
  periodEnd?: string | null;
  paidAt?: string | null;
  failureReason?: string | null;
  createdAt: string;
}

interface AdminInvoiceItem extends AdminStripeInvoice {
  user?: {
    id: string;
    email: string;
    displayName: string | null;
    username: string | null;
    accessStatus: string;
    subscriptionStatus: string;
    subscriptionExpiresAt: string | null;
  } | null;
}

interface AuditLogEntry {
  id: string;
  actorId: string;
  targetUserId: string;
  action: string;
  previousAccessStatus: string | null;
  newAccessStatus: string | null;
  previousSubscriptionStatus: string | null;
  newSubscriptionStatus: string | null;
  previousExpiresAt: string | null;
  newExpiresAt: string | null;
  reason: string | null;
  createdAt: string;
}

interface FirebaseUserRecord {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  displayName: string | null;
  disabled: boolean;
  creationTime?: string;
  lastSignInTime?: string;
  providers: string[];
}

interface AdminDashboardProps {
  adminEmail: string | null;
  adminUid: string;
}

export default function AdminDashboard({ adminEmail, adminUid }: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<"users" | "payments" | "firebase" | "audit">("users");
  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);

  // Users filter state
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [totalUsersCount, setTotalUsersCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [sortBy] = useState<string>("createdAt");
  const [sortOrder] = useState<"asc" | "desc">("desc");
  const [loadingUsers, setLoadingUsers] = useState(false);

  // Payments / Invoices state
  const [invoices, setInvoices] = useState<AdminInvoiceItem[]>([]);
  const [totalInvoicesCount, setTotalInvoicesCount] = useState(0);
  const [invoicesTotalPages, setInvoicesTotalPages] = useState(1);
  const [invoicesPage, setInvoicesPage] = useState(1);
  const [invoicesSearch, setInvoicesSearch] = useState("");
  const [invoicesStatusFilter, setInvoicesStatusFilter] = useState<string>("ALL");
  const [loadingInvoices, setLoadingInvoices] = useState(false);

  // Detail drawer state
  const [selectedUser, setSelectedUser] = useState<AdminUserRow | null>(null);
  const [selectedUserFirebase, setSelectedUserFirebase] = useState<FirebaseUserRecord | null>(null);
  const [userAuditLogs, setUserAuditLogs] = useState<AuditLogEntry[]>([]);
  const [adminNote, setAdminNote] = useState("");
  const [savingNote, setSavingNote] = useState(false);

  // Global audit logs state
  const [globalAuditLogs, setGlobalAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);

  // Firebase sync state
  const [isSyncingFirebase, setIsSyncingFirebase] = useState(false);
  const [firebaseSyncMsg, setFirebaseSyncMsg] = useState<string | null>(null);

  // Admin Change Password Modal state
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [isSavingPassword, setIsSavingPassword] = useState(false);

  // Action modal state
  const [actionModal, setActionModal] = useState<{
    action: "approve" | "reject" | "renew" | "revoke" | "suspend" | "unsuspend" | "ban" | "unban" | "extend-trial" | "delete";
    user: AdminUserRow;
  } | null>(null);
  const [actionReason, setActionReason] = useState("");
  const [extendHours, setExtendHours] = useState(72);
  const [renewType, setRenewType] = useState<"1m" | "3m" | "6m" | "12m" | "lifetime" | "custom">("1m");
  const [renewMonths, setRenewMonths] = useState<number>(1);
  const [renewCustomExpiry, setRenewCustomExpiry] = useState<string>("");
  const [isExecutingAction, setIsExecutingAction] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Load overview stats
  const fetchStats = useCallback(async () => {
    setLoadingStats(true);
    try {
      const res = await fetch("/api/admin?tab=overview", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { stats: OverviewStats };
        setStats(data.stats);
      }
    } catch (err) {
      console.error("Failed to load overview stats", err);
    } finally {
      setLoadingStats(false);
    }
  }, []);

  // Load paginated users
  const fetchUsers = useCallback(async () => {
    setLoadingUsers(true);
    try {
      const params = new URLSearchParams({
        tab: "users",
        page: page.toString(),
        pageSize: "15",
        sortBy,
        sortOrder,
      });
      if (search.trim()) params.set("search", search.trim());
      if (statusFilter !== "ALL") params.set("status", statusFilter);

      const res = await fetch(`/api/admin?${params.toString()}`, { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { users: AdminUserRow[]; total: number; totalPages: number };
        setUsers(data.users);
        setTotalUsersCount(data.total);
        setTotalPages(data.totalPages);
      }
    } catch (err) {
      console.error("Failed to load users", err);
    } finally {
      setLoadingUsers(false);
    }
  }, [page, search, statusFilter, sortBy, sortOrder]);

  // Load audit logs
  const fetchAuditLogs = useCallback(async () => {
    setLoadingAudit(true);
    try {
      const res = await fetch("/api/admin?tab=audit&pageSize=50", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { logs: AuditLogEntry[] };
        setGlobalAuditLogs(data.logs);
      }
    } catch (err) {
      console.error("Failed to load audit logs", err);
    } finally {
      setLoadingAudit(false);
    }
  }, []);

  // Load paginated invoices (payments tab)
  const fetchInvoices = useCallback(async () => {
    setLoadingInvoices(true);
    try {
      const params = new URLSearchParams({
        tab: "payments",
        page: invoicesPage.toString(),
        pageSize: "20",
      });
      if (invoicesSearch.trim()) params.set("search", invoicesSearch.trim());
      if (invoicesStatusFilter !== "ALL") params.set("status", invoicesStatusFilter);

      const res = await fetch(`/api/admin?${params.toString()}`, { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { invoices: AdminInvoiceItem[]; total: number; totalPages: number };
        setInvoices(data.invoices);
        setTotalInvoicesCount(data.total);
        setInvoicesTotalPages(data.totalPages);
      }
    } catch (err) {
      console.error("Failed to load invoices", err);
    } finally {
      setLoadingInvoices(false);
    }
  }, [invoicesPage, invoicesSearch, invoicesStatusFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchStats();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchStats]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (activeTab === "users") {
        void fetchUsers();
      } else if (activeTab === "payments") {
        void fetchInvoices();
      } else if (activeTab === "audit") {
        void fetchAuditLogs();
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [activeTab, fetchUsers, fetchAuditLogs, fetchInvoices]);

  // View user details
  const openUserDetail = async (user: AdminUserRow) => {
    setSelectedUser(user);
    setSelectedUserFirebase(null);
    setAdminNote(user.accessReason || "");
    try {
      const res = await fetch(`/api/admin?tab=user&userId=${encodeURIComponent(user.id)}`, { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as {
          user: AdminUserRow;
          auditLogs?: AuditLogEntry[];
          auditHistory?: AuditLogEntry[];
          firebaseUser?: FirebaseUserRecord | null;
        };
        setSelectedUser(data.user);
        setUserAuditLogs(data.auditLogs || data.auditHistory || []);
        if (data.firebaseUser) {
          setSelectedUserFirebase(data.firebaseUser);
        }
      }
    } catch (err) {
      console.error("Failed to fetch user details", err);
    }
  };

  // Sync users with Firebase Auth
  const handleSyncFirebase = async () => {
    setIsSyncingFirebase(true);
    setFirebaseSyncMsg(null);
    try {
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync-firebase" }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        error?: string;
        result?: { importedCount: number; updatedCount: number; totalFirebaseUsers: number; error?: string; hasServiceAccount?: boolean };
      };
      if (!res.ok) throw new Error(data.error || "Firebase sync failed");
      const r = data.result;
      if (r?.error) {
        setFirebaseSyncMsg(`Notice: ${r.error}`);
        setTimeout(() => setFirebaseSyncMsg(null), 10000);
      } else {
        setFirebaseSyncMsg(
          `Firebase Sync Complete: ${r?.importedCount || 0} new imported, ${r?.updatedCount || 0} updated (${r?.totalFirebaseUsers || 0} in Firebase).`
        );
        setTimeout(() => setFirebaseSyncMsg(null), 6000);
      }
      void fetchStats();
      void fetchUsers();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Firebase sync failed.";
      setFirebaseSyncMsg(`Sync Error: ${msg}`);
      setTimeout(() => setFirebaseSyncMsg(null), 8000);
    } finally {
      setIsSyncingFirebase(false);
    }
  };

  // Change Admin Password
  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = passwordProblem(newPassword, "New password");
    if (problem) {
      setPasswordError(problem);
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("Passwords do not match.");
      return;
    }
    setIsSavingPassword(true);
    setPasswordError(null);
    setPasswordSuccess(null);
    try {
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "change-password",
          currentPassword,
          newPassword,
        }),
      });
      const data = (await res.json()) as { success?: boolean; error?: string; result?: { message?: string } };
      if (!res.ok) {
        throw new Error(data.error || "Failed to update password.");
      }
      setPasswordSuccess(data.result?.message || "Password updated successfully!");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setTimeout(() => {
        setShowPasswordModal(false);
        setPasswordSuccess(null);
      }, 2000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "An error occurred.";
      setPasswordError(msg);
    } finally {
      setIsSavingPassword(false);
    }
  };

  const handleSaveNote = async () => {
    if (!selectedUser) return;
    setSavingNote(true);
    try {
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "note", userId: selectedUser.id, note: adminNote }),
      });
      if (res.ok) {
        setSelectedUser(prev => (prev ? { ...prev, accessReason: adminNote } : null));
        void fetchUsers();
      }
    } catch (err) {
      console.error("Failed to save admin note", err);
    } finally {
      setSavingNote(false);
    }
  };

  // Perform action mutation
  const handleExecuteAction = async () => {
    if (!actionModal) return;
    if (actionModal.action === "extend-trial" && !actionReason.trim()) {
      setActionError("A reason is required to grant or extend a trial.");
      return;
    }
    setIsExecutingAction(true);
    setActionError(null);
    try {
      // Compute months / customExpiry for renew and approve actions
      let months: number | undefined;
      let customExpiry: string | undefined;
      if (actionModal.action === "renew" || actionModal.action === "approve") {
        switch (renewType) {
          case "1m": months = 1; break;
          case "3m": months = 3; break;
          case "6m": months = 6; break;
          case "12m": months = 12; break;
          case "lifetime": {
            customExpiry = new Date("2099-12-31T23:59:59Z").toISOString();
            break;
          }
          case "custom": {
            if (!renewCustomExpiry) {
              setActionError("Please select a custom expiry date.");
              setIsExecutingAction(false);
              return;
            }
            customExpiry = new Date(renewCustomExpiry + "T23:59:59Z").toISOString();
            break;
          }
        }
      }

      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: actionModal.action,
          userId: actionModal.user.id,
          reason: actionReason,
          note: actionReason,
          hours: actionModal.action === "extend-trial" ? extendHours : undefined,
          months,
          customExpiry,
        }),
      });
      const data = (await res.json()) as { error?: string; success?: boolean };
      if (!res.ok) {
        throw new Error(data.error || "Action execution failed");
      }

      setActionModal(null);
      setActionReason("");
      setExtendHours(72);
      setRenewType("1m");
      setRenewMonths(1);
      setRenewCustomExpiry("");
      // Refresh stats & table
      void fetchStats();
      void fetchUsers();
      if (activeTab === "payments") void fetchInvoices();
      if (selectedUser && selectedUser.id === actionModal.user.id) {
        if (actionModal.action === "delete") {
          setSelectedUser(null);
        } else {
          void openUserDetail(actionModal.user);
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "An unexpected error occurred.";
      setActionError(msg);
    } finally {
      setIsExecutingAction(false);
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const getStatusBadge = (access: string, sub: string, isValid: boolean = false, u?: AdminUserRow) => {
    if (access === "BANNED" || access === "SUSPENDED") {
      return { label: access, color: "#ef4444", bg: "rgba(239, 68, 68, 0.12)", border: "rgba(239, 68, 68, 0.3)" };
    }
    if (access === "REJECTED") {
      return { label: "REJECTED", color: "#f43f5e", bg: "rgba(244, 63, 94, 0.12)", border: "rgba(244, 63, 94, 0.3)" };
    }
    if (sub === "REVOKED") {
      return { label: "REVOKED", color: "#ef4444", bg: "rgba(239, 68, 68, 0.12)", border: "rgba(239, 68, 68, 0.3)" };
    }
    if (u?.effectiveStatus === "TRIAL_ACTIVE" || (u?.trialStatus === "ACTIVE" && !isValid)) {
      return { label: "TRIAL ACTIVE", color: "#c084fc", bg: "rgba(168, 85, 247, 0.15)", border: "rgba(168, 85, 247, 0.35)" };
    }
    if (u?.effectiveStatus === "TRIAL_EXPIRED" || (u?.trialStatus === "EXPIRED" && !isValid)) {
      return { label: "TRIAL EXPIRED", color: "#f97316", bg: "rgba(249, 115, 22, 0.12)", border: "rgba(249, 115, 22, 0.3)" };
    }
    if (sub === "ACTIVE" && access === "ACTIVE" && isValid) {
      return { label: "ACTIVE", color: "#10b981", bg: "rgba(16, 185, 129, 0.12)", border: "rgba(16, 185, 129, 0.3)" };
    }
    if (access === "PENDING_APPROVAL") {
      return { label: "PENDING", color: "#f59e0b", bg: "rgba(245, 158, 11, 0.12)", border: "rgba(245, 158, 11, 0.3)" };
    }
    if (sub === "ACTIVE" && !isValid) {
      return { label: "EXPIRED", color: "#f97316", bg: "rgba(249, 115, 22, 0.12)", border: "rgba(249, 115, 22, 0.3)" };
    }
    return { label: "INACTIVE", color: "#9ca3af", bg: "rgba(156, 163, 175, 0.12)", border: "rgba(156, 163, 175, 0.3)" };
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "radial-gradient(ellipse at 15% 0%, rgba(139, 92, 246, 0.15) 0%, transparent 60%), radial-gradient(ellipse at 85% 5%, rgba(6, 182, 212, 0.12) 0%, transparent 60%), radial-gradient(ellipse at 50% 50%, rgba(236, 72, 153, 0.04) 0%, transparent 80%), #07050d",
        color: "#f1edf9",
        fontFamily: "inherit",
        paddingBottom: "80px",
      }}
    >
      {/* Top Header - Ultra-Modern Rounded Floating Glassmorphic Navbar */}
      <div
        style={{
          position: "sticky",
          top: "16px",
          zIndex: 50,
          padding: "0 24px",
          marginBottom: "12px",
        }}
      >
        <header
          style={{
            maxWidth: "1440px",
            margin: "0 auto",
            borderRadius: "20px",
            background: "rgba(13, 9, 23, 0.85)",
            backdropFilter: "blur(28px) saturate(190%)",
            border: "1px solid rgba(168, 85, 247, 0.32)",
            padding: "12px 24px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "14px",
            boxShadow: "0 20px 50px -10px rgba(0, 0, 0, 0.75), 0 0 35px -8px rgba(168, 85, 247, 0.2), inset 0 1px 0 rgba(255, 255, 255, 0.12)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <div
              style={{
                padding: "8px",
                borderRadius: "12px",
                background: "linear-gradient(135deg, rgba(168, 85, 247, 0.25) 0%, rgba(59, 130, 246, 0.15) 100%)",
                border: "1px solid rgba(168, 85, 247, 0.4)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                boxShadow: "0 0 16px rgba(168, 85, 247, 0.3)",
              }}
            >
              <NexusMark size={28} />
            </div>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <span style={{ fontSize: "16px", fontWeight: 800, letterSpacing: "0.08em", background: "linear-gradient(135deg, #ffffff 0%, #d8b4fe 100%)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" }}>
                  NEXUS
                </span>
                <span
                  style={{
                    fontSize: "10.5px",
                    fontWeight: 700,
                    letterSpacing: "0.05em",
                    padding: "2px 8px",
                    borderRadius: "6px",
                    background: "rgba(168, 85, 247, 0.16)",
                    color: "#d8b4fe",
                    border: "1px solid rgba(168, 85, 247, 0.35)",
                  }}
                >
                  ADMIN ENCLAVE
                </span>
                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                    padding: "2px 8px",
                    borderRadius: "999px",
                    background: "rgba(16, 185, 129, 0.1)",
                    border: "1px solid rgba(16, 185, 129, 0.25)",
                    fontSize: "10.5px",
                    color: "#6ee7b7",
                    fontWeight: 600,
                  }}
                >
                  <span
                    style={{
                      width: "6px",
                      height: "6px",
                      borderRadius: "50%",
                      background: "#10b981",
                      boxShadow: "0 0 8px #10b981",
                      display: "inline-block",
                    }}
                  />
                  <span>FIREBASE LIVE</span>
                </div>
              </div>
              <span style={{ fontSize: "11.5px", color: "#9ca3af", marginTop: "2px", display: "block" }}>
                Authoritative User Directory & Real-time Stripe Billing
              </span>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "10px",
                padding: "5px 12px",
                borderRadius: "10px",
                background: "rgba(255, 255, 255, 0.03)",
                border: "1px solid rgba(255, 255, 255, 0.07)",
              }}
            >
              <div
                style={{
                  width: "28px",
                  height: "28px",
                  borderRadius: "50%",
                  background: "linear-gradient(135deg, #8b5cf6 0%, #ec4899 100%)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: "12px",
                  fontWeight: 700,
                  color: "#ffffff",
                  boxShadow: "0 0 12px rgba(139, 92, 246, 0.4)",
                }}
              >
                {(adminEmail || "K").slice(0, 1).toUpperCase()}
              </div>
              <div style={{ textAlign: "right", fontSize: "12px" }}>
                <div style={{ color: "#ffffff", fontWeight: 600, fontSize: "12.5px" }}>{adminEmail || "Master Administrator"}</div>
                <div style={{ color: "#a855f7", fontFamily: "monospace", fontSize: "10.5px" }}>ID: {adminUid.slice(0, 12)}...</div>
              </div>
            </div>

            <button
              onClick={() => {
                setShowPasswordModal(true);
                setPasswordError(null);
                setPasswordSuccess(null);
              }}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "8px 14px",
                borderRadius: "10px",
                background: "linear-gradient(135deg, rgba(168, 85, 247, 0.18) 0%, rgba(139, 92, 246, 0.08) 100%)",
                border: "1px solid rgba(168, 85, 247, 0.35)",
                color: "#e9d5ff",
                fontSize: "12.5px",
                fontWeight: 600,
                cursor: "pointer",
                transition: "all 0.15s ease",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = "rgba(168, 85, 247, 0.28)";
                e.currentTarget.style.borderColor = "rgba(168, 85, 247, 0.5)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = "linear-gradient(135deg, rgba(168, 85, 247, 0.18) 0%, rgba(139, 92, 246, 0.08) 100%)";
                e.currentTarget.style.borderColor = "rgba(168, 85, 247, 0.35)";
              }}
            >
              <Key size={13} style={{ color: "#c084fc" }} />
              <span>Change Password</span>
            </button>

            <Link
              href="/app"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "8px 15px",
                borderRadius: "10px",
                background: "rgba(255, 255, 255, 0.05)",
                border: "1px solid rgba(255, 255, 255, 0.12)",
                color: "#f3f4f6",
                fontSize: "12.5px",
                textDecoration: "none",
                fontWeight: 600,
                transition: "all 0.15s ease",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = "rgba(255, 255, 255, 0.09)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = "rgba(255, 255, 255, 0.05)";
              }}
            >
              <span>Workspace</span>
              <ArrowUpRight size={13} />
            </Link>
          </div>
        </header>
      </div>

      {/* Main Container */}
      <main style={{ maxWidth: "1440px", margin: "0 auto", padding: "32px 28px" }}>
        {/* KPI Metrics Grid - Elevated Neon-Glass Cards */}
        <section
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
            gap: "16px",
            marginBottom: "32px",
          }}
        >
          {/* Card 1: Total Users */}
          <div
            style={{
              padding: "20px 22px",
              borderRadius: "16px",
              background: "linear-gradient(145deg, rgba(24, 18, 38, 0.75) 0%, rgba(15, 11, 25, 0.85) 100%)",
              border: "1px solid rgba(168, 85, 247, 0.2)",
              boxShadow: "0 8px 30px -4px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.05)",
              position: "relative",
              overflow: "hidden",
            }}
          >
            <div style={{ position: "absolute", top: 0, right: 0, width: "80px", height: "80px", background: "radial-gradient(circle, rgba(168, 85, 247, 0.15) 0%, transparent 70%)", pointerEvents: "none" }} />
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", color: "#c4b5fd" }}>
              <span style={{ fontSize: "11.5px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em" }}>Total Accounts</span>
              <div style={{ padding: "6px", borderRadius: "8px", background: "rgba(168, 85, 247, 0.15)", color: "#c084fc" }}>
                <Users size={16} />
              </div>
            </div>
            <div style={{ fontSize: "28px", fontWeight: 800, margin: "10px 0 4px", color: "#ffffff", letterSpacing: "-0.02em" }}>
              {loadingStats ? "..." : stats?.totalUsers ?? 0}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <span style={{ fontSize: "11px", color: "#9ca3af" }}>Global registered directory</span>
            </div>
          </div>

          {/* Card 2: Pending Approvals */}
          <div
            style={{
              padding: "20px 22px",
              borderRadius: "16px",
              background: (stats?.pendingApprovals ?? 0) > 0
                ? "linear-gradient(145deg, rgba(45, 30, 10, 0.75) 0%, rgba(25, 18, 8, 0.85) 100%)"
                : "linear-gradient(145deg, rgba(24, 18, 38, 0.75) 0%, rgba(15, 11, 25, 0.85) 100%)",
              border: (stats?.pendingApprovals ?? 0) > 0 ? "1px solid rgba(245, 158, 11, 0.4)" : "1px solid rgba(255, 255, 255, 0.08)",
              boxShadow: (stats?.pendingApprovals ?? 0) > 0 ? "0 8px 30px -4px rgba(245, 158, 11, 0.25)" : "0 8px 30px -4px rgba(0, 0, 0, 0.5)",
              position: "relative",
              overflow: "hidden",
            }}
          >
            <div style={{ position: "absolute", top: 0, right: 0, width: "80px", height: "80px", background: "radial-gradient(circle, rgba(245, 158, 11, 0.18) 0%, transparent 70%)", pointerEvents: "none" }} />
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", color: "#f59e0b" }}>
              <span style={{ fontSize: "11.5px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em" }}>Pending Verification</span>
              <div style={{ padding: "6px", borderRadius: "8px", background: "rgba(245, 158, 11, 0.15)", color: "#fcd34d" }}>
                <Clock size={16} />
              </div>
            </div>
            <div style={{ fontSize: "28px", fontWeight: 800, margin: "10px 0 4px", color: "#fbbf24", letterSpacing: "-0.02em" }}>
              {loadingStats ? "..." : stats?.pendingApprovals ?? 0}
            </div>
            <span style={{ fontSize: "11px", color: "#f59e0b", fontWeight: 500 }}>
              {(stats?.pendingApprovals ?? 0) > 0 ? "Requires manual activation" : "All approvals up to date"}
            </span>
          </div>

          {/* Card 3: Active Paid Subscriptions */}
          <div
            style={{
              padding: "20px 22px",
              borderRadius: "16px",
              background: "linear-gradient(145deg, rgba(10, 36, 24, 0.75) 0%, rgba(8, 22, 16, 0.85) 100%)",
              border: "1px solid rgba(16, 185, 129, 0.35)",
              boxShadow: "0 8px 30px -4px rgba(16, 185, 129, 0.2)",
              position: "relative",
              overflow: "hidden",
            }}
          >
            <div style={{ position: "absolute", top: 0, right: 0, width: "80px", height: "80px", background: "radial-gradient(circle, rgba(16, 185, 129, 0.18) 0%, transparent 70%)", pointerEvents: "none" }} />
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", color: "#10b981" }}>
              <span style={{ fontSize: "11.5px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em" }}>Active Paid</span>
              <div style={{ padding: "6px", borderRadius: "8px", background: "rgba(16, 185, 129, 0.15)", color: "#6ee7b7" }}>
                <CheckCircle2 size={16} />
              </div>
            </div>
            <div style={{ fontSize: "28px", fontWeight: 800, margin: "10px 0 4px", color: "#34d399", letterSpacing: "-0.02em" }}>
              {loadingStats ? "..." : stats?.activeSubscriptions ?? 0}
            </div>
            <span style={{ fontSize: "11px", color: "#6ee7b7" }}>Active verified access</span>
          </div>

          {/* Card 4: Expiring Soon */}
          <div
            style={{
              padding: "20px 22px",
              borderRadius: "16px",
              background: "linear-gradient(145deg, rgba(40, 24, 12, 0.75) 0%, rgba(25, 14, 8, 0.85) 100%)",
              border: "1px solid rgba(249, 115, 22, 0.3)",
              boxShadow: "0 8px 30px -4px rgba(249, 115, 22, 0.15)",
              position: "relative",
              overflow: "hidden",
            }}
          >
            <div style={{ position: "absolute", top: 0, right: 0, width: "80px", height: "80px", background: "radial-gradient(circle, rgba(249, 115, 22, 0.15) 0%, transparent 70%)", pointerEvents: "none" }} />
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", color: "#f97316" }}>
              <span style={{ fontSize: "11.5px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em" }}>Expiring Soon</span>
              <div style={{ padding: "6px", borderRadius: "8px", background: "rgba(249, 115, 22, 0.15)", color: "#fdba74" }}>
                <AlertTriangle size={16} />
              </div>
            </div>
            <div style={{ fontSize: "28px", fontWeight: 800, margin: "10px 0 4px", color: "#fb923c", letterSpacing: "-0.02em" }}>
              {loadingStats ? "..." : stats?.expiringSoon ?? 0}
            </div>
            <span style={{ fontSize: "11px", color: "#fed7aa" }}>Expiring in next 7 days</span>
          </div>

          {/* Card 5: Expired Subscriptions */}
          <div
            style={{
              padding: "20px 22px",
              borderRadius: "16px",
              background: "linear-gradient(145deg, rgba(24, 18, 38, 0.75) 0%, rgba(15, 11, 25, 0.85) 100%)",
              border: "1px solid rgba(255, 255, 255, 0.08)",
              boxShadow: "0 8px 30px -4px rgba(0, 0, 0, 0.5)",
              position: "relative",
              overflow: "hidden",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", color: "#9ca3af" }}>
              <span style={{ fontSize: "11.5px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em" }}>Expired</span>
              <div style={{ padding: "6px", borderRadius: "8px", background: "rgba(255, 255, 255, 0.06)", color: "#d1d5db" }}>
                <XCircle size={16} />
              </div>
            </div>
            <div style={{ fontSize: "28px", fontWeight: 800, margin: "10px 0 4px", color: "#e5e7eb", letterSpacing: "-0.02em" }}>
              {loadingStats ? "..." : stats?.expiredSubscriptions ?? 0}
            </div>
            <span style={{ fontSize: "11px", color: "#9ca3af" }}>Monthly term completed</span>
          </div>

          {/* Card 6: Restricted / Banned */}
          <div
            style={{
              padding: "20px 22px",
              borderRadius: "16px",
              background: "linear-gradient(145deg, rgba(40, 12, 18, 0.75) 0%, rgba(25, 8, 12, 0.85) 100%)",
              border: "1px solid rgba(239, 68, 68, 0.3)",
              boxShadow: "0 8px 30px -4px rgba(239, 68, 68, 0.15)",
              position: "relative",
              overflow: "hidden",
            }}
          >
            <div style={{ position: "absolute", top: 0, right: 0, width: "80px", height: "80px", background: "radial-gradient(circle, rgba(239, 68, 68, 0.15) 0%, transparent 70%)", pointerEvents: "none" }} />
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", color: "#ef4444" }}>
              <span style={{ fontSize: "11.5px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em" }}>Restricted</span>
              <div style={{ padding: "6px", borderRadius: "8px", background: "rgba(239, 68, 68, 0.15)", color: "#fca5a5" }}>
                <Ban size={16} />
              </div>
            </div>
            <div style={{ fontSize: "28px", fontWeight: 800, margin: "10px 0 4px", color: "#f87171", letterSpacing: "-0.02em" }}>
              {loadingStats ? "..." : (stats?.suspendedOrBanned ?? 0) + (stats?.rejectedUsers ?? 0)}
            </div>
            <span style={{ fontSize: "11px", color: "#fca5a5" }}>Suspended or revoked</span>
          </div>

          {/* Card 7: Active 3-Day Free Trials */}
          <div
            style={{
              padding: "20px 22px",
              borderRadius: "16px",
              background: "linear-gradient(145deg, rgba(35, 18, 55, 0.75) 0%, rgba(20, 10, 32, 0.85) 100%)",
              border: "1px solid rgba(168, 85, 247, 0.35)",
              boxShadow: "0 8px 30px -4px rgba(168, 85, 247, 0.2)",
              position: "relative",
              overflow: "hidden",
            }}
          >
            <div style={{ position: "absolute", top: 0, right: 0, width: "80px", height: "80px", background: "radial-gradient(circle, rgba(168, 85, 247, 0.18) 0%, transparent 70%)", pointerEvents: "none" }} />
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", color: "#c084fc" }}>
              <span style={{ fontSize: "11.5px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em" }}>Active 3-Day Trials</span>
              <div style={{ padding: "6px", borderRadius: "8px", background: "rgba(168, 85, 247, 0.15)", color: "#e9d5ff" }}>
                <Clock size={16} />
              </div>
            </div>
            <div style={{ fontSize: "28px", fontWeight: 800, margin: "10px 0 4px", color: "#d8b4fe", letterSpacing: "-0.02em" }}>
              {loadingStats ? "..." : stats?.activeTrials ?? 0}
            </div>
            <span style={{ fontSize: "11px", color: "#e9d5ff" }}>72-hour trial in progress</span>
          </div>

          {/* Card 8: Total Stripe Revenue */}
          <div
            style={{
              padding: "20px 22px",
              borderRadius: "16px",
              background: "linear-gradient(145deg, rgba(6, 40, 26, 0.85) 0%, rgba(4, 25, 18, 0.9) 100%)",
              border: "1px solid rgba(16, 185, 129, 0.4)",
              boxShadow: "0 8px 30px -4px rgba(16, 185, 129, 0.25)",
              position: "relative",
              overflow: "hidden",
            }}
          >
            <div style={{ position: "absolute", top: 0, right: 0, width: "90px", height: "90px", background: "radial-gradient(circle, rgba(16, 185, 129, 0.25) 0%, transparent 70%)", pointerEvents: "none" }} />
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", color: "#34d399" }}>
              <span style={{ fontSize: "11.5px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em" }}>Total Revenue</span>
              <div style={{ padding: "6px", borderRadius: "8px", background: "rgba(16, 185, 129, 0.2)", color: "#6ee7b7" }}>
                <DollarSign size={16} />
              </div>
            </div>
            <div style={{ fontSize: "28px", fontWeight: 800, margin: "10px 0 4px", color: "#6ee7b7", letterSpacing: "-0.02em" }}>
              {loadingStats ? "..." : `$${(((stats?.totalRevenueCents ?? 0) / 100).toFixed(2))}`}
            </div>
            <span style={{ fontSize: "11px", color: "#a7f3d0" }}>
              {stats?.totalPaidInvoicesCount ?? 0} paid transactions · {stats?.stripePayingUsersCount ?? 0} active subs
            </span>
          </div>
        </section>

        {/* View Switcher Tabs - Segmented Pill Control */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "16px",
            borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
            paddingBottom: "16px",
            marginBottom: "24px",
          }}
        >
          <div
            style={{
              display: "flex",
              gap: "6px",
              padding: "4px",
              borderRadius: "12px",
              background: "rgba(18, 13, 32, 0.7)",
              border: "1px solid rgba(255, 255, 255, 0.08)",
            }}
          >
            <button
              onClick={() => setActiveTab("users")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "8px 18px",
                borderRadius: "9px",
                background: activeTab === "users" ? "linear-gradient(135deg, rgba(168, 85, 247, 0.25) 0%, rgba(139, 92, 246, 0.15) 100%)" : "transparent",
                border: activeTab === "users" ? "1px solid rgba(168, 85, 247, 0.4)" : "1px solid transparent",
                color: activeTab === "users" ? "#ffffff" : "#9ca3af",
                fontWeight: 700,
                fontSize: "13px",
                cursor: "pointer",
                boxShadow: activeTab === "users" ? "0 4px 15px rgba(168, 85, 247, 0.2)" : "none",
                transition: "all 0.15s ease",
              }}
            >
              <Users size={15} style={{ color: activeTab === "users" ? "#c084fc" : "#9ca3af" }} />
              <span>User Directory</span>
              <span
                style={{
                  fontSize: "11px",
                  padding: "1px 7px",
                  borderRadius: "999px",
                  background: activeTab === "users" ? "rgba(168, 85, 247, 0.4)" : "rgba(255, 255, 255, 0.08)",
                  color: "#ffffff",
                  fontWeight: 600,
                }}
              >
                {totalUsersCount}
              </span>
            </button>

            <button
              onClick={() => setActiveTab("payments")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "8px 18px",
                borderRadius: "9px",
                background: activeTab === "payments" ? "linear-gradient(135deg, rgba(16, 185, 129, 0.25) 0%, rgba(5, 150, 105, 0.15) 100%)" : "transparent",
                border: activeTab === "payments" ? "1px solid rgba(16, 185, 129, 0.4)" : "1px solid transparent",
                color: activeTab === "payments" ? "#ffffff" : "#9ca3af",
                fontWeight: 700,
                fontSize: "13px",
                cursor: "pointer",
                boxShadow: activeTab === "payments" ? "0 4px 15px rgba(16, 185, 129, 0.2)" : "none",
                transition: "all 0.15s ease",
              }}
            >
              <CreditCard size={15} style={{ color: activeTab === "payments" ? "#34d399" : "#9ca3af" }} />
              <span>Stripe Payments</span>
              {totalInvoicesCount > 0 && (
                <span
                  style={{
                    fontSize: "11px",
                    padding: "1px 7px",
                    borderRadius: "999px",
                    background: activeTab === "payments" ? "rgba(16, 185, 129, 0.35)" : "rgba(255, 255, 255, 0.08)",
                    color: "#ffffff",
                    fontWeight: 600,
                  }}
                >
                  {totalInvoicesCount}
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveTab("firebase")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "8px 18px",
                borderRadius: "9px",
                background: activeTab === "firebase" ? "linear-gradient(135deg, rgba(245, 158, 11, 0.25) 0%, rgba(217, 119, 6, 0.15) 100%)" : "transparent",
                border: activeTab === "firebase" ? "1px solid rgba(245, 158, 11, 0.4)" : "1px solid transparent",
                color: activeTab === "firebase" ? "#ffffff" : "#9ca3af",
                fontWeight: 700,
                fontSize: "13px",
                cursor: "pointer",
                boxShadow: activeTab === "firebase" ? "0 4px 15px rgba(245, 158, 11, 0.2)" : "none",
                transition: "all 0.15s ease",
              }}
            >
              <Cloud size={15} style={{ color: activeTab === "firebase" ? "#fbbf24" : "#9ca3af" }} />
              <span>Firebase Identity</span>
            </button>

            <button
              onClick={() => setActiveTab("audit")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "8px 18px",
                borderRadius: "9px",
                background: activeTab === "audit" ? "linear-gradient(135deg, rgba(168, 85, 247, 0.25) 0%, rgba(139, 92, 246, 0.15) 100%)" : "transparent",
                border: activeTab === "audit" ? "1px solid rgba(168, 85, 247, 0.4)" : "1px solid transparent",
                color: activeTab === "audit" ? "#ffffff" : "#9ca3af",
                fontWeight: 700,
                fontSize: "13px",
                cursor: "pointer",
                boxShadow: activeTab === "audit" ? "0 4px 15px rgba(168, 85, 247, 0.2)" : "none",
                transition: "all 0.15s ease",
              }}
            >
              <History size={15} style={{ color: activeTab === "audit" ? "#c084fc" : "#9ca3af" }} />
              <span>Audit Trail</span>
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <button
              onClick={() => void handleSyncFirebase()}
              disabled={isSyncingFirebase}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "9px 16px",
                borderRadius: "10px",
                background: "linear-gradient(135deg, rgba(245, 158, 11, 0.16) 0%, rgba(217, 119, 6, 0.08) 100%)",
                border: "1px solid rgba(245, 158, 11, 0.35)",
                color: "#fcd34d",
                fontSize: "12.5px",
                cursor: isSyncingFirebase ? "not-allowed" : "pointer",
                fontWeight: 600,
                boxShadow: "0 4px 14px -2px rgba(245, 158, 11, 0.15)",
                transition: "all 0.15s ease",
              }}
              onMouseEnter={(e) => (e.currentTarget.style.borderColor = "rgba(245, 158, 11, 0.6)")}
              onMouseLeave={(e) => (e.currentTarget.style.borderColor = "rgba(245, 158, 11, 0.35)")}
            >
              <Cloud size={14} className={isSyncingFirebase ? "animate-spin" : ""} />
              <span>{isSyncingFirebase ? "Syncing Firebase..." : "Sync Firebase Users"}</span>
            </button>

            <button
              onClick={() => {
                void fetchStats();
                if (activeTab === "users" || activeTab === "firebase") void fetchUsers();
                else if (activeTab === "payments") void fetchInvoices();
                else if (activeTab === "audit") void fetchAuditLogs();
              }}
              disabled={loadingUsers || loadingStats || loadingAudit || loadingInvoices}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "7px",
                padding: "9px 15px",
                borderRadius: "10px",
                background: "rgba(255, 255, 255, 0.05)",
                border: "1px solid rgba(255, 255, 255, 0.1)",
                color: "#c4b5fd",
                fontSize: "12.5px",
                cursor: "pointer",
                fontWeight: 600,
                transition: "all 0.15s ease",
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(255, 255, 255, 0.08)")}
              onMouseLeave={(e) => (e.currentTarget.style.background = "rgba(255, 255, 255, 0.05)")}
            >
              <RefreshCw size={13} className={loadingUsers || loadingStats ? "animate-spin" : ""} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {firebaseSyncMsg && (
          <div
            style={{
              padding: "12px 18px",
              marginBottom: "20px",
              borderRadius: "12px",
              background: firebaseSyncMsg.includes("Error")
                ? "rgba(239, 68, 68, 0.12)"
                : firebaseSyncMsg.includes("Notice") || firebaseSyncMsg.includes("Warning")
                ? "rgba(245, 158, 11, 0.14)"
                : "rgba(16, 185, 129, 0.12)",
              border: firebaseSyncMsg.includes("Error")
                ? "1px solid rgba(239, 68, 68, 0.3)"
                : firebaseSyncMsg.includes("Notice") || firebaseSyncMsg.includes("Warning")
                ? "1px solid rgba(245, 158, 11, 0.35)"
                : "1px solid rgba(16, 185, 129, 0.3)",
              color: firebaseSyncMsg.includes("Error")
                ? "#fca5a5"
                : firebaseSyncMsg.includes("Notice") || firebaseSyncMsg.includes("Warning")
                ? "#fcd34d"
                : "#6ee7b7",
              fontSize: "13px",
              display: "flex",
              alignItems: "center",
              gap: "10px",
              boxShadow: "0 4px 20px -4px rgba(0, 0, 0, 0.4)",
            }}
          >
            <ShieldCheck size={16} />
            <span>{firebaseSyncMsg}</span>
          </div>
        )}

        {activeTab === "users" && (
          <div>
            {/* Filters bar */}
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "14px",
                marginBottom: "20px",
              }}
            >
              {/* Search input */}
              <div style={{ position: "relative", minWidth: "300px", flex: "1 1 320px" }}>
                <Search
                  size={16}
                  style={{ position: "absolute", left: "14px", top: "50%", transform: "translateY(-50%)", color: "#9ca3af" }}
                />
                <input
                  type="text"
                  placeholder="Search by email, name, or UID..."
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  style={{
                    width: "100%",
                    padding: "11px 16px 11px 42px",
                    borderRadius: "12px",
                    background: "rgba(18, 13, 30, 0.8)",
                    border: "1px solid rgba(255, 255, 255, 0.12)",
                    color: "#ffffff",
                    fontSize: "13px",
                    outline: "none",
                    boxShadow: "inset 0 1px 3px rgba(0,0,0,0.4)",
                    transition: "border-color 0.15s ease",
                  }}
                  onFocus={(e) => (e.currentTarget.style.borderColor = "#a855f7")}
                  onBlur={(e) => (e.currentTarget.style.borderColor = "rgba(255, 255, 255, 0.12)")}
                />
              </div>

              {/* Status Tabs */}
              <div
                style={{
                  display: "flex",
                  gap: "4px",
                  overflowX: "auto",
                  padding: "4px",
                  background: "rgba(18, 13, 30, 0.7)",
                  borderRadius: "12px",
                  border: "1px solid rgba(255, 255, 255, 0.08)",
                }}
              >
                {[
                  { key: "ALL", label: "All" },
                  { key: "TRIAL_ACTIVE", label: "Trial Active" },
                  { key: "TRIAL_EXPIRED", label: "Trial Expired" },
                  { key: "PENDING_APPROVAL", label: "Pending" },
                  { key: "ACTIVE", label: "Active" },
                  { key: "EXPIRED", label: "Expired" },
                  { key: "REJECTED", label: "Rejected" },
                  { key: "SUSPENDED", label: "Suspended" },
                  { key: "BANNED", label: "Banned" },
                ].map((s) => (
                  <button
                    key={s.key}
                    onClick={() => {
                      setStatusFilter(s.key);
                      setPage(1);
                    }}
                    style={{
                      padding: "7px 14px",
                      borderRadius: "8px",
                      fontSize: "12px",
                      fontWeight: statusFilter === s.key ? 700 : 500,
                      background: statusFilter === s.key ? "rgba(168, 85, 247, 0.25)" : "transparent",
                      color: statusFilter === s.key ? "#ffffff" : "#9ca3af",
                      border: statusFilter === s.key ? "1px solid rgba(168, 85, 247, 0.4)" : "1px solid transparent",
                      cursor: "pointer",
                      transition: "all 0.15s ease",
                    }}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Users Table */}
            <div
              style={{
                background: "linear-gradient(180deg, rgba(19, 14, 32, 0.75) 0%, rgba(13, 9, 22, 0.85) 100%)",
                borderRadius: "16px",
                border: "1px solid rgba(255, 255, 255, 0.08)",
                boxShadow: "0 10px 40px -10px rgba(0, 0, 0, 0.6)",
                overflowX: "auto",
              }}
            >
              <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: "13px" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid rgba(255, 255, 255, 0.08)", color: "#9ca3af", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.06em", background: "rgba(255, 255, 255, 0.02)" }}>
                    <th style={{ padding: "16px 20px" }}>User Identity</th>
                    <th style={{ padding: "16px 20px" }}>Access Status</th>
                    <th style={{ padding: "16px 20px" }}>Subscription Period</th>
                    <th style={{ padding: "16px 20px" }}>Total Paid</th>
                    <th style={{ padding: "16px 20px" }}>Registration</th>
                    <th style={{ padding: "16px 20px", textAlign: "right" }}>Governance Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {loadingUsers ? (
                    <tr>
                      <td colSpan={6} style={{ padding: "48px", textAlign: "center", color: "#9ca3af" }}>
                        <RefreshCw size={20} className="animate-spin" style={{ margin: "0 auto 10px", display: "block", color: "#a855f7" }} />
                        Loading directory...
                      </td>
                    </tr>
                  ) : users.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ padding: "48px", textAlign: "center", color: "#9ca3af" }}>
                        No accounts match the current filter criteria.
                      </td>
                    </tr>
                  ) : (
                    users.map((u) => {
                      const badge = getStatusBadge(u.accessStatus, u.subscriptionStatus, Boolean(u.isSubscriptionValid), u);
                      const isPending = u.accessStatus === "PENDING_APPROVAL";
                      const isUserAdmin = u.isAdmin;
                      const isSelf = u.id === adminUid;

                      // Derive deterministic avatar colors
                      let hash = 0;
                      const seed = u.name || u.email || u.id;
                      for (let i = 0; i < seed.length; i++) {
                        hash = seed.charCodeAt(i) + ((hash << 5) - hash);
                      }
                      const h1 = Math.abs(hash) % 360;
                      const h2 = (h1 + 50) % 360;

                      return (
                        <tr
                          key={u.id}
                          style={{
                            borderBottom: "1px solid rgba(255, 255, 255, 0.04)",
                            transition: "background 0.15s ease",
                          }}
                          onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(255, 255, 255, 0.025)")}
                          onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                        >
                          {/* User info */}
                          <td style={{ padding: "14px 20px" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                              <div
                                style={{
                                  width: "36px",
                                  height: "36px",
                                  borderRadius: "50%",
                                  background: `linear-gradient(135deg, hsl(${h1}, 70%, 55%) 0%, hsl(${h2}, 80%, 45%) 100%)`,
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  fontSize: "13px",
                                  fontWeight: 700,
                                  color: "#ffffff",
                                  boxShadow: `0 0 10px hsl(${h1}, 70%, 55%, 0.4)`,
                                  flexShrink: 0,
                                }}
                              >
                                {((u.displayName || u.name || u.email || "U").slice(0, 1)).toUpperCase()}
                              </div>
                              <div>
                                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                                  <span style={{ fontWeight: 600, color: "#ffffff", fontSize: "13.5px" }}>
                                    {u.displayName || u.name || (u.email ? u.email.split("@")[0] : "NEXUS Member")}
                                  </span>
                                  {isUserAdmin && (
                                    <span
                                      style={{
                                        fontSize: "10px",
                                        padding: "1px 6px",
                                        borderRadius: "4px",
                                        background: "linear-gradient(135deg, rgba(168, 85, 247, 0.3) 0%, rgba(139, 92, 246, 0.2) 100%)",
                                        border: "1px solid rgba(168, 85, 247, 0.4)",
                                        color: "#e9d5ff",
                                        fontWeight: 700,
                                        letterSpacing: "0.04em",
                                      }}
                                    >
                                      ADMIN
                                    </span>
                                  )}
                                </div>
                                <div style={{ fontSize: "12px", color: "#9ca3af", marginTop: "1px" }}>
                                  {u.email || "No email on record"}
                                </div>
                                <div style={{ display: "flex", alignItems: "center", gap: "4px", marginTop: "3px" }}>
                                  <span style={{ fontSize: "11px", fontFamily: "monospace", color: "#d8b4fe" }}>
                                    {(u.firebaseUid || u.id).slice(0, 14)}...
                                  </span>
                                  <button
                                    onClick={() => copyToClipboard(u.firebaseUid || u.id, u.id)}
                                    title="Copy full UID"
                                    style={{ background: "none", border: "none", color: "#6b7280", cursor: "pointer", padding: "1px 3px" }}
                                  >
                                    {copiedId === u.id ? <Check size={11} color="#10b981" /> : <Copy size={11} />}
                                  </button>
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Status */}
                          <td style={{ padding: "14px 20px" }}>
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "6px",
                                padding: "4px 10px",
                                borderRadius: "999px",
                                fontSize: "11px",
                                fontWeight: 700,
                                letterSpacing: "0.04em",
                                background: badge.bg,
                                color: badge.color,
                                border: `1px solid ${badge.border}`,
                                boxShadow: `0 0 10px -2px ${badge.border}`,
                              }}
                            >
                              <span
                                style={{
                                  width: "6px",
                                  height: "6px",
                                  borderRadius: "50%",
                                  background: badge.color,
                                  boxShadow: `0 0 6px ${badge.color}`,
                                  display: "inline-block",
                                }}
                              />
                              {badge.label}
                            </span>
                          </td>

                          {/* Subscription Expiry / Trial */}
                          <td style={{ padding: "14px 20px", fontSize: "12px" }}>
                            {u.isSubscriptionValid && u.subscriptionExpiresAt ? (
                              <div>
                                <div style={{ color: "#ffffff", fontWeight: 600 }}>
                                  {new Date(u.subscriptionExpiresAt).toLocaleDateString()}
                                </div>
                                <div style={{ fontSize: "11px", color: "#10b981", marginTop: "2px", display: "flex", alignItems: "center", gap: "6px" }}>
                                  <span>Paid: {u.daysRemaining !== null ? `${u.daysRemaining} days left` : "Active"}</span>
                                  {u.stripeSubscriptionId && (
                                    <span
                                      style={{
                                        fontSize: "9px",
                                        padding: "1px 5px",
                                        borderRadius: "4px",
                                        background: u.stripeCancelAtPeriodEnd ? "rgba(249, 115, 22, 0.2)" : "rgba(99, 102, 241, 0.2)",
                                        border: u.stripeCancelAtPeriodEnd ? "1px solid rgba(249, 115, 22, 0.4)" : "1px solid rgba(99, 102, 241, 0.4)",
                                        color: u.stripeCancelAtPeriodEnd ? "#fdba74" : "#a5b4fc",
                                        fontWeight: 700,
                                      }}
                                    >
                                      {u.stripeCancelAtPeriodEnd ? "Cancels" : "Stripe"}
                                    </span>
                                  )}
                                </div>
                              </div>
                            ) : u.trialEndsAt ? (
                              <div>
                                <div style={{ color: "#ffffff", fontWeight: 600 }}>
                                  {new Date(u.trialEndsAt).toLocaleDateString()}
                                </div>
                                {(() => {
                                  const sec = u.trialSecondsRemaining ?? 0;
                                  const d = Math.floor(sec / 86400);
                                  const h = Math.floor((sec % 86400) / 3600);
                                  const trialText = sec > 0
                                    ? d > 0 ? `${d}d ${h}h left (of 3d)` : `${Math.max(1, h)}h left (of 3d)`
                                    : "Trial Expired";
                                  return (
                                    <div
                                      style={{
                                        fontSize: "11px",
                                        color: sec > 0 ? "#c084fc" : "#f97316",
                                        marginTop: "2px",
                                        fontWeight: sec > 0 ? 600 : 500,
                                      }}
                                    >
                                      {trialText}
                                    </div>
                                  );
                                })()}
                              </div>
                            ) : u.subscriptionExpiresAt ? (
                              <div>
                                <div style={{ color: "#9ca3af", fontWeight: 500 }}>
                                  {new Date(u.subscriptionExpiresAt).toLocaleDateString()}
                                </div>
                                <div style={{ fontSize: "11px", color: "#ef4444", marginTop: "2px" }}>
                                  Expired
                                </div>
                              </div>
                            ) : (
                              <span style={{ color: "#6b7280" }}>No active period</span>
                            )}
                          </td>

                          {/* Total Paid Column */}
                          <td style={{ padding: "14px 20px", fontSize: "12px" }}>
                            {(u.totalPaidCents || 0) > 0 ? (
                              <span
                                style={{
                                  fontWeight: 700,
                                  color: "#34d399",
                                  padding: "3px 8px",
                                  borderRadius: "6px",
                                  background: "rgba(16, 185, 129, 0.12)",
                                  border: "1px solid rgba(16, 185, 129, 0.3)",
                                  display: "inline-block",
                                }}
                              >
                                ${((u.totalPaidCents || 0) / 100).toFixed(2)}
                              </span>
                            ) : (
                              <span style={{ color: "#6b7280" }}>$0.00</span>
                            )}
                          </td>

                          {/* Created At */}
                          <td style={{ padding: "14px 20px", fontSize: "12px", color: "#9ca3af" }}>
                            {new Date(u.createdAt).toLocaleDateString()}
                          </td>

                          {/* Row Actions */}
                          <td style={{ padding: "14px 20px", textAlign: "right" }}>
                            <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                              {isPending ? (
                                <>
                                  <button
                                    onClick={() => setActionModal({ action: "approve", user: u })}
                                    style={{
                                      padding: "6px 14px",
                                      borderRadius: "8px",
                                      background: "linear-gradient(135deg, #10b981 0%, #059669 100%)",
                                      border: "none",
                                      color: "#ffffff",
                                      fontSize: "12px",
                                      fontWeight: 700,
                                      cursor: "pointer",
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: "4px",
                                      boxShadow: "0 4px 14px -2px rgba(16, 185, 129, 0.4)",
                                    }}
                                  >
                                    <Check size={12} strokeWidth={3} />
                                    <span>Approve</span>
                                  </button>
                                  <button
                                    onClick={() => setActionModal({ action: "reject", user: u })}
                                    style={{
                                      padding: "6px 12px",
                                      borderRadius: "8px",
                                      background: "rgba(244, 63, 94, 0.1)",
                                      border: "1px solid rgba(244, 63, 94, 0.3)",
                                      color: "#fb7185",
                                      fontSize: "12px",
                                      fontWeight: 600,
                                      cursor: "pointer",
                                    }}
                                  >
                                    Reject
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    onClick={() => setActionModal({ action: "renew", user: u })}
                                    title="Grant or Renew Custom Premium Access"
                                    style={{
                                      padding: "6px 12px",
                                      borderRadius: "8px",
                                      background: "linear-gradient(135deg, rgba(168, 85, 247, 0.22) 0%, rgba(139, 92, 246, 0.12) 100%)",
                                      border: "1px solid rgba(168, 85, 247, 0.4)",
                                      color: "#e9d5ff",
                                      fontSize: "12px",
                                      fontWeight: 600,
                                      cursor: "pointer",
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: "4px",
                                      boxShadow: "0 2px 10px rgba(168, 85, 247, 0.2)",
                                    }}
                                  >
                                    <Sparkles size={11} style={{ color: "#d8b4fe" }} />
                                    <span>Custom Premium</span>
                                  </button>
                                  <button
                                    onClick={() => setActionModal({ action: "extend-trial", user: u })}
                                    title="Extend or Grant 3-Day Free Trial"
                                    style={{
                                      padding: "6px 10px",
                                      borderRadius: "8px",
                                      background: "rgba(168, 85, 247, 0.12)",
                                      border: "1px solid rgba(168, 85, 247, 0.3)",
                                      color: "#d8b4fe",
                                      fontSize: "12px",
                                      fontWeight: 600,
                                      cursor: "pointer",
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: "4px",
                                    }}
                                  >
                                    <Clock size={11} />
                                    <span>Trial</span>
                                  </button>
                                  {!isSelf && (
                                    u.accessStatus === "BANNED" ? (
                                      <button
                                        onClick={() => setActionModal({ action: "unban", user: u })}
                                        title="Unban this user"
                                        style={{
                                          padding: "6px 10px",
                                          borderRadius: "8px",
                                          background: "rgba(16, 185, 129, 0.12)",
                                          border: "1px solid rgba(16, 185, 129, 0.35)",
                                          color: "#6ee7b7",
                                          fontSize: "12px",
                                          fontWeight: 600,
                                          cursor: "pointer",
                                          display: "inline-flex",
                                          alignItems: "center",
                                          gap: "4px",
                                        }}
                                      >
                                        <UserCheck size={11} />
                                        <span>Unban</span>
                                      </button>
                                    ) : (
                                      <button
                                        onClick={() => setActionModal({ action: "ban", user: u })}
                                        title="Ban this user"
                                        style={{
                                          padding: "6px 10px",
                                          borderRadius: "8px",
                                          background: "rgba(239, 68, 68, 0.08)",
                                          border: "1px solid rgba(239, 68, 68, 0.25)",
                                          color: "#fca5a5",
                                          fontSize: "12px",
                                          fontWeight: 600,
                                          cursor: "pointer",
                                          display: "inline-flex",
                                          alignItems: "center",
                                          gap: "4px",
                                        }}
                                      >
                                        <UserX size={11} />
                                        <span>Ban</span>
                                      </button>
                                    )
                                  )}
                                  {!isSelf && u.subscriptionStatus === "ACTIVE" && (
                                    <button
                                      onClick={() => setActionModal({ action: "revoke", user: u })}
                                      title="Revoke subscription"
                                      style={{
                                        padding: "6px 10px",
                                        borderRadius: "8px",
                                        background: "rgba(239, 68, 68, 0.08)",
                                        border: "1px solid rgba(239, 68, 68, 0.25)",
                                        color: "#fca5a5",
                                        fontSize: "12px",
                                        fontWeight: 600,
                                        cursor: "pointer",
                                      }}
                                    >
                                      Revoke
                                    </button>
                                  )}
                                  {!isSelf && (
                                    <button
                                      onClick={() => setActionModal({ action: "delete", user: u })}
                                      title="Permanently delete user account"
                                      style={{
                                        padding: "6px 10px",
                                        borderRadius: "8px",
                                        background: "rgba(239, 68, 68, 0.08)",
                                        border: "1px solid rgba(239, 68, 68, 0.25)",
                                        color: "#fca5a5",
                                        fontSize: "12px",
                                        fontWeight: 600,
                                        cursor: "pointer",
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: "4px",
                                      }}
                                    >
                                      <Trash2 size={11} />
                                      <span>Delete</span>
                                    </button>
                                  )}
                                </>
                              )}

                              <button
                                onClick={() => void openUserDetail(u)}
                                style={{
                                  padding: "6px 12px",
                                  borderRadius: "8px",
                                  background: "rgba(255, 255, 255, 0.05)",
                                  border: "1px solid rgba(255, 255, 255, 0.1)",
                                  color: "#d1d5db",
                                  fontSize: "12px",
                                  fontWeight: 600,
                                  cursor: "pointer",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "4px",
                                }}
                              >
                                <span>Details</span>
                                <ChevronRight size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>

              {/* Pagination */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "12px 16px",
                  borderTop: "1px solid rgba(255, 255, 255, 0.06)",
                  fontSize: "12px",
                  color: "#8b7e9e",
                }}
              >
                <span>
                  Showing {users.length} of {totalUsersCount} accounts
                </span>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <button
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    style={{
                      padding: "4px 8px",
                      borderRadius: "6px",
                      background: "rgba(255, 255, 255, 0.05)",
                      border: "1px solid rgba(255, 255, 255, 0.1)",
                      color: page <= 1 ? "#524b61" : "#e2ddf2",
                      cursor: page <= 1 ? "not-allowed" : "pointer",
                    }}
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <span>
                    Page {page} of {totalPages || 1}
                  </span>
                  <button
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    style={{
                      padding: "4px 8px",
                      borderRadius: "6px",
                      background: "rgba(255, 255, 255, 0.05)",
                      border: "1px solid rgba(255, 255, 255, 0.1)",
                      color: page >= totalPages ? "#524b61" : "#e2ddf2",
                      cursor: page >= totalPages ? "not-allowed" : "pointer",
                    }}
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 2: PAYMENTS & STRIPE REAL INVOICE HISTORY                             */}
        {/* ========================================================================= */}
        {activeTab === "payments" && (
          <div>
            {/* Payments Filters & Summary Bar */}
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "14px",
                marginBottom: "20px",
              }}
            >
              {/* Search input */}
              <div style={{ position: "relative", minWidth: "320px", flex: "1 1 340px" }}>
                <Search
                  size={16}
                  style={{ position: "absolute", left: "14px", top: "50%", transform: "translateY(-50%)", color: "#9ca3af" }}
                />
                <input
                  type="text"
                  placeholder="Search invoices by Stripe ID, user email, or customer ID..."
                  value={invoicesSearch}
                  onChange={(e) => {
                    setInvoicesSearch(e.target.value);
                    setInvoicesPage(1);
                  }}
                  style={{
                    width: "100%",
                    padding: "10px 14px 10px 40px",
                    borderRadius: "10px",
                    background: "rgba(18, 13, 30, 0.8)",
                    border: "1px solid rgba(255, 255, 255, 0.1)",
                    color: "#ffffff",
                    fontSize: "13px",
                    outline: "none",
                  }}
                />
              </div>

              {/* Status pills */}
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
                {[
                  { key: "ALL", label: "All Invoices" },
                  { key: "paid", label: "Paid" },
                  { key: "open", label: "Open / Due" },
                  { key: "void", label: "Void" },
                  { key: "uncollectible", label: "Failed" },
                ].map((s) => (
                  <button
                    key={s.key}
                    onClick={() => {
                      setInvoicesStatusFilter(s.key);
                      setInvoicesPage(1);
                    }}
                    style={{
                      padding: "6px 14px",
                      borderRadius: "8px",
                      fontSize: "12px",
                      fontWeight: invoicesStatusFilter === s.key ? 700 : 500,
                      background: invoicesStatusFilter === s.key ? "rgba(16, 185, 129, 0.2)" : "transparent",
                      color: invoicesStatusFilter === s.key ? "#6ee7b7" : "#9ca3af",
                      border: invoicesStatusFilter === s.key ? "1px solid rgba(16, 185, 129, 0.4)" : "1px solid transparent",
                      cursor: "pointer",
                      transition: "all 0.15s ease",
                    }}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Invoices Table */}
            <div
              style={{
                background: "linear-gradient(180deg, rgba(14, 28, 22, 0.75) 0%, rgba(9, 18, 14, 0.85) 100%)",
                borderRadius: "16px",
                border: "1px solid rgba(16, 185, 129, 0.2)",
                boxShadow: "0 10px 40px -10px rgba(0, 0, 0, 0.6)",
                overflowX: "auto",
              }}
            >
              <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: "13px" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid rgba(255, 255, 255, 0.08)", color: "#9ca3af", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.06em", background: "rgba(255, 255, 255, 0.02)" }}>
                    <th style={{ padding: "16px 20px" }}>Transaction & Date</th>
                    <th style={{ padding: "16px 20px" }}>Customer Identity</th>
                    <th style={{ padding: "16px 20px" }}>Amount Paid</th>
                    <th style={{ padding: "16px 20px" }}>Payment Method</th>
                    <th style={{ padding: "16px 20px" }}>Status</th>
                    <th style={{ padding: "16px 20px", textAlign: "right" }}>Stripe Receipt</th>
                  </tr>
                </thead>
                <tbody>
                  {loadingInvoices ? (
                    <tr>
                      <td colSpan={6} style={{ padding: "48px", textAlign: "center", color: "#9ca3af" }}>
                        <RefreshCw size={20} className="animate-spin" style={{ margin: "0 auto 10px", display: "block", color: "#10b981" }} />
                        Loading real Stripe transactions...
                      </td>
                    </tr>
                  ) : invoices.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ padding: "48px", textAlign: "center", color: "#9ca3af" }}>
                        No Stripe invoices match your search criteria. All real payments processed via Stripe will automatically stream here.
                      </td>
                    </tr>
                  ) : (
                    invoices.map((inv) => {
                      const isPaid = inv.status === "paid";
                      const isFailed = inv.status === "uncollectible" || inv.status === "void";
                      const statusColor = isPaid ? "#34d399" : isFailed ? "#f87171" : "#fbbf24";
                      const statusBg = isPaid ? "rgba(16, 185, 129, 0.15)" : isFailed ? "rgba(239, 68, 68, 0.15)" : "rgba(245, 158, 11, 0.15)";
                      const statusBorder = isPaid ? "rgba(16, 185, 129, 0.35)" : isFailed ? "rgba(239, 68, 68, 0.35)" : "rgba(245, 158, 11, 0.35)";

                      return (
                        <tr
                          key={inv.id}
                          style={{
                            borderBottom: "1px solid rgba(255, 255, 255, 0.04)",
                            transition: "background 0.15s ease",
                          }}
                          onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(255, 255, 255, 0.025)")}
                          onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                        >
                          {/* Invoice ID & Date */}
                          <td style={{ padding: "14px 20px" }}>
                            <div style={{ color: "#ffffff", fontWeight: 600, fontSize: "13px" }}>
                              {new Date(inv.paidAt || inv.createdAt).toLocaleString()}
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: "6px", marginTop: "3px" }}>
                              <span style={{ fontSize: "11px", fontFamily: "monospace", color: "#34d399" }}>
                                {inv.stripeInvoiceId}
                              </span>
                              <button
                                onClick={() => copyToClipboard(inv.stripeInvoiceId, inv.stripeInvoiceId)}
                                title="Copy Stripe Invoice ID"
                                style={{ background: "none", border: "none", color: "#6b7280", cursor: "pointer", padding: "1px 3px" }}
                              >
                                {copiedId === inv.stripeInvoiceId ? <Check size={11} color="#10b981" /> : <Copy size={11} />}
                              </button>
                            </div>
                          </td>

                          {/* Customer */}
                          <td style={{ padding: "14px 20px" }}>
                            <div style={{ fontWeight: 600, color: "#ffffff", fontSize: "13px" }}>
                              {inv.user?.displayName || inv.user?.email || "Stripe Customer"}
                            </div>
                            <div style={{ fontSize: "12px", color: "#9ca3af", marginTop: "1px" }}>
                              {inv.user?.email || inv.stripeCustomerId || "Direct Checkout"}
                            </div>
                          </td>

                          {/* Amount */}
                          <td style={{ padding: "14px 20px" }}>
                            <div style={{ fontSize: "15px", fontWeight: 800, color: isPaid ? "#34d399" : "#ffffff" }}>
                              ${((inv.amountPaidCents || 0) / 100).toFixed(2)} <span style={{ fontSize: "11px", fontWeight: 600, color: "#9ca3af" }}>{inv.currency.toUpperCase()}</span>
                            </div>
                            <div style={{ fontSize: "11px", color: "#6b7280", marginTop: "2px" }}>
                              NEXUS Monthly ($29)
                            </div>
                          </td>

                          {/* Method */}
                          <td style={{ padding: "14px 20px", fontSize: "12px", color: "#cbd5e1" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                              <CreditCard size={13} style={{ color: "#6ee7b7" }} />
                              <span>Card via Stripe</span>
                            </div>
                          </td>

                          {/* Status */}
                          <td style={{ padding: "14px 20px" }}>
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "6px",
                                padding: "4px 10px",
                                borderRadius: "999px",
                                fontSize: "11px",
                                fontWeight: 700,
                                textTransform: "uppercase",
                                letterSpacing: "0.04em",
                                background: statusBg,
                                color: statusColor,
                                border: `1px solid ${statusBorder}`,
                              }}
                            >
                              <span
                                style={{
                                  width: "6px",
                                  height: "6px",
                                  borderRadius: "50%",
                                  background: statusColor,
                                  boxShadow: `0 0 6px ${statusColor}`,
                                  display: "inline-block",
                                }}
                              />
                              {inv.status}
                            </span>
                          </td>

                          {/* Receipt Action */}
                          <td style={{ padding: "14px 20px", textAlign: "right" }}>
                            <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                              {inv.hostedInvoiceUrl ? (
                                <a
                                  href={inv.hostedInvoiceUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: "5px",
                                    padding: "6px 12px",
                                    borderRadius: "8px",
                                    background: "rgba(16, 185, 129, 0.15)",
                                    border: "1px solid rgba(16, 185, 129, 0.35)",
                                    color: "#6ee7b7",
                                    fontSize: "12px",
                                    fontWeight: 600,
                                    textDecoration: "none",
                                    transition: "all 0.15s ease",
                                  }}
                                  onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(16, 185, 129, 0.25)")}
                                  onMouseLeave={(e) => (e.currentTarget.style.background = "rgba(16, 185, 129, 0.15)")}
                                >
                                  <span>View Receipt</span>
                                  <ExternalLink size={12} />
                                </a>
                              ) : (
                                <span style={{ color: "#6b7280", fontSize: "12px" }}>—</span>
                              )}
                              {inv.invoicePdfUrl && (
                                <a
                                  href={inv.invoicePdfUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Download Stripe PDF"
                                  style={{
                                    padding: "6px 8px",
                                    borderRadius: "8px",
                                    background: "rgba(255, 255, 255, 0.05)",
                                    border: "1px solid rgba(255, 255, 255, 0.1)",
                                    color: "#d1d5db",
                                    display: "inline-flex",
                                    alignItems: "center",
                                    textDecoration: "none",
                                  }}
                                >
                                  <Receipt size={13} />
                                </a>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>

              {/* Invoices Pagination */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "12px 16px",
                  borderTop: "1px solid rgba(255, 255, 255, 0.06)",
                  fontSize: "12px",
                  color: "#8b7e9e",
                }}
              >
                <span>
                  Showing {invoices.length} of {totalInvoicesCount} invoices
                </span>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <button
                    disabled={invoicesPage <= 1}
                    onClick={() => setInvoicesPage((p) => Math.max(1, p - 1))}
                    style={{
                      padding: "4px 8px",
                      borderRadius: "6px",
                      background: "rgba(255, 255, 255, 0.05)",
                      border: "1px solid rgba(255, 255, 255, 0.1)",
                      color: invoicesPage <= 1 ? "#524b61" : "#e2ddf2",
                      cursor: invoicesPage <= 1 ? "not-allowed" : "pointer",
                    }}
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <span>
                    Page {invoicesPage} of {invoicesTotalPages}
                  </span>
                  <button
                    disabled={invoicesPage >= invoicesTotalPages}
                    onClick={() => setInvoicesPage((p) => Math.min(invoicesTotalPages, p + 1))}
                    style={{
                      padding: "4px 8px",
                      borderRadius: "6px",
                      background: "rgba(255, 255, 255, 0.05)",
                      border: "1px solid rgba(255, 255, 255, 0.1)",
                      color: invoicesPage >= invoicesTotalPages ? "#524b61" : "#e2ddf2",
                      cursor: invoicesPage >= invoicesTotalPages ? "not-allowed" : "pointer",
                    }}
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 3: FIREBASE IDENTITY & AUTHENTICATION HUB                             */}
        {/* ========================================================================= */}
        {activeTab === "firebase" && (
          <div>
            {/* Firebase Integration Overview Card */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
                gap: "16px",
                marginBottom: "24px",
              }}
            >
              <div
                style={{
                  padding: "22px",
                  borderRadius: "16px",
                  background: "linear-gradient(145deg, rgba(30, 20, 10, 0.75) 0%, rgba(20, 14, 8, 0.85) 100%)",
                  border: "1px solid rgba(245, 158, 11, 0.3)",
                  boxShadow: "0 8px 30px -4px rgba(245, 158, 11, 0.15)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "12px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <div style={{ padding: "8px", borderRadius: "10px", background: "rgba(245, 158, 11, 0.2)", color: "#fcd34d" }}>
                      <Cloud size={18} />
                    </div>
                    <div>
                      <div style={{ fontSize: "14px", fontWeight: 700, color: "#ffffff" }}>Firebase Authentication</div>
                      <div style={{ fontSize: "11px", color: "#fbbf24" }}>Project: nexusai-karthik</div>
                    </div>
                  </div>
                  <div style={{ padding: "3px 8px", borderRadius: "999px", background: "rgba(16, 185, 129, 0.15)", border: "1px solid rgba(16, 185, 129, 0.3)", color: "#6ee7b7", fontSize: "10.5px", fontWeight: 700 }}>
                    CONNECTED
                  </div>
                </div>
                <p style={{ fontSize: "12px", color: "#d1d5db", lineHeight: "1.5", margin: 0 }}>
                  Client and server authentication are verified live against Firebase Auth. User tokens, Gmail logins, and Google identity are validated with Google's public RSA certificate infrastructure.
                </p>
              </div>

              <div
                style={{
                  padding: "22px",
                  borderRadius: "16px",
                  background: "linear-gradient(145deg, rgba(22, 16, 36, 0.75) 0%, rgba(14, 10, 24, 0.85) 100%)",
                  border: "1px solid rgba(168, 85, 247, 0.3)",
                  boxShadow: "0 8px 30px -4px rgba(168, 85, 247, 0.15)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "12px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <div style={{ padding: "8px", borderRadius: "10px", background: "rgba(168, 85, 247, 0.2)", color: "#d8b4fe" }}>
                      <RefreshCw size={18} />
                    </div>
                    <div>
                      <div style={{ fontSize: "14px", fontWeight: 700, color: "#ffffff" }}>Directory Synchronization</div>
                      <div style={{ fontSize: "11px", color: "#c4b5fd" }}>Automatic & On-Demand</div>
                    </div>
                  </div>
                </div>
                <p style={{ fontSize: "12px", color: "#d1d5db", lineHeight: "1.5", marginBottom: "14px" }}>
                  Syncing contacts Firebase Admin Auth to pull any new users who registered via mobile/web directly into the administrative ledger.
                </p>
                <button
                  onClick={() => void handleSyncFirebase()}
                  disabled={isSyncingFirebase}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "8px",
                    padding: "8px 16px",
                    borderRadius: "8px",
                    background: "linear-gradient(135deg, rgba(245, 158, 11, 0.25) 0%, rgba(217, 119, 6, 0.15) 100%)",
                    border: "1px solid rgba(245, 158, 11, 0.45)",
                    color: "#fde68a",
                    fontSize: "12.5px",
                    fontWeight: 700,
                    cursor: isSyncingFirebase ? "not-allowed" : "pointer",
                  }}
                >
                  <RefreshCw size={13} className={isSyncingFirebase ? "animate-spin" : ""} />
                  <span>{isSyncingFirebase ? "Syncing Directory..." : "Execute Full Firebase Sync"}</span>
                </button>
              </div>
            </div>

            {/* Firebase Users Registry Table */}
            <div
              style={{
                background: "linear-gradient(180deg, rgba(20, 14, 30, 0.75) 0%, rgba(13, 9, 20, 0.85) 100%)",
                borderRadius: "16px",
                border: "1px solid rgba(255, 255, 255, 0.08)",
                boxShadow: "0 10px 40px -10px rgba(0, 0, 0, 0.6)",
                overflowX: "auto",
              }}
            >
              <div style={{ padding: "16px 20px", borderBottom: "1px solid rgba(255, 255, 255, 0.08)", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "12px" }}>
                <div>
                  <h3 style={{ fontSize: "14px", fontWeight: 700, color: "#ffffff", margin: 0 }}>
                    Firebase Authentication Directory ({totalUsersCount} Registered Users)
                  </h3>
                  <span style={{ fontSize: "11.5px", color: "#9ca3af" }}>
                    Authoritative users registered with Firebase Auth & verified in NEXUS
                  </span>
                </div>
                <a
                  href="https://console.firebase.google.com/project/nexusai-karthik/authentication/users"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "6px 12px",
                    borderRadius: "8px",
                    background: "rgba(255, 255, 255, 0.04)",
                    border: "1px solid rgba(255, 255, 255, 0.12)",
                    color: "#d8b4fe",
                    fontSize: "12px",
                    fontWeight: 600,
                    textDecoration: "none",
                  }}
                >
                  <span>Firebase Console</span>
                  <ExternalLink size={12} />
                </a>
              </div>
              <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: "13px" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid rgba(255, 255, 255, 0.08)", color: "#9ca3af", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.06em", background: "rgba(255, 255, 255, 0.02)" }}>
                    <th style={{ padding: "14px 20px" }}>Account Name & Email</th>
                    <th style={{ padding: "14px 20px" }}>Firebase UID</th>
                    <th style={{ padding: "14px 20px" }}>Access Status</th>
                    <th style={{ padding: "14px 20px" }}>Trial / Subscription</th>
                    <th style={{ padding: "14px 20px", textAlign: "right" }}>Inspect Profile</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => {
                    const badge = getStatusBadge(u.accessStatus, u.subscriptionStatus, Boolean(u.isSubscriptionValid), u);
                    const displayedUid = u.firebaseUid || u.id;
                    return (
                      <tr key={u.id} style={{ borderBottom: "1px solid rgba(255, 255, 255, 0.04)" }}>
                        <td style={{ padding: "12px 20px" }}>
                          <div style={{ fontWeight: 600, color: "#ffffff" }}>{u.name || "NEXUS User"}</div>
                          <div style={{ fontSize: "12px", color: "#9ca3af" }}>{u.email}</div>
                        </td>
                        <td style={{ padding: "12px 20px", fontFamily: "monospace", fontSize: "11.5px", color: "#d8b4fe" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                            <span style={{ maxWidth: "240px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={displayedUid}>
                              {displayedUid}
                            </span>
                            <button
                              onClick={() => copyToClipboard(displayedUid, u.id)}
                              title="Copy Firebase UID"
                              style={{ background: "none", border: "none", color: "#6b7280", cursor: "pointer", display: "inline-flex", alignItems: "center" }}
                            >
                              {copiedId === u.id ? <Check size={11} color="#10b981" /> : <Copy size={11} />}
                            </button>
                          </div>
                        </td>
                        <td style={{ padding: "12px 20px" }}>
                          <span
                            style={{
                              padding: "3px 8px",
                              borderRadius: "999px",
                              fontSize: "10.5px",
                              fontWeight: 700,
                              background: badge.bg,
                              color: badge.color,
                              border: `1px solid ${badge.border}`,
                            }}
                          >
                            {badge.label}
                          </span>
                        </td>
                        <td style={{ padding: "12px 20px", fontSize: "12px", color: "#cbd5e1" }}>
                          {u.isSubscriptionValid ? (
                            <span style={{ color: "#34d399", fontWeight: 600 }}>Active Paid Subscription</span>
                          ) : (u.trialSecondsRemaining ?? 0) > 0 ? (
                            <span style={{ color: "#c084fc", fontWeight: 600 }}>
                              Trial: {Math.max(1, Math.round((u.trialSecondsRemaining ?? 0) / 3600))}h left
                            </span>
                          ) : (
                            <span style={{ color: "#9ca3af" }}>Expired / Inactive</span>
                          )}
                        </td>
                        <td style={{ padding: "12px 20px", textAlign: "right" }}>
                          <button
                            onClick={() => void openUserDetail(u)}
                            style={{
                              padding: "5px 12px",
                              borderRadius: "7px",
                              background: "rgba(255, 255, 255, 0.05)",
                              border: "1px solid rgba(255, 255, 255, 0.12)",
                              color: "#e2ddf2",
                              fontSize: "12px",
                              fontWeight: 600,
                              cursor: "pointer",
                            }}
                          >
                            View Details
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 4: GLOBAL IMMUTABLE AUDIT TRAIL                                       */}
        {/* ========================================================================= */}
        {activeTab === "audit" && (
          <div
            style={{
              background: "rgba(18, 14, 28, 0.7)",
              borderRadius: "12px",
              border: "1px solid rgba(255, 255, 255, 0.08)",
              overflowX: "auto",
            }}
          >
            <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: "13px" }}>
              <thead>
                <tr style={{ borderBottom: "1px solid rgba(255, 255, 255, 0.08)", color: "#8b7e9e", fontSize: "11.5px", textTransform: "uppercase" }}>
                  <th style={{ padding: "14px 16px" }}>Timestamp</th>
                  <th style={{ padding: "14px 16px" }}>Action</th>
                  <th style={{ padding: "14px 16px" }}>Actor Admin</th>
                  <th style={{ padding: "14px 16px" }}>Target User</th>
                  <th style={{ padding: "14px 16px" }}>Change Summary</th>
                  <th style={{ padding: "14px 16px" }}>Reason / Note</th>
                </tr>
              </thead>
              <tbody>
                {loadingAudit ? (
                  <tr>
                    <td colSpan={6} style={{ padding: "32px", textAlign: "center", color: "#8b7e9e" }}>
                      Loading audit history...
                    </td>
                  </tr>
                ) : globalAuditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ padding: "40px", textAlign: "center", color: "#8b7e9e" }}>
                      No audit events recorded yet.
                    </td>
                  </tr>
                ) : (
                  globalAuditLogs.map((log) => (
                    <tr key={log.id} style={{ borderBottom: "1px solid rgba(255, 255, 255, 0.04)" }}>
                      <td style={{ padding: "12px 16px", fontSize: "11.5px", color: "#8b7e9e", whiteSpace: "nowrap" }}>
                        {new Date(log.createdAt).toLocaleString()}
                      </td>
                      <td style={{ padding: "12px 16px" }}>
                        <span
                          style={{
                            fontSize: "11px",
                            fontWeight: 600,
                            padding: "2px 8px",
                            borderRadius: "4px",
                            background: "rgba(168, 85, 247, 0.15)",
                            color: "#d8b4fe",
                          }}
                        >
                          {log.action}
                        </span>
                      </td>
                      <td style={{ padding: "12px 16px", fontFamily: "monospace", fontSize: "11.5px", color: "#9ca3af" }}>
                        {log.actorId.slice(0, 8)}...
                      </td>
                      <td style={{ padding: "12px 16px", fontFamily: "monospace", fontSize: "11.5px", color: "#c4b5fd" }}>
                        {log.targetUserId.slice(0, 8)}...
                      </td>
                      <td style={{ padding: "12px 16px", fontSize: "12px", color: "#e2ddf2" }}>
                        {log.previousAccessStatus || log.newAccessStatus
                          ? `${log.previousAccessStatus || "NONE"} → ${log.newAccessStatus || "SAME"}`
                          : ""}
                        {log.newSubscriptionStatus ? ` (Sub: ${log.newSubscriptionStatus})` : ""}
                      </td>
                      <td style={{ padding: "12px 16px", fontSize: "12px", color: "#9ca3af" }}>
                        {log.reason || "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </main>

      {/* User Details Drawer - State-of-the-art Obsidian/Amethyst Glass */}
      {selectedUser && (
        <div
          style={{
            position: "fixed",
            top: 0,
            right: 0,
            bottom: 0,
            width: "500px",
            maxWidth: "100%",
            background: "rgba(12, 9, 23, 0.96)",
            backdropFilter: "blur(28px)",
            borderLeft: "1px solid rgba(168, 85, 247, 0.3)",
            boxShadow: "-20px 0 60px rgba(0, 0, 0, 0.85)",
            padding: "32px 28px",
            zIndex: 60,
            overflowY: "auto",
          }}
        >
          {(() => {
            let hash = 0;
            const seed = selectedUser.name || selectedUser.email || selectedUser.id;
            for (let i = 0; i < seed.length; i++) {
              hash = seed.charCodeAt(i) + ((hash << 5) - hash);
            }
            const h1 = Math.abs(hash) % 360;
            const h2 = (h1 + 50) % 360;
            const badge = getStatusBadge(selectedUser.accessStatus, selectedUser.subscriptionStatus, Boolean(selectedUser.isSubscriptionValid), selectedUser);

            return (
              <>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "24px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <div
                      style={{
                        padding: "6px",
                        borderRadius: "8px",
                        background: "rgba(168, 85, 247, 0.15)",
                        border: "1px solid rgba(168, 85, 247, 0.3)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Users size={16} style={{ color: "#c084fc" }} />
                    </div>
                    <h2 style={{ fontSize: "17px", fontWeight: 700, margin: 0, color: "#ffffff", letterSpacing: "0.02em" }}>
                      Account Profile
                    </h2>
                  </div>
                  <button
                    onClick={() => setSelectedUser(null)}
                    aria-label="Close drawer"
                    style={{
                      width: "32px",
                      height: "32px",
                      borderRadius: "8px",
                      background: "rgba(255, 255, 255, 0.05)",
                      border: "1px solid rgba(255, 255, 255, 0.1)",
                      color: "#9ca3af",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: "pointer",
                      transition: "all 0.15s ease",
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = "rgba(255, 255, 255, 0.1)";
                      e.currentTarget.style.color = "#ffffff";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = "rgba(255, 255, 255, 0.05)";
                      e.currentTarget.style.color = "#9ca3af";
                    }}
                  >
                    <X size={16} />
                  </button>
                </div>

                {/* User Profile Card */}
                <div
                  style={{
                    padding: "20px",
                    borderRadius: "14px",
                    background: "rgba(255, 255, 255, 0.03)",
                    border: "1px solid rgba(255, 255, 255, 0.08)",
                    marginBottom: "20px",
                    boxShadow: "0 8px 24px rgba(0, 0, 0, 0.4)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "16px", marginBottom: "16px" }}>
                    <div
                      style={{
                        width: "50px",
                        height: "50px",
                        borderRadius: "50%",
                        background: `linear-gradient(135deg, hsl(${h1}, 70%, 55%) 0%, hsl(${h2}, 80%, 45%) 100%)`,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: "18px",
                        fontWeight: 800,
                        color: "#ffffff",
                        boxShadow: `0 0 16px hsl(${h1}, 70%, 55%, 0.45)`,
                        flexShrink: 0,
                      }}
                    >
                      {((selectedUser.displayName || selectedUser.name || selectedUser.email || "U").slice(0, 1)).toUpperCase()}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                        <span style={{ fontWeight: 700, fontSize: "16px", color: "#ffffff" }}>
                          {selectedUser.displayName || selectedUser.name || (selectedUser.email ? selectedUser.email.split("@")[0] : "NEXUS Member")}
                        </span>
                        {selectedUser.isAdmin && (
                          <span
                            style={{
                              fontSize: "10px",
                              fontWeight: 700,
                              padding: "2px 6px",
                              borderRadius: "4px",
                              background: "rgba(168, 85, 247, 0.2)",
                              border: "1px solid rgba(168, 85, 247, 0.4)",
                              color: "#d8b4fe",
                              letterSpacing: "0.06em",
                            }}
                          >
                            ADMIN
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: "12.5px", color: "#a59cb8", marginTop: "2px", wordBreak: "break-all" }}>
                        {selectedUser.email || "No email on record"}
                      </div>
                    </div>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      paddingTop: "12px",
                      borderTop: "1px solid rgba(255, 255, 255, 0.06)",
                      fontSize: "11.5px",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                      <span style={{ color: "#7e7394" }}>UID:</span>
                      <span style={{ fontFamily: "monospace", color: "#c4b5fd" }}>
                        {(selectedUser.firebaseUid || selectedUser.id).slice(0, 18)}...
                      </span>
                      <button
                        onClick={() => copyToClipboard(selectedUser.firebaseUid || selectedUser.id, `drawer-${selectedUser.id}`)}
                        title="Copy full UID"
                        style={{ background: "none", border: "none", color: "#8b7e9e", cursor: "pointer", padding: "2px" }}
                      >
                        {copiedId === `drawer-${selectedUser.id}` ? (
                          <Check size={12} style={{ color: "#10b981" }} />
                        ) : (
                          <Copy size={12} />
                        )}
                      </button>
                    </div>

                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        fontSize: "11px",
                        fontWeight: 700,
                        padding: "3px 10px",
                        borderRadius: "20px",
                        background: badge.bg,
                        border: `1px solid ${badge.border}`,
                        color: badge.color,
                      }}
                    >
                      <span
                        style={{
                          width: "6px",
                          height: "6px",
                          borderRadius: "50%",
                          background: badge.color,
                          boxShadow: `0 0 6px ${badge.color}`,
                        }}
                      />
                      <span>{badge.label}</span>
                    </span>
                  </div>
                </div>

                {/* Firebase Auth Record Card */}
                <div
                  style={{
                    padding: "16px",
                    borderRadius: "14px",
                    background: "rgba(245, 158, 11, 0.04)",
                    border: "1px solid rgba(245, 158, 11, 0.22)",
                    marginBottom: "24px",
                    boxShadow: "0 6px 20px -4px rgba(245, 158, 11, 0.08)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "12px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "7px", fontSize: "12.5px", fontWeight: 700, color: "#fcd34d" }}>
                      <Cloud size={15} />
                      <span>Firebase Identity Provider</span>
                    </div>
                    <span
                      style={{
                        fontSize: "10px",
                        padding: "3px 8px",
                        borderRadius: "6px",
                        background: selectedUserFirebase ? "rgba(16, 185, 129, 0.2)" : "rgba(107, 114, 128, 0.2)",
                        border: selectedUserFirebase ? "1px solid rgba(16, 185, 129, 0.35)" : "1px solid rgba(107, 114, 128, 0.3)",
                        color: selectedUserFirebase ? "#6ee7b7" : "#9ca3af",
                        fontWeight: 700,
                        letterSpacing: "0.04em",
                      }}
                    >
                      {selectedUserFirebase ? "LINKED IN FIREBASE" : "DB-ONLY RECORD"}
                    </span>
                  </div>

                  {selectedUserFirebase ? (
                    <div style={{ fontSize: "12px", color: "#d1d5db", display: "flex", flexDirection: "column", gap: "8px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span style={{ color: "#9ca3af" }}>Firebase UID:</span>
                        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                          <span style={{ fontFamily: "monospace", color: "#f3f4f6" }}>
                            {selectedUserFirebase.uid.length > 20
                              ? `${selectedUserFirebase.uid.slice(0, 18)}...`
                              : selectedUserFirebase.uid}
                          </span>
                          <button
                            onClick={() => copyToClipboard(selectedUserFirebase.uid, `fb-${selectedUserFirebase.uid}`)}
                            title="Copy Firebase UID"
                            style={{ background: "none", border: "none", color: "#8b7e9e", cursor: "pointer", padding: "2px" }}
                          >
                            {copiedId === `fb-${selectedUserFirebase.uid}` ? (
                              <Check size={11} style={{ color: "#10b981" }} />
                            ) : (
                              <Copy size={11} />
                            )}
                          </button>
                        </div>
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span style={{ color: "#9ca3af" }}>Email Verified:</span>
                        <span style={{ color: selectedUserFirebase.emailVerified ? "#10b981" : "#f59e0b", fontWeight: 600 }}>
                          {selectedUserFirebase.emailVerified ? "Yes (Verified)" : "No (Pending)"}
                        </span>
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span style={{ color: "#9ca3af" }}>Auth Providers:</span>
                        <span style={{ display: "flex", gap: "5px" }}>
                          {selectedUserFirebase.providers && selectedUserFirebase.providers.length > 0 ? (
                            selectedUserFirebase.providers.map((p) => (
                              <span
                                key={p}
                                style={{
                                  background: "rgba(255, 255, 255, 0.08)",
                                  border: "1px solid rgba(255, 255, 255, 0.12)",
                                  padding: "2px 7px",
                                  borderRadius: "4px",
                                  fontSize: "11px",
                                  fontWeight: 600,
                                  color: "#e2ddf2",
                                }}
                              >
                                {p === "google.com" ? "Google" : p === "password" ? "Email/Pass" : p}
                              </span>
                            ))
                          ) : (
                            <span style={{ color: "#9ca3af" }}>None</span>
                          )}
                        </span>
                      </div>
                      {selectedUserFirebase.creationTime && (
                        <div style={{ display: "flex", justifyContent: "space-between" }}>
                          <span style={{ color: "#9ca3af" }}>Auth Registered:</span>
                          <span style={{ color: "#e2ddf2" }}>{new Date(selectedUserFirebase.creationTime).toLocaleString()}</span>
                        </div>
                      )}
                      {selectedUserFirebase.lastSignInTime && (
                        <div style={{ display: "flex", justifyContent: "space-between" }}>
                          <span style={{ color: "#9ca3af" }}>Last Activity:</span>
                          <span style={{ color: "#e2ddf2" }}>{new Date(selectedUserFirebase.lastSignInTime).toLocaleString()}</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p style={{ margin: 0, fontSize: "11.5px", color: "#a59cb8", lineHeight: "1.5" }}>
                      This account is recorded in local database storage. When users authenticate through Firebase Auth SDK, their record links automatically.
                    </p>
                  )}
                </div>

                {/* 3-Day Free Trial Lifecycle Card */}
                <div
                  style={{
                    padding: "16px",
                    borderRadius: "14px",
                    background: "rgba(168, 85, 247, 0.05)",
                    border: "1px solid rgba(168, 85, 247, 0.25)",
                    marginBottom: "24px",
                    boxShadow: "0 6px 20px -4px rgba(168, 85, 247, 0.1)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "12px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "7px", fontSize: "12.5px", fontWeight: 700, color: "#d8b4fe" }}>
                      <Clock size={15} />
                      <span>3-Day Free Trial Lifecycle</span>
                    </div>
                    <span
                      style={{
                        fontSize: "10px",
                        padding: "3px 8px",
                        borderRadius: "6px",
                        background:
                          selectedUser.trialStatus === "ACTIVE"
                            ? "rgba(168, 85, 247, 0.2)"
                            : selectedUser.trialStatus === "EXPIRED"
                            ? "rgba(249, 115, 22, 0.2)"
                            : selectedUser.trialStatus === "CONVERTED"
                            ? "rgba(16, 185, 129, 0.2)"
                            : "rgba(107, 114, 128, 0.2)",
                        border:
                          selectedUser.trialStatus === "ACTIVE"
                            ? "1px solid rgba(168, 85, 247, 0.4)"
                            : selectedUser.trialStatus === "EXPIRED"
                            ? "1px solid rgba(249, 115, 22, 0.4)"
                            : selectedUser.trialStatus === "CONVERTED"
                            ? "1px solid rgba(16, 185, 129, 0.4)"
                            : "1px solid rgba(107, 114, 128, 0.4)",
                        color:
                          selectedUser.trialStatus === "ACTIVE"
                            ? "#e9d5ff"
                            : selectedUser.trialStatus === "EXPIRED"
                            ? "#fdba74"
                            : selectedUser.trialStatus === "CONVERTED"
                            ? "#6ee7b7"
                            : "#9ca3af",
                        fontWeight: 700,
                        letterSpacing: "0.04em",
                      }}
                    >
                      {selectedUser.trialStatus || (selectedUser.trialEndsAt ? "EXPIRED" : "NOT ELIGIBLE")}
                    </span>
                  </div>

                  <div style={{ fontSize: "12px", color: "#d1d5db", display: "flex", flexDirection: "column", gap: "8px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span style={{ color: "#9ca3af" }}>Trial Start (UTC):</span>
                      <span style={{ color: "#e2ddf2" }}>
                        {selectedUser.trialStartedAt ? new Date(selectedUser.trialStartedAt).toLocaleString() : "None"}
                      </span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span style={{ color: "#9ca3af" }}>Trial Expiry (UTC):</span>
                      <span style={{ color: "#e2ddf2" }}>
                        {selectedUser.trialEndsAt ? new Date(selectedUser.trialEndsAt).toLocaleString() : "None"}
                      </span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span style={{ color: "#9ca3af" }}>Remaining Trial Time:</span>
                      <span
                        style={{
                          color:
                            (selectedUser.trialSecondsRemaining ?? 0) > 0
                              ? "#c084fc"
                              : selectedUser.trialEndsAt
                              ? "#f97316"
                              : "#9ca3af",
                          fontWeight: 600,
                        }}
                      >
                        {selectedUser.trialSecondsRemaining !== null && selectedUser.trialSecondsRemaining !== undefined
                          ? selectedUser.trialSecondsRemaining > 0
                            ? `${Math.max(1, Math.round(selectedUser.trialSecondsRemaining / 3600))} hours remaining`
                            : "Trial Expired"
                          : "No active trial"}
                      </span>
                    </div>
                    {selectedUser.trialGrantedBy && (
                      <div style={{ display: "flex", justifyContent: "space-between" }}>
                        <span style={{ color: "#9ca3af" }}>Granted / Extended By:</span>
                        <span style={{ color: "#e2ddf2", fontFamily: "monospace", fontSize: "11px" }}>
                          {selectedUser.trialGrantedBy}
                        </span>
                      </div>
                    )}
                    {selectedUser.trialReason && (
                      <div style={{ display: "flex", justifyContent: "space-between" }}>
                        <span style={{ color: "#9ca3af" }}>Grant Reason:</span>
                        <span style={{ color: "#d8b4fe", fontStyle: "italic" }}>
                          &ldquo;{selectedUser.trialReason}&rdquo;
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Stripe Subscription & Invoicing Card */}
                <div
                  style={{
                    padding: "16px",
                    borderRadius: "14px",
                    background: "rgba(99, 102, 241, 0.05)",
                    border: "1px solid rgba(99, 102, 241, 0.25)",
                    marginBottom: "24px",
                    boxShadow: "0 6px 20px -4px rgba(99, 102, 241, 0.1)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "14px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "7px", fontSize: "12.5px", fontWeight: 700, color: "#a5b4fc" }}>
                      <CreditCard size={15} />
                      <span>Stripe Subscription & Invoicing</span>
                    </div>
                    <span
                      style={{
                        fontSize: "10px",
                        padding: "3px 8px",
                        borderRadius: "6px",
                        background:
                          selectedUser.stripeCancelAtPeriodEnd
                            ? "rgba(249, 115, 22, 0.2)"
                            : selectedUser.stripeSubscriptionId && selectedUser.isSubscriptionValid
                            ? "rgba(16, 185, 129, 0.2)"
                            : selectedUser.stripeCustomerId
                            ? "rgba(59, 130, 246, 0.2)"
                            : "rgba(107, 114, 128, 0.2)",
                        border:
                          selectedUser.stripeCancelAtPeriodEnd
                            ? "1px solid rgba(249, 115, 22, 0.4)"
                            : selectedUser.stripeSubscriptionId && selectedUser.isSubscriptionValid
                            ? "1px solid rgba(16, 185, 129, 0.4)"
                            : selectedUser.stripeCustomerId
                            ? "1px solid rgba(59, 130, 246, 0.4)"
                            : "1px solid rgba(107, 114, 128, 0.4)",
                        color:
                          selectedUser.stripeCancelAtPeriodEnd
                            ? "#fdba74"
                            : selectedUser.stripeSubscriptionId && selectedUser.isSubscriptionValid
                            ? "#6ee7b7"
                            : selectedUser.stripeCustomerId
                            ? "#93c5fd"
                            : "#9ca3af",
                        fontWeight: 700,
                        letterSpacing: "0.04em",
                      }}
                    >
                      {selectedUser.stripeCancelAtPeriodEnd
                        ? "CANCELLATION SCHEDULED"
                        : selectedUser.stripeSubscriptionId && selectedUser.isSubscriptionValid
                        ? "ACTIVE STRIPE BILLING"
                        : selectedUser.stripeCustomerId
                        ? "STRIPE CUSTOMER RECORDED"
                        : "NO STRIPE BILLING"}
                    </span>
                  </div>

                  <div style={{ fontSize: "12px", color: "#d1d5db", display: "flex", flexDirection: "column", gap: "9px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ color: "#9ca3af" }}>Stripe Customer ID:</span>
                      {selectedUser.stripeCustomerId ? (
                        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                          <span style={{ fontFamily: "monospace", color: "#e2ddf2", fontSize: "11px" }}>
                            {selectedUser.stripeCustomerId}
                          </span>
                          <button
                            onClick={() => copyToClipboard(selectedUser.stripeCustomerId!, `cus-${selectedUser.stripeCustomerId}`)}
                            title="Copy Customer ID"
                            style={{ background: "none", border: "none", color: "#8b7e9e", cursor: "pointer", padding: "2px" }}
                          >
                            {copiedId === `cus-${selectedUser.stripeCustomerId}` ? (
                              <Check size={11} style={{ color: "#10b981" }} />
                            ) : (
                              <Copy size={11} />
                            )}
                          </button>
                        </div>
                      ) : (
                        <span style={{ color: "#6b7280" }}>None</span>
                      )}
                    </div>

                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ color: "#9ca3af" }}>Stripe Subscription ID:</span>
                      {selectedUser.stripeSubscriptionId ? (
                        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                          <span style={{ fontFamily: "monospace", color: "#e2ddf2", fontSize: "11px" }}>
                            {selectedUser.stripeSubscriptionId}
                          </span>
                          <button
                            onClick={() => copyToClipboard(selectedUser.stripeSubscriptionId!, `sub-${selectedUser.stripeSubscriptionId}`)}
                            title="Copy Subscription ID"
                            style={{ background: "none", border: "none", color: "#8b7e9e", cursor: "pointer", padding: "2px" }}
                          >
                            {copiedId === `sub-${selectedUser.stripeSubscriptionId}` ? (
                              <Check size={11} style={{ color: "#10b981" }} />
                            ) : (
                              <Copy size={11} />
                            )}
                          </button>
                        </div>
                      ) : (
                        <span style={{ color: "#6b7280" }}>None</span>
                      )}
                    </div>

                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span style={{ color: "#9ca3af" }}>Configured Plan:</span>
                      <span style={{ color: "#e2ddf2", fontWeight: 600 }}>$29.00 USD / Month (Recurring)</span>
                    </div>

                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span style={{ color: "#9ca3af" }}>Renewal Status:</span>
                      <span
                        style={{
                          color: selectedUser.stripeCancelAtPeriodEnd
                            ? "#f97316"
                            : selectedUser.stripeSubscriptionId
                            ? "#34d399"
                            : "#9ca3af",
                          fontWeight: 600,
                        }}
                      >
                        {selectedUser.stripeCancelAtPeriodEnd
                          ? "Cancels at period end (Access retained until expiry)"
                          : selectedUser.stripeSubscriptionId
                          ? "Auto-renews monthly"
                          : "No recurring billing active"}
                      </span>
                    </div>

                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span style={{ color: "#9ca3af" }}>Paid-Through Expiry (UTC):</span>
                      <span style={{ color: "#e2ddf2" }}>
                        {selectedUser.stripeCurrentPeriodEnd
                          ? new Date(selectedUser.stripeCurrentPeriodEnd).toLocaleString()
                          : selectedUser.subscriptionExpiresAt
                          ? new Date(selectedUser.subscriptionExpiresAt).toLocaleString()
                          : "None"}
                      </span>
                    </div>

                    {/* Invoice History Subsection */}
                    <div style={{ marginTop: "10px", paddingTop: "12px", borderTop: "1px solid rgba(255, 255, 255, 0.08)" }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
                        <span style={{ color: "#a5b4fc", fontWeight: 600, fontSize: "11.5px", display: "flex", alignItems: "center", gap: "5px" }}>
                          <Receipt size={13} />
                          Invoice History ({selectedUser.stripeInvoices?.length || 0})
                        </span>
                      </div>

                      {selectedUser.stripeInvoices && selectedUser.stripeInvoices.length > 0 ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: "6px", maxHeight: "180px", overflowY: "auto" }}>
                          {selectedUser.stripeInvoices.map((inv) => (
                            <div
                              key={inv.id}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                padding: "8px 10px",
                                borderRadius: "8px",
                                background: "rgba(255, 255, 255, 0.02)",
                                border: "1px solid rgba(255, 255, 255, 0.06)",
                                fontSize: "11px",
                              }}
                            >
                              <div>
                                <div style={{ color: "#f3f4f6", fontWeight: 600 }}>
                                  ${(inv.amountPaidCents / 100).toFixed(2)} {inv.currency.toUpperCase()}
                                </div>
                                <div style={{ color: "#716585", fontSize: "10px" }}>
                                  {new Date(inv.paidAt || inv.createdAt).toLocaleDateString()} · {inv.stripeInvoiceId.slice(0, 14)}...
                                </div>
                              </div>
                              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                                <span
                                  style={{
                                    padding: "2px 6px",
                                    borderRadius: "4px",
                                    fontSize: "9.5px",
                                    fontWeight: 700,
                                    textTransform: "uppercase",
                                    background:
                                      inv.status === "paid"
                                        ? "rgba(16, 185, 129, 0.2)"
                                        : inv.status === "failed"
                                        ? "rgba(239, 68, 68, 0.2)"
                                        : "rgba(245, 158, 11, 0.2)",
                                    color:
                                      inv.status === "paid"
                                        ? "#6ee7b7"
                                        : inv.status === "failed"
                                        ? "#fca5a5"
                                        : "#fcd34d",
                                    border:
                                      inv.status === "paid"
                                        ? "1px solid rgba(16, 185, 129, 0.3)"
                                        : inv.status === "failed"
                                        ? "1px solid rgba(239, 68, 68, 0.3)"
                                        : "1px solid rgba(245, 158, 11, 0.3)",
                                  }}
                                >
                                  {inv.status}
                                </span>
                                {inv.hostedInvoiceUrl && (
                                  <a
                                    href={inv.hostedInvoiceUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="View Stripe Hosted Invoice"
                                    style={{
                                      color: "#93c5fd",
                                      display: "flex",
                                      alignItems: "center",
                                      textDecoration: "none",
                                      padding: "2px",
                                    }}
                                  >
                                    <ExternalLink size={12} />
                                  </a>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div style={{ fontSize: "11.5px", color: "#6b7280", fontStyle: "italic" }}>
                          No Stripe invoices recorded for this account.
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Status Actions in Drawer */}
                <div style={{ marginBottom: "26px" }}>
                  <h3 style={{ fontSize: "11.5px", textTransform: "uppercase", letterSpacing: "0.06em", color: "#8b7e9e", fontWeight: 700, marginBottom: "12px" }}>
                    Manage Access & Subscription
                  </h3>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                    <button
                      onClick={() => setActionModal({ action: "approve", user: selectedUser })}
                      style={{
                        padding: "10px 14px",
                        borderRadius: "10px",
                        background: "linear-gradient(135deg, #10b981 0%, #059669 100%)",
                        border: "none",
                        color: "#ffffff",
                        fontSize: "12.5px",
                        fontWeight: 700,
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "6px",
                        boxShadow: "0 4px 15px rgba(16, 185, 129, 0.35)",
                        transition: "all 0.15s ease",
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.filter = "brightness(1.1)")}
                      onMouseLeave={(e) => (e.currentTarget.style.filter = "none")}
                    >
                      <Check size={14} strokeWidth={3} />
                      <span>Approve (1 Mo)</span>
                    </button>

                    <button
                      onClick={() => setActionModal({ action: "renew", user: selectedUser })}
                      style={{
                        padding: "10px 14px",
                        borderRadius: "10px",
                        background: "linear-gradient(135deg, rgba(168, 85, 247, 0.25) 0%, rgba(139, 92, 246, 0.15) 100%)",
                        border: "1px solid rgba(168, 85, 247, 0.4)",
                        color: "#e9d5ff",
                        fontSize: "12.5px",
                        fontWeight: 700,
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "6px",
                        boxShadow: "0 4px 15px rgba(168, 85, 247, 0.2)",
                        transition: "all 0.15s ease",
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(168, 85, 247, 0.35)")}
                      onMouseLeave={(e) => (e.currentTarget.style.background = "linear-gradient(135deg, rgba(168, 85, 247, 0.25) 0%, rgba(139, 92, 246, 0.15) 100%)")}
                    >
                      <RefreshCw size={13} />
                      <span>Renew (1 Mo)</span>
                    </button>

                    <button
                      onClick={() => setActionModal({ action: "extend-trial", user: selectedUser })}
                      style={{
                        gridColumn: "span 2",
                        padding: "10px 14px",
                        borderRadius: "10px",
                        background: "rgba(168, 85, 247, 0.12)",
                        border: "1px solid rgba(168, 85, 247, 0.35)",
                        color: "#d8b4fe",
                        fontSize: "12.5px",
                        fontWeight: 700,
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "6px",
                        boxShadow: "0 2px 12px rgba(168, 85, 247, 0.15)",
                        transition: "all 0.15s ease",
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(168, 85, 247, 0.22)")}
                      onMouseLeave={(e) => (e.currentTarget.style.background = "rgba(168, 85, 247, 0.12)")}
                    >
                      <Clock size={13} />
                      <span>Grant / Extend Free Trial (Hours)</span>
                    </button>

                    <button
                      onClick={() => setActionModal({ action: "revoke", user: selectedUser })}
                      disabled={selectedUser.id === adminUid}
                      style={{
                        padding: "10px 14px",
                        borderRadius: "10px",
                        background: "rgba(239, 68, 68, 0.1)",
                        border: "1px solid rgba(239, 68, 68, 0.28)",
                        color: "#fca5a5",
                        fontSize: "12.5px",
                        fontWeight: 600,
                        cursor: selectedUser.id === adminUid ? "not-allowed" : "pointer",
                        transition: "all 0.15s ease",
                      }}
                      onMouseEnter={(e) => {
                        if (selectedUser.id !== adminUid) e.currentTarget.style.background = "rgba(239, 68, 68, 0.2)";
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.background = "rgba(239, 68, 68, 0.1)";
                      }}
                    >
                      Revoke Access
                    </button>

                    {selectedUser.accessStatus === "SUSPENDED" ? (
                      <button
                        onClick={() => setActionModal({ action: "unsuspend", user: selectedUser })}
                        style={{
                          padding: "10px 14px",
                          borderRadius: "10px",
                          background: "rgba(59, 130, 246, 0.15)",
                          border: "1px solid rgba(59, 130, 246, 0.35)",
                          color: "#93c5fd",
                          fontSize: "12.5px",
                          fontWeight: 600,
                          cursor: "pointer",
                          transition: "all 0.15s ease",
                        }}
                      >
                        Unsuspend
                      </button>
                    ) : (
                      <button
                        onClick={() => setActionModal({ action: "suspend", user: selectedUser })}
                        disabled={selectedUser.id === adminUid}
                        style={{
                          padding: "10px 14px",
                          borderRadius: "10px",
                          background: "rgba(245, 158, 11, 0.1)",
                          border: "1px solid rgba(245, 158, 11, 0.28)",
                          color: "#fcd34d",
                          fontSize: "12.5px",
                          fontWeight: 600,
                          cursor: selectedUser.id === adminUid ? "not-allowed" : "pointer",
                          transition: "all 0.15s ease",
                        }}
                      >
                        Suspend
                      </button>
                    )}

                    {selectedUser.id !== adminUid && (
                      <button
                        onClick={() => setActionModal({ action: "delete", user: selectedUser })}
                        style={{
                          gridColumn: "span 2",
                          padding: "10px 14px",
                          borderRadius: "10px",
                          background: "rgba(239, 68, 68, 0.12)",
                          border: "1px solid rgba(239, 68, 68, 0.35)",
                          color: "#fca5a5",
                          fontSize: "12.5px",
                          fontWeight: 700,
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: "6px",
                          transition: "all 0.15s ease",
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(239, 68, 68, 0.22)")}
                        onMouseLeave={(e) => (e.currentTarget.style.background = "rgba(239, 68, 68, 0.12)")}
                      >
                        <Trash2 size={13} />
                        <span>Delete User Account Permanently</span>
                      </button>
                    )}
                  </div>
                </div>
              </>
            );
          })()}

          {/* Admin Note Section */}
          <div style={{ marginBottom: "24px" }}>
            <h3 style={{ fontSize: "12px", textTransform: "uppercase", color: "#8b7e9e", marginBottom: "8px" }}>
              Internal Admin Note
            </h3>
            <textarea
              rows={3}
              value={adminNote}
              onChange={(e) => setAdminNote(e.target.value)}
              placeholder="Add internal notes about manual payments, Instagram handle, etc..."
              style={{
                width: "100%",
                padding: "10px",
                borderRadius: "8px",
                background: "rgba(255, 255, 255, 0.04)",
                border: "1px solid rgba(255, 255, 255, 0.1)",
                color: "#ffffff",
                fontSize: "12.5px",
                outline: "none",
                resize: "vertical",
                marginBottom: "8px",
              }}
            />
            <button
              onClick={() => void handleSaveNote()}
              disabled={savingNote}
              style={{
                padding: "6px 14px",
                borderRadius: "6px",
                background: "rgba(255, 255, 255, 0.08)",
                border: "1px solid rgba(255, 255, 255, 0.15)",
                color: "#e2ddf2",
                fontSize: "12px",
                cursor: savingNote ? "not-allowed" : "pointer",
              }}
            >
              {savingNote ? "Saving..." : "Save Note"}
            </button>
          </div>

          {/* User Audit Log Timeline */}
          <div>
            <h3 style={{ fontSize: "12px", textTransform: "uppercase", color: "#8b7e9e", marginBottom: "12px" }}>
              Audit History
            </h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {userAuditLogs.length === 0 ? (
                <div style={{ fontSize: "12px", color: "#6b7280" }}>No audit records for this account.</div>
              ) : (
                userAuditLogs.map((log) => (
                  <div
                    key={log.id}
                    style={{
                      padding: "10px 12px",
                      borderRadius: "8px",
                      background: "rgba(255, 255, 255, 0.02)",
                      border: "1px solid rgba(255, 255, 255, 0.06)",
                      fontSize: "12px",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px" }}>
                      <span style={{ fontWeight: 600, color: "#d8b4fe" }}>{log.action}</span>
                      <span style={{ color: "#716585", fontSize: "11px" }}>
                        {new Date(log.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                    {log.reason && <div style={{ color: "#9ca3af", fontSize: "11.5px" }}>{log.reason}</div>}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {actionModal && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "rgba(0, 0, 0, 0.75)",
            backdropFilter: "blur(8px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 100,
            padding: "16px",
          }}
        >
          <div
            style={{
              width: "100%",
              maxWidth: "440px",
              background: "#161224",
              borderRadius: "14px",
              border: "1px solid rgba(168, 85, 247, 0.3)",
              padding: "24px",
              boxShadow: "0 20px 50px rgba(0, 0, 0, 0.8)",
            }}
          >
            <h3 style={{ fontSize: "17px", fontWeight: 700, margin: "0 0 10px", color: "#ffffff" }}>
              {actionModal.action === "extend-trial"
                ? "Grant / Extend Free Trial"
                : actionModal.action === "renew"
                ? "Grant / Extend Custom Premium"
                : actionModal.action === "approve"
                ? "Approve & Grant Premium"
                : actionModal.action === "ban"
                ? "Ban User Account"
                : actionModal.action === "unban"
                ? "Unban User Account"
                : actionModal.action === "delete"
                ? "Permanently Delete Account"
                : `Confirm ${actionModal.action.toUpperCase()}`}
            </h3>
            <p style={{ fontSize: "13px", color: "#b4a8c9", margin: "0 0 16px", lineHeight: "1.5" }}>
              Target User: <strong>{actionModal.user.displayName || actionModal.user.name || actionModal.user.email || actionModal.user.id}</strong>
              <br />
              {actionModal.action === "extend-trial" &&
                "Extend or grant free trial access (1 to 168 hours). An explicit reason is required and recorded in the audit log."}
              {actionModal.action === "approve" &&
                "Verify this user's payment or approval and grant active Premium access for the selected duration."}
              {actionModal.action === "renew" &&
                "Manually grant or renew Premium access for any duration (1 month, 3 months, 6 months, 1 year, lifetime, or a custom expiration date)."}
              {actionModal.action === "ban" &&
                "Permanently block this user. Banned accounts cannot log in, run agents, or access workspaces."}
              {actionModal.action === "unban" &&
                "Remove ban and restore account to pending approval status."}
              {actionModal.action === "revoke" &&
                "Immediately revoke active subscription access for this user."}
              {actionModal.action === "reject" &&
                "Reject this pending access request. No subscription will be granted."}
              {actionModal.action === "suspend" &&
                "Temporarily suspend this user account and halt all operations."}
              {actionModal.action === "delete" &&
                "WARNING: Permanently delete this user from the system. All workspaces, invoices, and configuration associated with this user will be purged. This action cannot be undone."}
            </p>

            {(actionModal.action === "renew" || actionModal.action === "approve") && (
              <div style={{ marginBottom: "16px" }}>
                <label style={{ display: "block", fontSize: "12px", color: "#d8b4fe", fontWeight: 600, marginBottom: "8px" }}>
                  Select Premium Access Duration:
                </label>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "6px", marginBottom: "8px" }}>
                  {[
                    { id: "1m", label: "1 Month", months: 1 },
                    { id: "3m", label: "3 Months", months: 3 },
                    { id: "6m", label: "6 Months", months: 6 },
                    { id: "12m", label: "1 Year", months: 12 },
                    { id: "lifetime", label: "Lifetime", months: 1200 },
                    { id: "custom", label: "Custom Date", months: 0 },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setRenewType(opt.id as "1m" | "3m" | "6m" | "12m" | "lifetime" | "custom");
                        if (opt.months > 0) setRenewMonths(opt.months);
                      }}
                      style={{
                        padding: "8px 6px",
                        borderRadius: "8px",
                        border: renewType === opt.id ? "1px solid #10b981" : "1px solid rgba(255, 255, 255, 0.1)",
                        background: renewType === opt.id ? "rgba(16, 185, 129, 0.22)" : "rgba(255, 255, 255, 0.04)",
                        color: renewType === opt.id ? "#6ee7b7" : "#9ca3af",
                        fontSize: "11.5px",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {renewType === "custom" && (
                  <div style={{ marginTop: "8px" }}>
                    <label style={{ display: "block", fontSize: "11px", color: "#c4b5fd", marginBottom: "4px" }}>
                      Pick Custom Expiry Date:
                    </label>
                    <input
                      type="date"
                      value={renewCustomExpiry}
                      onChange={(e) => setRenewCustomExpiry(e.target.value)}
                      style={{
                        width: "100%",
                        padding: "8px 12px",
                        borderRadius: "8px",
                        background: "rgba(255, 255, 255, 0.05)",
                        border: "1px solid rgba(255, 255, 255, 0.15)",
                        color: "#ffffff",
                        fontSize: "13px",
                        outline: "none",
                      }}
                    />
                  </div>
                )}
              </div>
            )}

            {actionModal.action === "extend-trial" && (
              <div style={{ marginBottom: "16px" }}>
                <label style={{ display: "block", fontSize: "12px", color: "#d8b4fe", fontWeight: 600, marginBottom: "8px" }}>
                  Trial Duration to Add (Hours, 1 - 168):
                </label>
                <div style={{ display: "flex", gap: "8px", marginBottom: "8px" }}>
                  {[24, 48, 72, 168].map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => setExtendHours(h)}
                      style={{
                        flex: 1,
                        padding: "7px 0",
                        borderRadius: "8px",
                        border: extendHours === h ? "1px solid #c084fc" : "1px solid rgba(255, 255, 255, 0.1)",
                        background: extendHours === h ? "rgba(168, 85, 247, 0.25)" : "rgba(255, 255, 255, 0.04)",
                        color: extendHours === h ? "#f3e8ff" : "#9ca3af",
                        fontSize: "12px",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      {h === 72 ? "72h (3d)" : h === 168 ? "168h (7d)" : `${h}h`}
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min={1}
                  max={168}
                  value={extendHours}
                  onChange={(e) => setExtendHours(Math.max(1, Math.min(168, parseInt(e.target.value, 10) || 1)))}
                  style={{
                    width: "100%",
                    padding: "8px 12px",
                    borderRadius: "8px",
                    background: "rgba(255, 255, 255, 0.05)",
                    border: "1px solid rgba(255, 255, 255, 0.12)",
                    color: "#ffffff",
                    fontSize: "13px",
                    outline: "none",
                  }}
                />
              </div>
            )}

            <div style={{ marginBottom: "16px" }}>
              <label style={{ display: "block", fontSize: "12px", color: actionModal.action === "extend-trial" ? "#fca5a5" : "#8b7e9e", marginBottom: "6px" }}>
                {actionModal.action === "extend-trial" ? "Reason for Trial Extension (Required):" : "Reason / Internal Admin Note (Optional):"}
              </label>
              <input
                type="text"
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                placeholder={
                  actionModal.action === "extend-trial"
                    ? "e.g. Courtesy trial extension for onboarding review"
                    : actionModal.action === "ban"
                    ? "e.g. Terms of service violation"
                    : "e.g. Granted VIP access / verified payment"
                }
                style={{
                  width: "100%",
                  padding: "9px 12px",
                  borderRadius: "8px",
                  background: "rgba(255, 255, 255, 0.05)",
                  border: "1px solid rgba(255, 255, 255, 0.12)",
                  color: "#ffffff",
                  fontSize: "13px",
                  outline: "none",
                }}
              />
            </div>

            {actionError && (
              <div
                style={{
                  padding: "8px 12px",
                  borderRadius: "6px",
                  background: "rgba(239, 68, 68, 0.12)",
                  color: "#fca5a5",
                  fontSize: "12px",
                  marginBottom: "16px",
                }}
              >
                {actionError}
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
              <button
                onClick={() => {
                  setActionModal(null);
                  setActionReason("");
                  setActionError(null);
                }}
                disabled={isExecutingAction}
                style={{
                  padding: "8px 14px",
                  borderRadius: "8px",
                  background: "rgba(255, 255, 255, 0.06)",
                  border: "1px solid rgba(255, 255, 255, 0.12)",
                  color: "#e2ddf2",
                  fontSize: "13px",
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>
              <button
                onClick={() => void handleExecuteAction()}
                disabled={isExecutingAction}
                style={{
                  padding: "8px 16px",
                  borderRadius: "8px",
                  background:
                    actionModal.action === "approve" || actionModal.action === "renew" || actionModal.action === "unban"
                      ? "#10b981"
                      : actionModal.action === "revoke" || actionModal.action === "reject" || actionModal.action === "ban" || actionModal.action === "suspend" || actionModal.action === "delete"
                      ? "#ef4444"
                      : "#8b5cf6",
                  border: "none",
                  color: "#ffffff",
                  fontSize: "13px",
                  fontWeight: 600,
                  cursor: isExecutingAction ? "not-allowed" : "pointer",
                }}
              >
                {isExecutingAction
                  ? "Processing..."
                  : actionModal.action === "delete"
                  ? "Delete Account Permanently"
                  : `Confirm ${actionModal.action.replace("-", " ")}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Change Password Modal */}
      {showPasswordModal && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "rgba(0, 0, 0, 0.75)",
            backdropFilter: "blur(8px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 100,
            padding: "16px",
          }}
        >
          <div
            style={{
              width: "100%",
              maxWidth: "420px",
              background: "#161224",
              borderRadius: "14px",
              border: "1px solid rgba(168, 85, 247, 0.35)",
              padding: "24px",
              boxShadow: "0 20px 50px rgba(0, 0, 0, 0.8)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "16px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <Key size={18} style={{ color: "#c084fc" }} />
                <h3 style={{ fontSize: "16px", fontWeight: 700, margin: 0, color: "#ffffff" }}>
                  Change Admin Password
                </h3>
              </div>
              <button
                onClick={() => {
                  setShowPasswordModal(false);
                  setPasswordError(null);
                  setPasswordSuccess(null);
                }}
                style={{ background: "none", border: "none", color: "#9ca3af", cursor: "pointer" }}
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={(e) => void handleChangePassword(e)}>
              <div style={{ marginBottom: "14px" }}>
                <label style={{ display: "block", fontSize: "12px", color: "#b4a8c9", marginBottom: "6px" }}>
                  Current Password
                </label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Enter current password"
                  style={{
                    width: "100%",
                    padding: "9px 12px",
                    borderRadius: "8px",
                    background: "rgba(255, 255, 255, 0.05)",
                    border: "1px solid rgba(255, 255, 255, 0.12)",
                    color: "#ffffff",
                    fontSize: "13px",
                    outline: "none",
                  }}
                />
              </div>

              <div style={{ marginBottom: "14px" }}>
                <label style={{ display: "block", fontSize: "12px", color: "#b4a8c9", marginBottom: "6px" }}>
                  New Password (min {MIN_PASSWORD_LENGTH} characters)
                </label>
                <input
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Enter new password"
                  style={{
                    width: "100%",
                    padding: "9px 12px",
                    borderRadius: "8px",
                    background: "rgba(255, 255, 255, 0.05)",
                    border: "1px solid rgba(255, 255, 255, 0.12)",
                    color: "#ffffff",
                    fontSize: "13px",
                    outline: "none",
                  }}
                />
              </div>

              <div style={{ marginBottom: "18px" }}>
                <label style={{ display: "block", fontSize: "12px", color: "#b4a8c9", marginBottom: "6px" }}>
                  Confirm New Password
                </label>
                <input
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-type new password"
                  style={{
                    width: "100%",
                    padding: "9px 12px",
                    borderRadius: "8px",
                    background: "rgba(255, 255, 255, 0.05)",
                    border: "1px solid rgba(255, 255, 255, 0.12)",
                    color: "#ffffff",
                    fontSize: "13px",
                    outline: "none",
                  }}
                />
              </div>

              {passwordError && (
                <div
                  style={{
                    padding: "8px 12px",
                    borderRadius: "6px",
                    background: "rgba(239, 68, 68, 0.12)",
                    color: "#fca5a5",
                    fontSize: "12px",
                    marginBottom: "16px",
                  }}
                >
                  {passwordError}
                </div>
              )}

              {passwordSuccess && (
                <div
                  style={{
                    padding: "8px 12px",
                    borderRadius: "6px",
                    background: "rgba(16, 185, 129, 0.12)",
                    color: "#6ee7b7",
                    fontSize: "12px",
                    marginBottom: "16px",
                  }}
                >
                  {passwordSuccess}
                </div>
              )}

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
                <button
                  type="button"
                  onClick={() => setShowPasswordModal(false)}
                  disabled={isSavingPassword}
                  style={{
                    padding: "8px 14px",
                    borderRadius: "8px",
                    background: "rgba(255, 255, 255, 0.06)",
                    border: "1px solid rgba(255, 255, 255, 0.12)",
                    color: "#e2ddf2",
                    fontSize: "13px",
                    cursor: "pointer",
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingPassword}
                  style={{
                    padding: "8px 16px",
                    borderRadius: "8px",
                    background: "#8b5cf6",
                    border: "none",
                    color: "#ffffff",
                    fontSize: "13px",
                    fontWeight: 600,
                    cursor: isSavingPassword ? "not-allowed" : "pointer",
                  }}
                >
                  {isSavingPassword ? "Updating..." : "Update Password"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
