import Link from "next/link";
import { NexusMark } from "@/components/nexus/Primitives";
import { Compass, ArrowLeft } from "lucide-react";

export default function NotFound() {
  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "radial-gradient(ellipse at 50% 25%, #161226 0%, #0c0a14 70%)",
        color: "#ffffff",
        fontFamily: "var(--font-sans, system-ui, -apple-system, sans-serif)",
        padding: "24px",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "460px",
          padding: "40px 32px",
          borderRadius: "16px",
          background: "rgba(20, 17, 34, 0.75)",
          backdropFilter: "blur(24px)",
          border: "1px solid rgba(255, 255, 255, 0.08)",
          boxShadow: "0 24px 48px rgba(0, 0, 0, 0.6)",
          textAlign: "center",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: "20px",
        }}
      >
        <NexusMark size={48} />

        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
            padding: "4px 12px",
            borderRadius: "999px",
            background: "rgba(168, 85, 247, 0.12)",
            border: "1px solid rgba(168, 85, 247, 0.25)",
            fontSize: "12px",
            fontWeight: 500,
            color: "#c084fc",
            letterSpacing: "0.04em",
          }}
        >
          <Compass size={14} />
          <span>RESOURCE NOT FOUND · 404</span>
        </div>

        <div>
          <h1
            style={{
              fontSize: "24px",
              fontWeight: 600,
              margin: "0 0 8px 0",
              letterSpacing: "-0.02em",
            }}
          >
            Coordinate Outside Network
          </h1>
          <p
            style={{
              fontSize: "14px",
              lineHeight: 1.6,
              color: "#9ca3af",
              margin: 0,
            }}
          >
            The requested neural endpoint or node does not exist within the NEXUS operational perimeter.
          </p>
        </div>

        <div style={{ display: "flex", gap: "12px", marginTop: "8px" }}>
          <Link
            href="/app"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              padding: "10px 20px",
              borderRadius: "8px",
              background: "linear-gradient(135deg, #7c3aed, #4f46e5)",
              color: "#ffffff",
              textDecoration: "none",
              fontSize: "14px",
              fontWeight: 500,
              boxShadow: "0 4px 14px rgba(124, 58, 237, 0.3)",
            }}
          >
            <ArrowLeft size={16} />
            Return to Workspace
          </Link>

          <Link
            href="/"
            style={{
              display: "inline-flex",
              alignItems: "center",
              padding: "10px 20px",
              borderRadius: "8px",
              background: "rgba(255, 255, 255, 0.05)",
              border: "1px solid rgba(255, 255, 255, 0.1)",
              color: "#d1d5db",
              textDecoration: "none",
              fontSize: "14px",
              fontWeight: 500,
            }}
          >
            Home
          </Link>
        </div>
      </div>
    </div>
  );
}
