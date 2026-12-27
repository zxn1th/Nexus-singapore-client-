import "server-only";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/server";
import { requireAdminUser } from "@/lib/auth/admin-service";
import AdminDashboard from "@/components/admin/AdminDashboard";
import { ShieldAlert } from "lucide-react";
import Link from "next/link";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const metadata = {
  title: "NEXUS · Admin Control Panel",
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default async function AdminPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login?next=/karthik-nexusai");
  }

  let admin;
  try {
    admin = await requireAdminUser();
  } catch {
    // Non-admin user receives 403 Access Denied
    return (
      <main
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          minHeight: "100vh",
          background: "#0c0a14",
          color: "#f1f0f5",
          padding: "20px",
        }}
      >
        <div
          style={{
            maxWidth: "420px",
            width: "100%",
            textAlign: "center",
            padding: "36px 28px",
            borderRadius: "14px",
            background: "rgba(18, 14, 28, 0.85)",
            border: "1px solid rgba(239, 68, 68, 0.25)",
            boxShadow: "0 20px 50px rgba(0, 0, 0, 0.6)",
          }}
        >
          <div
            style={{
              width: "56px",
              height: "56px",
              borderRadius: "50%",
              background: "rgba(239, 68, 68, 0.12)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              margin: "0 auto 16px",
              color: "#ef4444",
            }}
          >
            <ShieldAlert size={28} />
          </div>
          <h1 style={{ fontSize: "20px", fontWeight: 700, margin: "0 0 8px", color: "#ffffff" }}>
            403 · Access Denied
          </h1>
          <p style={{ fontSize: "13.5px", color: "#a494ba", lineHeight: "1.5", margin: "0 0 24px" }}>
            This resource requires server-verified administrator credentials. Your account is not authorized to view the control panel.
          </p>
          <Link
            href="/app"
            style={{
              display: "inline-block",
              padding: "10px 20px",
              borderRadius: "8px",
              background: "rgba(255, 255, 255, 0.08)",
              border: "1px solid rgba(255, 255, 255, 0.14)",
              color: "#ffffff",
              fontSize: "13px",
              fontWeight: 500,
              textDecoration: "none",
            }}
          >
            Return to NEXUS
          </Link>
        </div>
      </main>
    );
  }

  return <AdminDashboard adminEmail={admin.email} adminUid={admin.id} />;
}
