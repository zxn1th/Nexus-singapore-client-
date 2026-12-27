import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft, Check, ClipboardList, FileCheck, Mail } from "lucide-react";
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
          <div className={s.sample} aria-hidden="true">
            <p>Example workspace</p>
            <div>
              <ClipboardList size={18} />
              <span>Prepare the weekly brief</span>
              <Check size={17} />
            </div>
            <div>
              <FileCheck size={18} />
              <span>Review supporting files</span>
              <Check size={17} />
            </div>
            <div>
              <Mail size={18} />
              <span>Approve a follow-up</span>
              <strong>Pending</strong>
            </div>
          </div>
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
