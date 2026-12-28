"use client";

import { useState } from "react";
import { RefreshCw, TriangleAlert } from "lucide-react";

export default function ErrorPage({ retry }: { retry: () => void }) {
  const [signingOut, setSigningOut] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signOut() {
    setSigningOut(true);
    setFailed(false);
    try {
      const response = await fetch("/api/auth/session", { method: "DELETE" });
      if (!response.ok) throw Error();
      window.location.replace("/login");
    } catch {
      setFailed(true);
      setSigningOut(false);
    }
  }

  return (
    <main className="nexus-page-message">
      <section className="nexus-page-message-card">
        <TriangleAlert size={30} aria-hidden="true" />
        <h1>We couldn’t load this page</h1>
        <p>Check your connection and try again. If you were saving work, check its status before resubmitting.</p>
        <div className="nexus-page-message-actions">
          <button className="control primary" onClick={retry}><RefreshCw size={16} /> Try again</button>
          <a className="control secondary" href="/login">Sign in</a>
          <button className="control secondary" disabled={signingOut} onClick={signOut}>
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
        {failed && <p role="alert">Sign-out failed. Your session may still be active. Try again when you’re connected.</p>}
      </section>
    </main>
  );
}
