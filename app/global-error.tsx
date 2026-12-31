"use client";

export default function GlobalError({ retry }: { retry: () => void }) {
  return (
    <html lang="en-SG">
      <head><title>Unable to open Nexus Workforce</title></head>
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#f2f6fb", color: "#102940" }}>
        <main style={{ margin: "12vh auto", maxWidth: "32rem", padding: "1.5rem", lineHeight: 1.6 }}>
          <strong>Nexus Workforce</strong>
          <h1 style={{ lineHeight: 1.2 }}>We couldn’t open your workspace</h1>
          <p role="alert">Try loading the page again. If you just submitted a task or payment, check its status before submitting it again.</p>
          <button type="button" onClick={retry} style={{ background: "#102940", color: "#fff", border: 0, borderRadius: 8, padding: "0.8rem 1.2rem", font: "inherit", cursor: "pointer" }}>Try again</button>
        </main>
      </body>
    </html>
  );
}
