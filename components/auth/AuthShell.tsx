import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import Brand from "./Brand";
import s from "./auth.module.css";

export default function AuthShell({ children }: { children: ReactNode }) {
  return (
    <main className={s.page}>
      <aside className={s.sidebar}>
        <Link href="/" aria-label="Nexus Workforce home" prefetch={false}>
          <Brand />
        </Link>
        <div className={s.description}>
          <h2>
            One place for the work that needs <em>your review.</em>
          </h2>
          <div className={s.stack} aria-hidden="true" />
        </div>
        <Link className={s.back} href="/" prefetch={false}>
          <ArrowLeft size={16} /> Back to overview
        </Link>
      </aside>
      <div className={s.content}>
        <section className={s.surface}>{children}</section>
      </div>
    </main>
  );
}
