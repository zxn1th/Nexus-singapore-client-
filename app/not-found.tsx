import Link from "next/link";
import { ArrowLeft, Compass } from "lucide-react";

export default function NotFound() {
  return (
    <main className="nexus-page-message">
      <section className="nexus-page-message-card">
        <Compass aria-hidden="true" size={32} />
        <h1>Page not found</h1>
        <p>The page may have moved or the address may be incorrect.</p>
        <div className="nexus-page-message-actions">
          <Link className="control primary" href="/app?all=1"><ArrowLeft size={16} /> All workspaces</Link>
          <Link className="control secondary" href="/">Home</Link>
        </div>
      </section>
    </main>
  );
}
