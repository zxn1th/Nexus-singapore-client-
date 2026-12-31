"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { BriefcaseBusiness, CalendarClock, CheckCircle2, RefreshCw } from "lucide-react";
import { customerProduct, channels } from "@/lib/nexus/customer-work/products";
import { jobs, type Job } from "@/lib/nexus/customer-work/jobs";
import type { WorkBoard } from "@/lib/nexus/customer-work/service";
import styles from "./work.module.css";

type Task = WorkBoard["items"][number];
type Command = Record<string, unknown>;
type Submit = (command: Command) => Promise<boolean>;
const product = customerProduct();
const entries = Object.keys(jobs) as Job[];

function WorkItem({ item, board, submit, approvals }: {
  item: Task; board: WorkBoard; submit: Submit; approvals: string;
}) {
  const [method, setMethod] = useState("");
  const [text, setText] = useState(item.draft || "");
  const job = jobs[item.job as Job];
  const cash = item.job === "cash";
  const canReply = job[2] === "reply";
  const locked = item.status && ["APPROVED","PENDING","EXECUTING","REVIEW_REQUIRED"].includes(item.status);
  const options = board.connected.flatMap(a => {
    if (a.key === "google_calendar") return [{ key: "calendar.create_event", name: "30 min calendar hold", account: a }];
    if (!canReply) return [];
    if (a.key === "whatsapp_business" && item.contact.startsWith("+"))
      return [{ key: "whatsapp.send_message", name: "WhatsApp reply", account: a }];
    if (a.key === "google_gmail" && item.contact.includes("@")) return [
      { key: "gmail.create_draft", name: "Gmail draft", account: a },
      { key: "gmail.send_message", name: "Gmail send", account: a },
    ];
    return [];
  });
  const choice = options.find(o => method === o.key + "/" + o.account.id);
  const act = (action: string, fields: Command) => submit({ action, id: item.id, revision: item.revision, ...fields });
  function form(handler: (data: FormData) => void) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      handler(new FormData(event.currentTarget));
    };
  }
  return <article className={styles.card}>
    <div className={styles.row}>
      <strong>{job[0]}</strong>
      {!item.closed && <span className={item.dueOn <= board.today ? styles.due : ""}><CalendarClock size={15}/> Due {item.dueOn}</span>}
      {item.status && <Link href={approvals}>{item.status.replaceAll("_", " ")} · Approvals</Link>}
    </div>
    <h3>{item.customer}</h3>
    {item.contact && <small>{item.contact}</small>}
    <p className={styles.notes}>{item.request}</p>
    {item.closed ? <p className={styles.decision}><CheckCircle2 size={16}/> {item.outcome}</p> : <p>{item.next}</p>}
    {item.draft && <>
      <small>{item.model} · {item.evidence}</small>
      {item.closed || locked || item.status === "EXECUTED" || cash ? <pre>{item.draft}</pre> :
        <label>Review draft<textarea rows={6} value={text} onChange={e => setText(e.target.value)} /></label>}
    </>}
    {!item.closed && !locked && <>
      {item.status !== "EXECUTED" && <>
        <form onSubmit={form(data => act("prepare", cash ?
          { opening: Number(data.get("opening")), costs: Number(data.get("costs")) } :
          { sources: data.getAll("sources"), documents: data.has("docs") }))}>
          {cash ? <div className={styles.row}>
            <label>Opening cash (SGD)<input required name="opening" type="number" min="0" step=".01" max="1000000000" /></label>
            <label>Weekly costs (SGD)<input required name="costs" type="number" min="0" step=".01" max="1000000000" /></label>
          </div> : <details>
            <summary>Choose additional sources</summary>
            <label><input type="checkbox" name="docs" /> Second Brain excerpts matching this name</label>
            {board.connected.filter(a => a.key !== "whatsapp_business" &&
              (a.key !== "google_gmail" || item.contact.includes("@") || item.job === "inbox")).map(a =>
              <label key={a.id}><input type="checkbox" name="sources" value={a.id}/> {channels[a.key].label} · {a.name} · {
                a.key === "google_calendar" ? "event times" : a.key === "google_drive" ? "matching filenames" :
                item.contact.includes("@") ? "sender snippets" : "recent inbox snippets"}</label>)}
          </details>}
          {!cash && <small>Your AI provider receives the customer or project name, notes, selected excerpts and, when memory is on, {item.job === "priorities" ? "open workspace requests" : "matching customer history"}.</small>}
          <button className={styles.primary}>{cash ? "Calculate 13 weeks" : item.draft ? "Replace draft" : "Prepare draft"}</button>
        </form>
        {item.draft && !cash && options.length > 0 && <form onSubmit={form(data => {
          if (!choice) return;
          const start = data.get("start");
          void act("queue", { connection: choice.account.id, method: choice.key, text, ...(start ? { start: new Date(String(start)).toISOString() } : {}) });
        })}>
          <label>Next action<select value={method} required onChange={e => setMethod(e.target.value)}>
            <option value="">Choose an account and action</option>
            {options.map(o => <option key={o.key + o.account.id} value={o.key + "/" + o.account.id}>{o.name} · {o.account.name}</option>)}
          </select></label>
          {choice?.key === "calendar.create_event" && <label>Start in your local time · saves the text to this calendar without inviting anyone<input type="datetime-local" required name="start"/></label>}
          {choice?.key === "whatsapp.send_message" && <small>Only reply within an active customer service window.</small>}
          {choice && <button disabled={!text.trim() || text.length > 4000}>Request approval</button>}
          {choice && text.length > 4000 && <small>Shorten the draft to 4,000 characters for approval.</small>}
        </form>}
        {item.draft && !cash && !options.length && <small>Connect a matching account in Integrations to request an action.</small>}
      </>}
      <details>
        <summary>Change due date or record a decision</summary>
        <form className={styles.row} onSubmit={form(data => act("reschedule", { dueOn: data.get("dueOn") }))}>
          <label>Next follow-up<input name="dueOn" type="date" defaultValue={item.dueOn} required/></label><button>Change date</button>
        </form>
        <form onSubmit={form(data => act("resolve", { decision: data.get("decision"), finalDraft: text.trim() || undefined }))}>
          <label>Decision or outcome<textarea name="decision" rows={2} required maxLength={1200}/></label>
          <button>Save decision and close</button>
        </form>
      </details>
    </>}
  </article>;
}

