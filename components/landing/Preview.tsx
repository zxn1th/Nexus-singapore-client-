"use client";

import { useState } from "react";
import {
  ArrowUpRight,
  BookOpenCheck,
  BriefcaseBusiness,
  CalendarDays,
  Check,
  ClipboardList,
  FileText,
  Landmark,
  Megaphone,
  MessagesSquare,
  RotateCcw,
} from "lucide-react";
import s from "./landing.module.css";

const examples = [
  {
    agent: "Operations",
    icon: ClipboardList,
    task: "Review the weekly brief",
    status: "Ready to review",
    note: "Two supplier updates and a delivery change are ready for your review.",
  },
  {
    agent: "Sales",
    icon: MessagesSquare,
    task: "Follow up with a client",
    status: "Draft prepared",
    note: "A follow-up draft includes the client’s question and a proposed next meeting.",
  },
  {
    agent: "Executive assistant",
    icon: CalendarDays,
    task: "Plan tomorrow’s meetings",
    status: "Check calendar",
    note: "Two meetings overlap. Review suggested times before changing your calendar.",
  },
  {
    agent: "Finance",
    icon: Landmark,
    task: "Check a supplier invoice",
    status: "Needs approval",
    note: "Compare the proposed amount and recipient with the original invoice.",
  },
  {
    agent: "Marketing",
    icon: Megaphone,
    task: "Review the launch plan",
    status: "Draft prepared",
    note: "A first draft lists the campaign milestones, channels and owners.",
  },
];

export function WorkforcePreview() {
  const [selected, setSelected] = useState(0);
  const example = examples[selected];
  return (
    <section
      id="workforce"
      className={s.preview}
      aria-label="Explore AI assistants"
    >
      <header>
        <span>
          <BriefcaseBusiness size={18} /> Business workspace
        </span>
        <span>Example</span>
      </header>
      <div className={s.taskList}>
        <h2>AI assistants</h2>
        {examples.map(({ agent, icon: Icon, task }, index) => (
          <button
            key={agent}
            aria-pressed={selected === index}
            onClick={() => setSelected(index)}
          >
            <Icon size={18} />
            <strong>{agent}</strong>
            <span>{task}</span>
            <ArrowUpRight size={15} />
          </button>
        ))}
      </div>
      <div className={s.detail} aria-live="polite" aria-atomic="true">
        <strong>
          <FileText size={16} />
          {example.agent} · {example.status}
        </strong>
        <p>{example.note}</p>
      </div>
    </section>
  );
}

export function ApprovalExample() {
  const [approved, setApproved] = useState(false);
  return (
    <article className={s.proposal}>
      <header>
        <span>
          <BookOpenCheck size={18} /> Approval example
        </span>
        <span data-approved={approved} role="status">
          {approved ? "Approved" : "Pending"}
        </span>
      </header>
      <div>
        <h3>Supplier payment proposal</h3>
        <strong>S$2,480.00</strong>
        <details>
          <summary>Inspect evidence</summary>
          <dl>
            <div>
              <dt>Recipient</dt>
              <dd>Meridian Studio Pte. Ltd.</dd>
            </div>
            <div>
              <dt>Invoice</dt>
              <dd>MS-1026</dd>
            </div>
            <div>
              <dt>Prepared by</dt>
              <dd>Finance assistant</dd>
            </div>
            <div>
              <dt>Account</dt>
              <dd>Sample ledger</dd>
            </div>
          </dl>
        </details>
        <div className={s.actions}>
          <button className={s.primary} onClick={() => setApproved(!approved)}>
            {approved ? <RotateCcw size={16} /> : <Check size={16} />}
            {approved ? "Reset example" : "Approve example"}
          </button>
          <small>Example only. No funds move.</small>
        </div>
      </div>
    </article>
  );
}
