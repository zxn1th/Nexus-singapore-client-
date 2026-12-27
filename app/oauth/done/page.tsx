/**
 * Where the system browser lands after a connector sign-in started from the desktop app.
 * No session is needed here: the callback already saved the connection, and the NEXUS
 * window polls for it. This page only tells the person what happened and what to do next.
 */
export const dynamic = "force-dynamic";

const NAMES: Record<string, string> = {
  instagram: "Instagram",
  google_gmail: "Gmail",
  google_calendar: "Google Calendar",
  google_drive: "Google Drive",
  microsoft: "Microsoft 365",
  xero: "Xero",
  github: "GitHub",
  slack: "Slack",
};

function pick(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] || "" : value || "";
}

export default async function OAuthDonePage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await props.searchParams;
  const service = pick(params.service);
  const name = NAMES[service] || "the service";
  const connected = pick(params.connected);
  const rawError = pick(params.oauth_error);
  let error = "";
  if (rawError) {
    try {
      error = decodeURIComponent(rawError);
    } catch {
      error = rawError;
    }
  }
  const ok = Boolean(connected) && !error;

  return (
    <main
      style={{
        minHeight: "100vh",
        margin: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#08090e",
        color: "#e5e7eb",
        fontFamily: "Inter, Segoe UI, system-ui, sans-serif",
        padding: "24px",
      }}
    >
      <div
        style={{
          maxWidth: "440px",
          width: "100%",
          background: "rgba(15, 23, 42, 0.7)",
          border: "1px solid rgba(255,255,255,0.08)",
          borderRadius: "16px",
          padding: "28px 28px 24px",
          textAlign: "center",
        }}
      >
        <div
          aria-hidden
          style={{
            width: "48px",
            height: "48px",
            borderRadius: "50%",
            margin: "0 auto 16px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: "22px",
            background: ok ? "rgba(16,185,129,0.15)" : "rgba(239,68,68,0.15)",
            color: ok ? "#34d399" : "#f87171",
            border: `1px solid ${ok ? "rgba(16,185,129,0.4)" : "rgba(239,68,68,0.4)"}`,
          }}
        >
          {ok ? "✓" : "!"}
        </div>
        <h1 style={{ fontSize: "20px", margin: "0 0 8px", color: "#fff" }}>{ok ? `${name} is connected` : `${name} was not connected`}</h1>
        <p style={{ fontSize: "14px", lineHeight: 1.6, color: "#cbd5e1", margin: "0 0 16px" }}>
          {ok
            ? "You can close this tab and go back to NEXUS. The Integrations page there updates by itself."
            : error || "The sign-in did not finish. Go back to NEXUS and try Connect again."}
        </p>
        <p style={{ fontSize: "12px", color: "#64748b", margin: 0 }}>NEXUS AI OS · this tab can be closed</p>
      </div>
    </main>
  );
}