export default function CustomerWork({ workspaceId, initial }: { workspaceId: string; initial: WorkBoard }) {
  const base = "/app/w/" + encodeURIComponent(workspaceId);
  const endpoint = "/api/workspaces/" + encodeURIComponent(workspaceId) + "/customer-work";
  const [board, setBoard] = useState(initial);
  const [job, setJob] = useState<Job>("reception");
  const [filter, setFilter] = useState({ closed: false, page: 0, q: "" });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const creation = useRef("");
  const search = useRef<HTMLInputElement>(null);
  async function update(next = filter, command?: Command) {
    setBusy(true);
    let saved = false;
    setNotice(command?.action === "prepare" ? "Preparing work…" : "Updating…");
    try {
      if (command) {
        const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(command) });
        if (!response.ok) throw Error((await response.json() as { error?: string }).error || "Unable to save.");
        saved = true;
      }
      const params = new URLSearchParams({ q: next.q, page: String(next.page), closed: next.closed ? "1" : "0" });
      const response = await fetch(endpoint + "?" + params, { cache: "no-store" });
      if (!response.ok) throw Error("Refresh to reload customer work.");
      setBoard(await response.json());
      setFilter(next);
      if (search.current) search.current.value = next.q;
      setNotice(command?.action === "queue" ? "Waiting for approval. Nothing has been sent." : saved ? "Saved." : "");
    } catch (e) {
      setNotice(saved ? "Saved. Refresh to reload the list." : e instanceof Error ? e.message : "Refresh before retrying.");
    } finally { setBusy(false); }
    return saved;
  }
  async function assign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    creation.current ||= crypto.randomUUID();
    const data = Object.fromEntries(new FormData(form));
    if (await update({ q: "", page: 0, closed: false }, { ...data, action: "create", id: creation.current, job })) {
      creation.current = "";
      form.reset();
    }
  }
  return <main className={"subpage-content " + styles.work}>
    <div className={styles.row}><strong>{product.brand} · {product.assistant}</strong>
      <Link href={base + "/workforce"}>AI Workforce</Link>
      <Link href={base + "/connections"}>Integrations</Link><Link href={base + "/ai"}>AI Setup</Link>
      <Link href={base + "/approvals"}>Approvals</Link>
    </div>
    <h1>Customer work</h1>
    <p>Assign work, review the result and keep a record of decisions. Due dates use Singapore time.</p>
    <div className={styles.notice} role="status">{notice}</div>
    <fieldset disabled={busy} className={styles.grid}>
      <form className={styles.card} onSubmit={assign}>
        <h2><BriefcaseBusiness size={19}/> Assign a task</h2>
        <label>Worker task<select value={job} onChange={e => setJob(e.target.value as Job)}>
          {entries.map(key => <option key={key} value={key}>{jobs[key][0]}</option>)}
        </select></label>
        <p>{jobs[job][1]}</p>
        <label>Customer or project<input name="customer" autoComplete="off" maxLength={100} required /></label>
        <label>Email or +phone {jobs[job][2] !== "reply" && "(optional)"}<input name="contact" maxLength={254} required={jobs[job][2] === "reply"} /></label>
        <label>Due date<input name="dueOn" type="date" required defaultValue={board.today}/></label>
        <label>Notes or transcript<textarea name="request" placeholder={product.example} rows={5} required maxLength={5000}/></label>
        <small>Visible to workspace owners and admins. Leave out credentials.</small>
        <button className={styles.primary}>Add task</button>
      </form>
      <section className={styles.stack}>
        <div className={styles.row}>
          {[false,true].map(closed => <button key={String(closed)} aria-pressed={filter.closed === closed}
            onClick={() => update({ ...filter, closed, page: 0 })}>{closed ? "Decisions" : "Open"} {filter.closed === closed && "· " + board.count}</button>)}
          <button onClick={() => update()} aria-label="Refresh work"><RefreshCw size={16}/></button>
        </div>
        <form className={styles.row} onSubmit={e => { e.preventDefault(); void update({ ...filter, page: 0, q: search.current?.value.trim() || "" }); }}>
          <input aria-label="Search work" type="search" maxLength={100} ref={search} placeholder="Search customers, notes and decisions"/><button>Find</button>
        </form>
        {board.items.map(item => <WorkItem key={item.id + "/" + item.revision} {...{ item, board }} approvals={base + "/approvals"} submit={command => update(filter, command)} />)}
        {!board.items.length && <p className={styles.card}>{filter.q ? "No matching records." : filter.closed ? "Closed tasks and decisions will appear here." : "No open tasks. Assign the first one here."}</p>}
        <div className={styles.row}>
          {filter.page > 0 && <button onClick={() => update({ ...filter, page: filter.page - 1 })}>Previous</button>}
          {(filter.page + 1) * 25 < board.count && <button onClick={() => update({ ...filter, page: filter.page + 1 })}>Next</button>}
        </div>
      </section>
    </fieldset>
  </main>;
}
