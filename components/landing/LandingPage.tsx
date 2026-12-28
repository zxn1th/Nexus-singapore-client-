import Link from "next/link";
import {
  ArrowRight,
  ArrowDown,
  Building2,
  Clock3,
  Layers3,
  UserRound,
} from "lucide-react";
import Brand from "@/components/auth/Brand";
import { type NexusUser, userName } from "@/lib/auth/types";
import { WorkforcePreview, ApprovalExample } from "./Preview";
import s from "./landing.module.css";

const workspaces = [
  {
    icon: UserRound,
    title: "Personal",
    text: "Plan your week and keep your own notes, tasks and appointments together.",
  },
  {
    icon: Building2,
    title: "Business",
    text: "Give your team a shared place to follow up with clients and review requests.",
  },
  {
    icon: Layers3,
    title: "Multiple businesses",
    text: "Switch between companies while keeping each team’s connections and work separate.",
  },
];

export default function LandingPage({ user }: { user: NexusUser | null }) {
  const local = process.env.NEXUS_DESKTOP === "1";
  const destination = user ? "/app" : local ? "/login" : "/signup";
  const action = user ? "Open workspace" : local ? "Sign in" : "Create account";

  return (
    <div className={s.page}>
      <a href="#main" className={s.skip}>
        Skip to content
      </a>
      <header className={s.header}>
        <div className={s.wrap}>
          <Link href="/" aria-label="Nexus Workforce home">
            <Brand />
          </Link>
          <nav aria-label="Overview">
            <a href="#workspaces">Workspaces</a>
            <a href="#workforce">AI assistants</a>
            <a href="#governance">Approvals</a>
            <a href="#singapore">Singapore</a>
          </nav>
          <div className={s.actions}>
            {user ? (
              <span className={s.name}>{userName(user)}</span>
            ) : (
              !local && (
                <Link href="/login" className={s.textLink}>
                  Sign in
                </Link>
              )
            )}
            <Link href={destination} className={s.primary}>
              {action}
              <ArrowRight size={16} />
            </Link>
          </div>
        </div>
      </header>
      <main id="main">
        <section className={s.hero}>
          <div className={s.wrap}>
            <div className={s.intro}>
              <p className={s.kicker}>Nexus Workforce</p>
              <h1>
                Your AI team, <em>in one place.</em>
              </h1>
              <p className={s.lead}>
                Ask your agents to plan the day, draft follow-ups and check invoices. Review their work before anything goes out.
              </p>
              <div className={s.actions}>
                <Link href={destination} className={s.primary}>
                  {action}
                  <ArrowRight size={18} />
                </Link>
                <a href="#workforce" className={s.textLink}>
                  Explore assistants
                  <ArrowDown size={16} />
                </a>
              </div>
            </div>
            <div className={s.stack} aria-hidden="true" />
          </div>
        </section>
        <section className={s.assistants} id="workforce">
          <div className={s.wrap}>
            <div className={s.intro}>
              <p className={s.kicker}>AI assistants</p>
              <h2>Choose an agent for the job.</h2>
              <p className={s.lead}>Select an assistant to explore a sample task and see what you’ll review.</p>
            </div>
            <WorkforcePreview />
          </div>
        </section>
        <section id="workspaces" className={s.workspaces}>
          <div className={s.wrap}>
            <p className={s.kicker}>Workspaces</p>
            <h2>Keep each team’s work in its own space.</h2>
            <div className={s.options}>
              {workspaces.map(({ title, icon: Icon, text }) => (
                <div key={title}>
                  <Icon size={24} />
                  <h3>{title}</h3>
                  <p>{text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
        <section id="governance" className={s.approvals}>
          <div className={s.wrap}>
            <div className={s.intro}>
              <p className={s.kicker}>Approvals</p>
              <h2>Review the details before you decide.</h2>
              <p className={s.lead}>
                Check who requested an action, what it affects and which account
                it uses. Approve the proposal or send it back for changes.
              </p>
            </div>
            <ApprovalExample />
          </div>
        </section>
        <section id="singapore" className={s.region}>
          <div className={s.wrap}>
            <div>
              <p className={s.kicker}>
                <Clock3 size={16} /> Singapore
              </p>
              <h2>Work in local time and currency.</h2>
              <p>
                Choose Singapore time, English (Singapore) and SGD in your
                regional settings.
              </p>
            </div>
            <Link
              href={user ? "/app/settings" : destination}
              className={s.primary}
            >
              {user ? "Regional settings" : action}
              <ArrowRight size={17} />
            </Link>
          </div>
        </section>
      </main>
      <footer className={s.footer}>
        <div className={s.wrap}>
          <Link href="/">
            <Brand />
          </Link>
          <nav aria-label="Workspace links">
            <Link href="/app">Workspace</Link>
            <Link href="/app/profile">Profile</Link>
            <Link href="/app/settings">Settings</Link>
            {!user && <Link href="/login">Sign in</Link>}
            {!user && !local && (
              <Link href="/forgot-password">Forgot password?</Link>
            )}
          </nav>
        </div>
      </footer>
    </div>
  );
}
