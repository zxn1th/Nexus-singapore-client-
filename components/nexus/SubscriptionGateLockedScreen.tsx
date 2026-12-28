"use client";

import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { startPageRequest } from "./start-page-request";
import {
  Lock,
  Clock,
  ShieldAlert,
  ShieldX,
  ExternalLink,
  RefreshCw,
  LogOut,
  Sparkles,
  Copy,
  Check,
  Shield,
  Globe,
} from "lucide-react";
import type { NexusUser } from "@/lib/auth/types";
import { useAuth } from "@/components/auth/AuthProvider";
import { NexusMark } from "@/components/nexus/Primitives";

interface SubscriptionDetails {
  hasActiveSubscription: boolean;
  accessStatus: string;
  subscriptionStatus: string;
  subscriptionExpiresAt: string | null;
  daysRemaining: number | null;
  lockReason: string | null;
  instagramUrl: string | null;
  priceDisplay: string | null;
  effectiveStatus?: string;
  trialStatus?: string;
  trialStartedAt?: string | null;
  trialEndsAt?: string | null;
  trialSecondsRemaining?: number | null;
  canOpenPortal?: boolean;
  hasStripeCustomer?: boolean;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  stripeCancelAtPeriodEnd?: boolean;
}

export default function SubscriptionGateLockedScreen({
  user,
}: {
  user: NexusUser;
}) {
  const { logout } = useAuth();
  const [details, setDetails] = useState<SubscriptionDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [subscribing, setSubscribing] = useState(false);
  const [portalLoading, setPortalLoading] = useState(false);
  const [checkoutStatus, setCheckoutStatus] = useState<"success" | "cancelled" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [mountedTime] = useState(() => Date.now());
  const hasTriggeredRedirect = useRef(false);

  const fetchStatus = async (isManual = false, signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/subscription-status", { cache: "no-store", signal });
      if (!res.ok) {
        throw new Error("Unable to verify subscription status at this moment.");
      }
      const data = (await res.json()) as SubscriptionDetails;
      if (signal?.aborted) return;
      setDetails(data);
      if (data.hasActiveSubscription && !hasTriggeredRedirect.current) {
        hasTriggeredRedirect.current = true;
        window.location.replace("/app");
      }
    } catch (err: unknown) {
      if (signal?.aborted) return;
      const msg = err instanceof Error ? err.message : "Failed to contact verification server.";
      setError(msg);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  };

  useEffect(() => {
    let pollInterval: ReturnType<typeof setInterval> | undefined;
    const cancel = startPageRequest(signal => {
      const checkout = new URLSearchParams(window.location.search).get("checkout");
      if (checkout === "success" || checkout === "cancelled") setCheckoutStatus(checkout);
      void fetchStatus(false, signal);
      if (checkout === "success") {
        pollInterval = setInterval(() => void fetchStatus(false, signal), 2500);
      }
    });
    return () => {
      cancel();
      clearInterval(pollInterval);
    };
  }, []);

  const handleSubscribe = async () => {
    if (subscribing || loading) return;
    setSubscribing(true);
    setError(null);
    try {
      const res = await fetch("/api/subscription/checkout", { method: "POST" });
      const data = (await res.json()) as { url?: string; error?: string; alreadySubscribed?: boolean };
      if (!res.ok) {
        throw new Error(data.error || "Failed to initialize Stripe checkout.");
      }
      if (data.url) {
        window.location.href = data.url;
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Unable to initiate Stripe checkout.";
      setError(msg);
      setSubscribing(false);
    }
  };

  const handleOpenPortal = async () => {
    if (portalLoading) return;
    setPortalLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/subscription/portal", { method: "POST" });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Failed to open customer billing portal.");
      }
      if (data.url) {
        window.location.href = data.url;
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Unable to open billing portal.";
      setError(msg);
      setPortalLoading(false);
    }
  };

  const copyUid = () => {
    if (user.id) {
      navigator.clipboard.writeText(user.id);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
    }
  };

  const accessStatus = details?.accessStatus || user.accessStatus || "PENDING_APPROVAL";
  const subscriptionStatus = details?.subscriptionStatus || user.subscriptionStatus || "INACTIVE";
  const effectiveStatus = details?.effectiveStatus || user.effectiveStatus;
  const lockReason = details?.lockReason || user.lockReason;
  const instagramUrl = details?.instagramUrl ?? null;
  const priceDisplay = details?.priceDisplay ?? "$29 / Month";
  const expiryDate = details?.subscriptionExpiresAt || user.subscriptionExpiresAt;
  const canOpenPortal = Boolean(details?.canOpenPortal || details?.stripeCustomerId || user.stripeCustomerId);

  // Determine status presentation
  let statusBadge = "Activation Pending";
  let statusColor = "#f59e0b"; // amber
  let title = "Monthly Subscription Required";
  let description =
    "NEXUS is an elite subscription-gated AI workforce OS. Subscribe below ($29 USD / month) to activate full access to autonomous agents, integrations, and workspace workflows.";
  let IconComponent = Lock;

  if (checkoutStatus === "success") {
    statusBadge = "Payment Processing";
    statusColor = "#10b981";
    title = "Verifying Payment with Stripe...";
    description =
      "Your Stripe checkout was completed. We are awaiting trusted server-side webhook confirmation to activate your account. This screen will automatically refresh in a few seconds.";
    IconComponent = RefreshCw;
  } else if (accessStatus === "BANNED" || accessStatus === "SUSPENDED") {
    statusBadge = accessStatus === "BANNED" ? "Account Banned" : "Account Suspended";
    statusColor = "#ef4444";
    title = "Access Restricted";
    description =
      "Your account access has been restricted by the administrator. If you believe this is an error, please contact platform support.";
    IconComponent = ShieldX;
  } else if (accessStatus === "REJECTED") {
    statusBadge = "Access Not Approved";
    statusColor = "#f43f5e";
    title = "Request Not Approved";
    description =
      "Your registration request was not approved. You may contact the administrator for further details or review.";
    IconComponent = ShieldAlert;
  } else if (subscriptionStatus === "REVOKED") {
    statusBadge = "Subscription Revoked";
    statusColor = "#ef4444";
    title = "Subscription Disabled";
    description =
      "Your NEXUS subscription has been revoked. Contact the platform administrator to restore access.";
    IconComponent = Lock;
  } else if (lockReason === "TRIAL_EXPIRED" || effectiveStatus === "TRIAL_EXPIRED") {
    statusBadge = "3-Day Free Trial Ended";
    statusColor = "#f59e0b";
    title = "3-Day Free Trial Has Ended";
    description =
      "Your 72-hour free trial of NEXUS has ended. Subscribe for $29 USD / month to activate ongoing access to your autonomous workforce.";
    IconComponent = Clock;
  } else if (subscriptionStatus === "EXPIRED" || (expiryDate && new Date(expiryDate).getTime() < mountedTime)) {
    statusBadge = "Subscription Expired";
    statusColor = "#f97316";
    title = "Subscription Expired";
    description =
      "Your monthly access period has ended. Renew your subscription below via Stripe to continue using NEXUS.";
    IconComponent = Clock;
  } else if (subscriptionStatus === "INACTIVE" && accessStatus === "PENDING_APPROVAL") {
    statusBadge = "Pending Approval";
    statusColor = "#eab308";
    title = "Monthly Subscription Required";
    description =
      "NEXUS is an elite subscription-gated AI workforce OS. Subscribe below ($29 USD / month) to activate full access to autonomous agents, integrations, and workspace workflows.";
    IconComponent = Lock;
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        minHeight: "100vh",
        width: "100vw",
        padding: "24px 16px",
        background: "#08060d",
        color: "#f1f0f5",
        fontFamily: "inherit",
        overflowY: "auto",
        boxSizing: "border-box",
      }}
    >
      {/* Dynamic Ambient Glow Backdrops */}
      <div
        aria-hidden="true"
        style={{
          position: "fixed",
          top: "20%",
          left: "50%",
          transform: "translate(-50%, -50%)",
          width: "480px",
          height: "480px",
          borderRadius: "50%",
          background: "radial-gradient(circle, rgba(147, 51, 234, 0.22) 0%, rgba(79, 70, 229, 0.08) 50%, transparent 75%)",
          filter: "blur(70px)",
          pointerEvents: "none",
          zIndex: 1,
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: "fixed",
          bottom: "15%",
          left: "50%",
          transform: "translateX(-50%)",
          width: "400px",
          height: "300px",
          borderRadius: "50%",
          background: "radial-gradient(circle, rgba(236, 72, 153, 0.12) 0%, transparent 70%)",
          filter: "blur(80px)",
          pointerEvents: "none",
          zIndex: 1,
        }}
      />

      {/* Centered Content Container */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          width: "100%",
          maxWidth: "480px",
          margin: "0 auto",
          position: "relative",
          zIndex: 10,
        }}
      >
        {/* Brand Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "12px",
            marginBottom: "28px",
          }}
        >
          <div
            style={{
              padding: "6px",
              borderRadius: "12px",
              background: "rgba(168, 85, 247, 0.12)",
              border: "1px solid rgba(168, 85, 247, 0.25)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              boxShadow: "0 0 24px rgba(168, 85, 247, 0.3)",
            }}
          >
            <NexusMark size={32} />
          </div>
          <span
            style={{
              fontSize: "20px",
              fontWeight: 800,
              letterSpacing: "0.18em",
              textTransform: "uppercase",
              background: "linear-gradient(135deg, #ffffff 0%, #d8b4fe 100%)",
              WebkitBackgroundClip: "text",
              WebkitTextFillColor: "transparent",
            }}
          >
            NEXUS
          </span>
        </div>

        {/* Main Centered Glassmorphism Card */}
        <div
          style={{
            width: "100%",
            margin: "0 auto",
            padding: "36px 30px",
            borderRadius: "20px",
            background: "linear-gradient(180deg, rgba(20, 16, 32, 0.88) 0%, rgba(10, 8, 18, 0.94) 100%)",
            border: "1px solid rgba(168, 85, 247, 0.28)",
            boxShadow:
              "0 25px 60px -15px rgba(0, 0, 0, 0.85), 0 0 45px -10px rgba(147, 51, 234, 0.25), inset 0 1px 0 rgba(255, 255, 255, 0.1)",
            textAlign: "center",
            backdropFilter: "blur(24px)",
            WebkitBackdropFilter: "blur(24px)",
            boxSizing: "border-box",
          }}
        >
          {/* Status Icon with Glowing Aura */}
          <div
            style={{
              width: "68px",
              height: "68px",
              borderRadius: "50%",
              background: `radial-gradient(circle, ${statusColor}28 0%, rgba(18, 14, 28, 0.9) 100%)`,
              border: `1.5px solid ${statusColor}55`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              margin: "0 auto 18px",
              color: statusColor,
              boxShadow: `0 0 30px ${statusColor}44`,
            }}
          >
            <IconComponent size={30} />
          </div>

          {/* Status Pill Badge */}
          <div style={{ marginBottom: "14px" }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "5px 14px",
                borderRadius: "999px",
                fontSize: "11px",
                fontWeight: 700,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                background: `${statusColor}18`,
                color: statusColor,
                border: `1px solid ${statusColor}40`,
                boxShadow: `0 0 12px ${statusColor}22`,
              }}
            >
              <span
                style={{
                  width: "6px",
                  height: "6px",
                  borderRadius: "50%",
                  backgroundColor: statusColor,
                  boxShadow: `0 0 8px ${statusColor}`,
                }}
              />
              {statusBadge}
            </span>
          </div>

          <h1
            style={{
              fontSize: "23px",
              fontWeight: 700,
              margin: "0 0 12px",
              color: "#ffffff",
              letterSpacing: "-0.02em",
              lineHeight: 1.3,
            }}
          >
            {title}
          </h1>

          <p
            style={{
              fontSize: "13.5px",
              lineHeight: "1.65",
              color: "#b4a8c9",
              margin: "0 0 22px",
            }}
          >
            {description}
          </p>

          {/* Display Price Badge if configured */}
          {priceDisplay && (
            <div
              style={{
                padding: "12px 18px",
                marginBottom: "20px",
                borderRadius: "12px",
                background: "linear-gradient(135deg, rgba(147, 51, 234, 0.12) 0%, rgba(79, 70, 229, 0.08) 100%)",
                border: "1px solid rgba(168, 85, 247, 0.25)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <Sparkles size={15} color="#d8b4fe" />
                <span style={{ fontSize: "12px", color: "#b4a8c9", fontWeight: 500, letterSpacing: "0.03em" }}>
                  Monthly Subscription
                </span>
              </div>
              <span
                style={{
                  fontSize: "16px",
                  fontWeight: 800,
                  color: "#ffffff",
                  letterSpacing: "-0.01em",
                }}
              >
                {priceDisplay}
              </span>
            </div>
          )}

          {/* User Account Info Capsule */}
          <div
            style={{
              padding: "12px 16px",
              marginBottom: "22px",
              borderRadius: "12px",
              background: "rgba(255, 255, 255, 0.03)",
              border: "1px solid rgba(255, 255, 255, 0.07)",
              fontSize: "12px",
              color: "#9487a8",
              textAlign: "left",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "6px" }}>
              <span style={{ color: "#7a6e8e" }}>Signed in as:</span>
              <span style={{ color: "#ffffff", fontWeight: 600 }}>{user.email || user.displayName || user.id}</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ color: "#7a6e8e" }}>User ID:</span>
              <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                <span style={{ fontFamily: "monospace", fontSize: "11px", color: "#a59cb8" }}>
                  {user.id.slice(0, 14)}...
                </span>
                <button
                  onClick={copyUid}
                  title="Copy full User ID"
                  style={{
                    background: "none",
                    border: "none",
                    color: copiedId ? "#10b981" : "#8b7e9e",
                    cursor: "pointer",
                    padding: "2px",
                    display: "flex",
                    alignItems: "center",
                  }}
                >
                  {copiedId ? <Check size={12} /> : <Copy size={12} />}
                </button>
              </div>
            </div>
            {expiryDate && (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: "6px" }}>
                <span style={{ color: "#7a6e8e" }}>Expires At:</span>
                <span style={{ color: "#d1c7e6" }}>{new Date(expiryDate).toLocaleDateString()}</span>
              </div>
            )}
          </div>

          {/* Subscription & Payment Actions */}
          <div style={{ display: "flex", flexDirection: "column", gap: "12px", marginBottom: "20px" }}>
            {/* Primary CTA: Subscribe via Stripe */}
            <button
              onClick={handleSubscribe}
              disabled={subscribing || loading}
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "10px",
                width: "100%",
                padding: "13px 20px",
                borderRadius: "12px",
                fontSize: "14.5px",
                fontWeight: 700,
                color: "#ffffff",
                background: "linear-gradient(135deg, #6366f1 0%, #8b5cf6 50%, #d946ef 100%)",
                border: "none",
                cursor: subscribing ? "not-allowed" : "pointer",
                boxShadow: "0 8px 24px -4px rgba(139, 92, 246, 0.45)",
                transition: "transform 0.15s ease, filter 0.15s ease",
              }}
              onMouseEnter={(e) => (e.currentTarget.style.filter = "brightness(1.08)")}
              onMouseLeave={(e) => (e.currentTarget.style.filter = "none")}
            >
              <Sparkles size={16} />
              <span>{subscribing ? "Preparing Checkout..." : "Subscribe — $29 / Month"}</span>
              <ExternalLink size={14} style={{ opacity: 0.85 }} />
            </button>

            {/* Optional Stripe Customer Portal Button for Existing Customers */}
            {canOpenPortal && (
              <button
                onClick={handleOpenPortal}
                disabled={portalLoading}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "8px",
                  width: "100%",
                  padding: "11px 18px",
                  borderRadius: "12px",
                  fontSize: "13px",
                  fontWeight: 600,
                  color: "#d8b4fe",
                  background: "rgba(168, 85, 247, 0.12)",
                  border: "1px solid rgba(168, 85, 247, 0.3)",
                  cursor: portalLoading ? "not-allowed" : "pointer",
                  transition: "background 0.15s ease",
                }}
                onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(168, 85, 247, 0.2)")}
                onMouseLeave={(e) => (e.currentTarget.style.background = "rgba(168, 85, 247, 0.12)")}
              >
                <span>{portalLoading ? "Opening Portal..." : "Manage Subscription (Customer Portal)"}</span>
                <ExternalLink size={13} style={{ opacity: 0.8 }} />
              </button>
            )}

            {/* Optional Secondary Support Link */}
            {instagramUrl && (
              <a
                href={instagramUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "8px",
                  width: "100%",
                  padding: "10px 16px",
                  borderRadius: "10px",
                  fontSize: "12.5px",
                  fontWeight: 500,
                  color: "#a78bfa",
                  background: "rgba(255, 255, 255, 0.03)",
                  border: "1px solid rgba(255, 255, 255, 0.08)",
                  textDecoration: "none",
                  transition: "background 0.15s ease",
                }}
                onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(255, 255, 255, 0.06)")}
                onMouseLeave={(e) => (e.currentTarget.style.background = "rgba(255, 255, 255, 0.03)")}
              >
                <Globe size={13} />
                <span>Contact Support on Instagram</span>
              </a>
            )}

            {/* Refresh / Check Status Button */}
            <button
              onClick={() => void fetchStatus(true)}
              disabled={loading}
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px",
                width: "100%",
                padding: "11px 18px",
                borderRadius: "12px",
                fontSize: "13px",
                fontWeight: 600,
                color: "#d1c7e6",
                background: "rgba(255, 255, 255, 0.05)",
                border: "1px solid rgba(255, 255, 255, 0.12)",
                cursor: loading ? "not-allowed" : "pointer",
                transition: "background 0.15s ease",
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(255, 255, 255, 0.08)")}
              onMouseLeave={(e) => (e.currentTarget.style.background = "rgba(255, 255, 255, 0.05)")}
            >
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
              <span>{loading ? "Checking Access Status..." : "Refresh Subscription Status"}</span>
            </button>
          </div>

          {error && (
            <p style={{ fontSize: "12px", color: "#f87171", margin: "0 0 16px" }}>
              {error}
            </p>
          )}

          {/* Footer Actions */}
          <div
            style={{
              borderTop: "1px solid rgba(255, 255, 255, 0.08)",
              paddingTop: "16px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              fontSize: "12px",
            }}
          >
            {user.isAdmin ? (
              <Link
                href="/karthik-nexusai"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "5px",
                  color: "#c084fc",
                  textDecoration: "none",
                  fontWeight: 600,
                }}
              >
                <Shield size={13} />
                <span>Admin Portal</span>
              </Link>
            ) : (
              <span style={{ color: "#6b7280" }}>Manual Gate</span>
            )}

            <button
              onClick={() => void logout()}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                background: "none",
                border: "none",
                color: "#9487a8",
                fontSize: "12.5px",
                cursor: "pointer",
                padding: "4px 8px",
              }}
            >
              <LogOut size={13} />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
