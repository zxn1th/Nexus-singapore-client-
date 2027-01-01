import { useState } from "react";
import { Inbox, MailCheck, Send } from "lucide-react";
import type { Assignment, CaseDetail, Dashboard, Reminder } from "@/lib/nexus/immigration/types";
import type { Controls } from "./ImmigrationClient";
import { Alert, CopyLink, dateTime, Dialog } from "./ui";
import s from "./workspace.module.css";

type Props = {detail: CaseDetail; ops: Controls};
const roles: Record<Assignment, string> = {PREPARER: "Preparer", REVIEWER: "Reviewer", BOTH: "Preparer and reviewer"};
const states: Record<Reminder["status"], string> = {
  DRAFT: "Draft", APPROVED: "Approved · Awaiting dispatch", DISPATCHING: "Dispatching",
  CANCELLED: "Cancelled", REJECTED: "Rejected", ACCEPTED: "Accepted by provider",
  SENT: "Sent", DELIVERED: "Delivered", FAILED: "Failed", UNKNOWN: "Awaiting confirmation",
  REVIEWED: "Reviewed · Delivery unconfirmed",
};

export function AssignmentEditor({detail, ops, data, close}: Props & {data: Dashboard; close: () => void}) {
  const [userId, setUserId] = useState(data.members.find(m => !detail.assignments.some(a => a.userId === m.id))?.id ?? data.userId);
  const current = detail.assignments.find(a => a.userId === userId);
  const lastAdmin = userId === data.userId && !data.members.some(m =>
    m.admin && m.id !== userId && detail.assignments.some(a => a.userId === m.id));
  return <Dialog title="Manage staff" close={close} busy={ops.busy} error={ops.error}>
    <div className={s.stack}>
      <p>Preparers collect files and draft reminders. Reviewers confirm checklists, verify documents and export packs.</p>
      <div>{detail.assignments.map(person => <div key={person.userId} className={s.ruleRow}>
        <strong>{person.name}</strong><span>{roles[person.role]}</span>
      </div>)}</div>
      <form className={s.stack} onSubmit={async e => {
        e.preventDefault();
        const role = new FormData(e.currentTarget).get("role");
        if (await ops.run("assign", {userId, role})) close();
      }}>
        <label className={s.field}>Staff member<select value={userId} onChange={e => setUserId(e.target.value)}>
          {data.members.map(m => <option key={m.id} value={m.id}>{m.name}{m.admin ? " · Admin" : ""}</option>)}
        </select></label>
        <label className={s.field}>Case role<select key={userId} name="role" defaultValue={current?.role ?? "PREPARER"}>
          {Object.entries(roles).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
          {current && userId !== detail.ownerId && !lastAdmin && <option value="REMOVE">Remove access</option>}
        </select></label>
        {lastAdmin && userId !== detail.ownerId && <p>Assign another active admin before removing yourself.</p>}
        <div className={s.actions}><button disabled={ops.busy} className={s.primary}>Save assignment</button></div>
      </form>
    </div>
  </Dialog>;
}

export function Reminders({detail, ops, local}: Props & {local: boolean}) {
  const [edit, setEdit] = useState<{reminder: Reminder; revision: number}>();
  const [review, setReview] = useState<{reminderId: string; revision: number}>();
  const [link, setLink] = useState<string>();
  function close() { ops.clear(); setEdit(undefined); setReview(undefined); setLink(undefined); }
  return <>
    <div className={s.pad}>
      <h2>Reminders</h2>
      <p>{detail.ksk ? "Nexus drafts requests for consultant approval. Approved requests go to the local test inbox." :
        local ? "Preview only until approved. Delivery goes to the local test inbox." : "Check the requested items and link before approval."}</p>
      {detail.reminders.length === 0 && <p>No reminders to review.</p>}
    </div>
    {detail.reminders.map(reminder => {
      const payload = {reminderId: reminder.id};
      const draft = reminder.status === "DRAFT";
      const cancellable = reminder.retryable || ["DRAFT", "APPROVED"].includes(reminder.status);
      return <article key={reminder.id} className={s.lineItem}>
        <div className={s.row}>
          <span data-color={reminder.testInbox ? "green" : draft ? "blue" : "neutral"} className={s.badge}>
            {reminder.testInbox ? "Delivered to test inbox" : states[reminder.status]}
          </span>
          <span className={s.hint}>{dateTime(reminder.createdAt)} SGT</span>
        </div>
        {reminder.testInbox && <strong className={s.inline}><Inbox size={17}/>Local test inbox</strong>}
        <p className={s.message}>{reminder.text}</p>
        {draft && <p className={s.hint}>The upload link is inserted at dispatch. Changes to outstanding items cancel this draft.</p>}
        {reminder.error && <Alert>{reminder.error}</Alert>}
        {reminder.status === "UNKNOWN" && <p>An assigned administrator must check the {local ? "test inbox" : "provider history"} before another reminder can be drafted.</p>}
        <div className={s.inline}>
          {detail.ksk && reminder.testInbox && detail.canPrepare && <button className={s.secondary} disabled={ops.busy}
            onClick={async () => setLink((await ops.run("ksk-inbox-link", payload))?.link)}>View test inbox upload link</button>}
          {draft && detail.canPrepare && <button className={s.secondary} disabled={ops.busy}
            onClick={() => { ops.clear(); setEdit({reminder, revision: detail.revision}); }}>Edit draft</button>}
          {cancellable && (detail.canPrepare || detail.canApprove) && <button className={s.secondary} disabled={ops.busy}
            onClick={() => ops.run("cancel", payload)}>Cancel reminder</button>}
          {draft && detail.canApprove && <>
            <button className={s.secondary} disabled={ops.busy} onClick={() => ops.run("reject", payload)}>Reject</button>
            <button className={s.primary} disabled={ops.busy} onClick={() => ops.run("approve", payload)}>
              <Send size={15}/>{local ? "Approve for test inbox" : "Approve reminder"}</button>
          </>}
          {reminder.status === "UNKNOWN" && detail.canApprove && <button className={s.secondary} disabled={ops.busy}
            onClick={() => { ops.clear(); setReview({...payload, revision: detail.revision}); }}>Review delivery</button>}
          {reminder.retryable && detail.canApprove && <button className={s.secondary} disabled={ops.busy}
            onClick={() => ops.run("retry", payload)}><MailCheck size={16}/>Retry reminder</button>}
        </div>
      </article>;
    })}
    {link && <Dialog title="Test inbox upload link" close={close}>
      <div className={s.stack}>
        <p>Copy this link into a separate signed-out browser on this device.</p>
        <CopyLink link={link}/>
        <div className={s.actions}>
          <button className={s.secondary} onClick={close}>Done</button>
          <a className={s.primary} href={link} target="_blank" rel="noopener noreferrer">Open upload page</a>
        </div>
      </div>
    </Dialog>}
    {review && <Dialog title="Review delivery" close={close} error={ops.error} busy={ops.busy}>
      <form className={s.stack} onSubmit={async e => {
        e.preventDefault();
        const reason = new FormData(e.currentTarget).get("reason");
        if (await ops.run("reconcile", {...review, reason})) close();
      }}>
        <p>Check the {local ? "test inbox" : "provider history"} first. The message may have been sent.</p>
        <label className={s.field}>What did you check and find?
          <textarea required rows={4} minLength={8} maxLength={500} name="reason" />
        </label>
        <p>Leave out private links and credentials. Closing this review revokes the upload link and keeps delivery unconfirmed. A new message requires a separate draft and approval.</p>
        <div className={s.actions}><button className={s.primary} disabled={ops.busy}>Record review and revoke link</button></div>
      </form>
    </Dialog>}
    {edit && <Dialog title="Edit draft" close={close} error={ops.error} busy={ops.busy}>
      <form className={s.stack} onSubmit={async e => {
        e.preventDefault();
        const text = new FormData(e.currentTarget).get("text");
        if (await ops.run("edit", {text, reminderId: edit.reminder.id, revision: edit.revision})) close();
      }}>
        <label className={s.field}>Message<textarea required rows={8} maxLength={1200} name="text" defaultValue={edit.reminder.text}/></label>
        <p>Keep the {"{{upload_link}}"} placeholder. The revised message needs a fresh approval.</p>
        <div className={s.actions}><button className={s.primary} disabled={ops.busy}>Save draft</button></div>
      </form>
    </Dialog>}
  </>;
}
