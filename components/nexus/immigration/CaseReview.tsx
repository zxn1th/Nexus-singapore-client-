import Link from "next/link";
import { useState } from "react";
import {
  ArrowLeft, Check, ChevronRight, CircleCheck, Clock3, Download, FileCheck2, Files,
  FileSearch, Link2, ListChecks, Mail, MessageSquareText, PencilLine, ShieldCheck, Users,
} from "lucide-react";
import type { CaseDetail, Dashboard, Finding } from "@/lib/nexus/immigration/types";
import type { Controls } from "./ImmigrationClient";
import { Alert, CopyLink, dateTime, Dialog } from "./ui";
import EmploymentReview from "./EmploymentReview";
import { support } from "@/lib/nexus/immigration/profile";
import { Progress, Status } from "./CaseList";
import { ChecklistEditor, DocumentPreview, pageExcerpts } from "./Documents";
import { AssignmentEditor, Reminders } from "./FollowUp";
import s from "./workspace.module.css";

type Props = {detail: CaseDetail; data: Dashboard; ops: Controls};
type Panel = "Documents" | "Findings" | "Reminders" | "History";
type Modal = {type: "checklist" | "assign"} | {type: "link"; link: string; draft?: true; questionnaire?: true} |
  {type: "preview"; documentId: string; page: number} | {type: "resolve"; finding: Finding};

const groups = {OFFICIAL: "Official", SUPPORTING: "Consultant request", OPTIONAL: "Optional"};
const colors = {Missing: "amber", Received: "neutral", "Needs review": "blue", Verified: "green"};
const sections = [
  {label: "Documents", icon: Files}, {label: "Findings", icon: FileSearch},
  {label: "Reminders", icon: Mail}, {label: "History", icon: Clock3},
] as const;

export default function CaseReview({data, detail: c, ops}: Props) {
  const [panel, setPanel] = useState<Panel>("Documents");
  const [modal, setModal] = useState<Modal>();
  const [selectedRevision, setRevision] = useState(c.revision);
  const unresolved = c.findings.filter(f => !f.resolvedAt).length;
  const relevant = c.items.filter(item => item.applicable);
  const missing = relevant.filter(item => item.required && item.status === "Missing");
  const activeReminder = c.reminders.find(r => r.retryable || ["DRAFT", "APPROVED", "DISPATCHING", "UNKNOWN"].includes(r.status));
  const guard = {...ops, run: (action, fields) => ops.run(action, {...fields, revision: selectedRevision})} satisfies Controls;
  function open(value: Modal) {
    setRevision(c.revision);
    ops.clear();
    setModal(value);
  }
  function close() { setModal(undefined); ops.clear(); }
  function select(next: Panel) {
    ops.clear();
    setPanel(next);
  }
  function preview(documentId: string, page = 1) {
    open({type: "preview", documentId, page});
  }
  async function link() {
    const result = await ops.run("link");
    if (result?.link) open({type: "link", link: result.link});
  }
  async function draft() {
    select("Reminders");
    const result = await ops.run("draft");
    if (result?.link) open({type: "link", link: result.link, draft: true});
  }
  const allVersions = c.items.flatMap(item => item.documents.map(doc => ({doc, label: item.label})));
  const activeDocument = modal?.type === "preview" ? allVersions.find(v => v.doc.id === modal.documentId) : undefined;
  return <div className={s.stack}>
    <div className={s.titleRow}>
      <div className={s.stackSmall}>
        <div className={s.inline}><Link className={s.inlineLink} href={ops.url + "?view=cases"}><ArrowLeft size={16}/>Cases</Link>
          <span className={s.ref}>{c.reference}</span><Status item={c}/>
        </div>
        <h1>{c.applicant}</h1>
        <div className={s.hint}>Individual EP · Singapore PR <span>·</span> Owner {c.owner}</div>
      </div>
      <div className={s.inline}>
        {data.admin && <button className={s.secondary} onClick={() => open({type:"assign"})}><Users size={17}/>Manage staff</button>}
        {c.canPrepare && !c.confirmed && c.checklistVersion === 1 && <button className={s.primary} disabled={ops.busy}
          onClick={async () => {
            const result = await ops.run("questionnaire");
            if (result?.link) open({type:"link", link:result.link, questionnaire:true});
          }}><Link2 size={17}/>Create questionnaire link</button>}
        {c.canPrepare && c.confirmed && (c.ksk
          ? <button className={s.primary} onClick={() => select("Reminders")}><Mail size={17}/>Open test inbox</button>
          : <button className={s.primary} onClick={link} disabled={ops.busy}><Link2 size={17}/>Create upload link</button>)}
      </div>
    </div>
    <div className={s.nextAction}>
      <div className={s.inline}><ListChecks size={23}/><div>
        <span>Next action</span>
        <strong>{c.nextAction}</strong>
      </div></div>
      {c.confirmed && <div className={s.stackSmall}>
        <span>Required items verified</span><Progress item={c}/>
      </div>}
    </div>
    {ops.error && !modal && <Alert>{ops.error}</Alert>}
    <div className={s.columns}>
      <section className={s.surface}>
        <nav className={s.tabs} aria-label="Case sections">
          {sections.map(({label, icon: Icon}) =>
            <button key={label} onClick={() => select(label)} aria-current={panel === label ? "page" : undefined}>
              <Icon size={16}/>{label}
              {label === "Findings" && unresolved > 0 && <span className={s.count}>{unresolved}</span>}
            </button>)}
        </nav>
        {panel === "Documents" && <>
          <div className={s.pad}>
            <div className={s.row}>
              <h2>Checklist <span className={s.ref}>v{c.checklistVersion}</span></h2>
              {!c.confirmed && c.canReview && <button className={s.inlineLink} onClick={() => open({type:"checklist"})}><PencilLine size={16}/>Edit checklist</button>}
            </div>
            <p>{data.local && "Illustrative checklist only. "}{c.confirmed ? "Open a file to inspect its pages before verification." :
              "A reviewer must confirm the requirements before requesting files."}</p>
          </div>
          {c.items.map(item => {
            const current = item.documents.find(doc => doc.current);
            const earlier = item.documents.filter(doc => !doc.current);
            return <div className={s.lineItem} key={item.id}>
              <div className={s.row}>
                <h3>{item.label}</h3>
                {c.confirmed && item.applicable && <span className={s.badge} data-color={colors[item.status]}>{item.status}</span>}
              </div>
              <p className={s.hint}>{groups[item.category]} · {!item.applicable ? "Not applicable" : item.required ? "Required" : "Optional"}</p>
              {!c.confirmed && <p className={s.hint}>{item.source} · Checked {item.checkedAt.slice(0,10)}</p>}
              {item.uploadStatus === "PENDING" && <p role="status">Checking storage. Verification is paused until storage is confirmed.</p>}
              {item.uploadStatus === "FAILED" && <Alert>
                Storage could not be confirmed. Check access, then retry the same file on the upload page.
                {c.canPrepare && !c.ksk && <div><button className={s.inlineLink} disabled={ops.busy} onClick={async () => {
                  const result = await ops.run("link", {itemIds:[item.id]});
                  if (result?.link) open({type:"link", link:result.link});
                }}>Create retry link for {item.label}</button></div>}
              </Alert>}
              {current?.expiresOn && (c.expiredItems.includes(item.label)
                ? <Alert>Expired on {current.expiresOn}. Request a replacement before verification.</Alert>
                : <p className={s.hint}>Expiry date · {current.expiresOn}</p>)}
              {current && <div className={s.row}>
                <button className={s.inlineLink} onClick={() => preview(current.id)}>
                  <FileSearch size={16}/>Preview {item.label} · v{current.version}<ChevronRight size={14}/>
                </button>
                {item.status !== "Verified" && c.canReview && <button className={s.secondary}
                  disabled={ops.busy || item.status === "Needs review" || !item.applicable}
                  aria-label={"Verify " + item.label}
                  onClick={() => ops.run("verify", {documentId: current.id})}><Check size={15}/>Verify</button>}
              </div>}
              {current?.verifiedAt && <div className={s.hint}><ShieldCheck size={15}/>Verified by {current.verifiedBy} · {dateTime(current.verifiedAt)} SGT</div>}
              {earlier.length > 0 && <details>
                <summary>Earlier versions ({earlier.length})</summary>
                {earlier.map(doc => <div key={doc.id}><button className={s.inlineLink} onClick={() => preview(doc.id)}>
                  {item.label} · v{doc.version} · {dateTime(doc.createdAt)} SGT
                </button></div>)}
              </details>}
            </div>;
          })}
          {!c.confirmed && c.canReview && <div className={s.pad}>
            <button className={s.primary} disabled={ops.busy || !relevant.some(item => item.required)}
              onClick={() => ops.run("confirm")}><Check size={17}/>Confirm checklist</button>
          </div>}
        </>}
        {panel === "Findings" && <>
          <div className={s.pad}>
            <h2>Document findings</h2>
            <p>{c.findings.length ? "Check the cited pages before recording a decision." : "No discrepancies reported. Review each file before verifying it."}</p>
          </div>
          {c.findings.map(f => <article className={s.lineItem} key={f.id}>
            <div className={s.row}>
              <strong>{f.kind.replaceAll("_", " ").toLowerCase()}</strong>
              <span className={s.badge} data-color={f.resolvedAt ? "green" : "amber"}>{f.resolvedAt ? "Resolved" : "Open"}</span>
            </div>
            <p>{f.message}</p>
            <div className={s.sources}>
              {f.sources.map(({documentId, page}, index) => {
                const version = allVersions.find(v => v.doc.id === documentId);
                return version && <button key={index} className={s.source} onClick={() => preview(documentId, page)}>
                  <span>{version.label} · v{version.doc.version}</span>
                  {pageExcerpts(version.doc, page).map((fact, i) => <strong key={i}>{fact.excerpt}</strong>)}
                  <span className={s.inlineLink}>Page {page}<ChevronRight size={14}/></span>
                </button>;
              })}
            </div>
            {f.resolvedAt ? <p className={s.hint}>Decision · {f.reason} · {dateTime(f.resolvedAt)} SGT</p> :
              c.canReview && <button className={s.secondary} disabled={ops.busy}
                onClick={() => open({type: "resolve", finding: f})}>Resolve finding</button>}
          </article>)}
        </>}
        {panel === "Reminders" && <Reminders detail={c} ops={ops} local={data.local}/>}
        {panel === "History" && <div className={s.pad}>
          <h2>Case history</h2>
          {c.events.map(event => <article key={event.id} className={s.timeline}>
            <p>{event.message}</p>
            <span className={s.hint}>{event.actor} · {dateTime(event.at)} SGT</span>
          </article>)}
        </div>}
      </section>
      <aside className={s.stack}>
        <section className={s.surface}>
          <div className={s.pad}>
            <h3>{c.ksk ? "KSK questionnaire" : "Profile review"}</h3>
            {c.ksk ? <div className={s.stackSmall}>
              <p className={s.hint}>{c.ksk.version} · Synthetic questionnaire</p>
              {c.ksk.fields.map(field => <div key={field.key} className={s.stackSmall}>
                <strong>{field.label}</strong>
                <p>{field.status === "conflict" ? "Conflicting evidence · Review the cited pages" :
                  field.value ?? c.ksk?.answers[field.key] ?? "Awaiting applicant answer"}</p>
                {c.ksk?.corrections[field.key] && <p>Applicant correction · {c.ksk.corrections[field.key]}</p>}
                {field.status === "missing" && c.ksk?.answers[field.key] && <span className={s.hint}>Applicant supplied</span>}
                {field.sources.map((source, index) => <button className={s.source} key={index} onClick={() => preview(source.documentId, source.page)}>
                  <span>{source.label} · v{source.version} · Page {source.page}{source.method === "LOCAL_OCR" && ` · ${Math.round(source.confidence * 100)}% OCR confidence`}</span><strong>{source.excerpt}</strong>
                </button>)}
              </div>)}
              <p className={s.hint}>{c.ksk.declaredAt ? `Client declaration received ${dateTime(c.ksk.declaredAt)} SGT` : "Awaiting client declaration"}</p>
            </div> : c.profile ? <>
              <p>{c.profile.occupation} · {c.profile.employer}</p>
              <p className={s.hint}>Applicant supplied · Check against the employment letter.</p>
              {data.localAI && c.canReview && relevant.some(i => i.label === "Employment letter" && i.documents.some(d => d.current)) &&
                <EmploymentReview key={c.revision} item={c} base={ops.base} preview={preview}/>}
              {support.map(([key, label, reason]) => {
                if (!c.profile?.[key]) return null;
                const item = relevant.find(i => i.label === label);
                return <div key={key} className={s.stackSmall}>
                  <strong>{reason}</strong>
                  <p>{label} · {item ? c.confirmed ? item.status : "Proposed" : "Check checklist coverage"}</p>
                </div>;
              })}
              {!support.some(([key]) => c.profile?.[key]) && <p>No additional records suggested by the questionnaire.</p>}
            </> : <p>{!c.confirmed && c.checklistVersion === 1 ?
              "Send a questionnaire before editing or confirming to tailor this checklist. You can also proceed manually." :
              "No questionnaire on file. Check the employer, job title and document history manually."}</p>}
          </div>
        </section>
        <section className={s.surface}>
          <div className={s.pad}>
            <h3>Case actions</h3>
            {c.confirmed && missing.length > 0 && <p>Missing · {missing.map(item => item.label).join(", ")}</p>}
            <button className={s.shortcut} aria-label="Show discrepancies" aria-describedby="open-finding-count"
              onClick={() => select("Findings")}><FileSearch size={17}/>Show discrepancies
              {unresolved > 0 && <span className={s.count}>{unresolved}</span>}<ChevronRight size={15}/>
            </button>
            <span hidden id="open-finding-count">{unresolved} open findings</span>
            {c.canPrepare && !c.ksk && <button className={s.shortcut} onClick={activeReminder ? () => select("Reminders") : draft}
              disabled={ops.busy || !c.confirmed || (!activeReminder && missing.length === 0)}>
              <MessageSquareText size={17}/>{activeReminder ? "Review reminder" : "Draft reminder"}<ChevronRight size={15}/>
            </button>}
            {c.reminders[0] && <button className={s.inlineLink} onClick={() => select("Reminders")}>Latest reminder · {c.reminders[0].status.toLowerCase()}</button>}
            {c.ksk?.deadline && <p className={s.hint}>Initial request due {dateTime(c.ksk.deadline)} SGT</p>}
            {c.ksk && c.followUpAt && <p className={s.hint}>Nexus checks outstanding documents at {dateTime(c.followUpAt)} SGT.</p>}
            {!c.ksk && c.canPrepare && c.confirmed && (c.followUpAt ?
              <div className={s.stackSmall}>
                <p>Draft scheduled for {dateTime(c.followUpAt)} SGT</p>
                <button className={s.inlineLink} disabled={ops.busy} onClick={() => ops.run("schedule", {hours:0})}>Cancel schedule</button>
              </div> : !activeReminder && missing.length > 0 &&
              <form className={s.stackSmall} onSubmit={e => {
                e.preventDefault();
                void ops.run("schedule", {hours: Number(new FormData(e.currentTarget).get("hours"))});
              }}>
                <label className={s.field}>Prepare a reminder later
                  <select name="hours"><option value="24">In 24 hours</option><option value="48">In 48 hours</option><option value="72">In 72 hours</option></select>
                </label>
                <button disabled={ops.busy} className={s.secondary}>Schedule draft</button>
                <p className={s.hint}>Only outstanding files will be requested. An admin must approve delivery within one hour of drafting.</p>
              </form>)}

          </div>
        </section>
        {c.workflow.length > 0 && <section className={s.surface}>
          <div className={s.pad}>
            <h3>Workflow tasks</h3>
            {c.workflow.map(job => <div className={s.lineItem} key={job.id}>
              <strong>{job.label}</strong>
              <p>{job.status === "RUNNING" ? "In progress" : job.status === "FAILED" ? "Needs attention" : `Scheduled for ${dateTime(job.dueAt)} SGT`}</p>
              {job.lastError && <p>{job.lastError}</p>}
              {job.status === "FAILED" && <button className={s.secondary} disabled={ops.busy}
                onClick={() => ops.run("retry-workflow", {jobId: job.id})}>Retry task</button>}
            </div>)}
          </div>
        </section>}
        <section className={s.surface}>
          <div className={s.pad}>
            <div className={s.inline}><FileCheck2 size={18}/><h3>Review pack</h3></div>
            <p>{c.ready ? "Includes a draft cover letter, document index, source references and verified facts for consultant review." :
              "Verify all required documents and resolve blocking issues to export."}</p>
            {c.draftPackId && <p className={s.hint}>Draft for revision {c.revision} · {c.verified} required documents verified</p>}
            {c.coverLetterDraft && <details className={s.stackSmall}>
              <summary>Preview cover letter and evidence index</summary>
              <p className={s.message}>{c.coverLetterDraft}</p>
              <ul>{relevant.flatMap(item => item.documents.filter(doc => doc.current && doc.verifiedAt).map(doc =>
                <li key={doc.id}><button className={s.inlineLink} onClick={() => preview(doc.id, 1)}>{item.label} · v{doc.version}</button></li>
              ))}</ul>
            </details>}
            {c.canReview && !c.draftPackId && !c.ksk && <button className={s.secondary} disabled={!c.ready || ops.busy}
              onClick={() => ops.run("prepare-pack")}>Prepare review pack draft</button>}
            {c.canSignOff && c.draftPackId && <button className={s.primary} disabled={ops.busy}
              onClick={() => ops.run("approve-pack", {packId: c.draftPackId})}>Approve review pack</button>}
            {c.signedOffAt && <p role="status">{c.signedOffBy} approved revision {c.revision} · {dateTime(c.signedOffAt)} SGT</p>}
            {c.packId && <a className={s.primary} href={ops.base + "/packs/" + encodeURIComponent(c.packId)} download>
              <Download size={16}/>Download review pack</a>}
            {c.ksk && !c.draftPackId && <p className={s.hint}>Nexus prepares the draft after verification, findings review and applicant confirmation.</p>}
          </div>
        </section>
        <section className={s.surface}>
          <div className={s.pad}>
            <h3>Collection</h3>
            <p>{c.channel === "EMAIL" ? "Email" : "WhatsApp"} · {c.contact}</p>
            {data.local && <p className={s.hint}>Local demo · Test inbox only</p>}
            {c.grants.map(grant => <div className={s.ruleRow} key={grant.id}>
              <span className={s.hint}>{grant.revoked ? "Revoked" : (grant.expired ? "Expired " : "Expires ") + dateTime(grant.expiresAt) + " SGT"}</span>
              {(c.canPrepare || c.canApprove) && !grant.revoked && !grant.expired && <button className={s.inlineLink} disabled={ops.busy}
                onClick={() => ops.run("revoke", {grantId: grant.id})}>Revoke</button>}
            </div>)}
            {c.ksk && c.canApprove && c.reminders.some(reminder => reminder.testInbox) && <button className={s.inlineLink} disabled={ops.busy} onClick={async () => {
              const result = await ops.run("ksk-renew-link");
              if (result?.link) open({type:"link", link:result.link});
            }}>Issue replacement demo link</button>}
            {!c.ksk && c.confirmed && c.canPrepare && <p className={s.hint}>For a replacement or an expired link, create a new upload link.</p>}
          </div>
        </section>
      </aside>
    </div>

    {modal?.type === "link" && <Dialog title={modal.questionnaire ? "Questionnaire link" : modal.draft ? "Reminder preview" : "Upload link"} close={close}>
      <div className={s.stack}>
        {modal.draft && activeReminder?.status === "DRAFT" && <>
          <p className={s.hint}>{data.local ? "Local test inbox" : c.contact} · Awaiting approval</p>
          <p className={s.message}>{activeReminder.text.replace("{{upload_link}}", "[Private upload link below]")}</p>
        </>}
        {modal.draft && activeReminder?.status !== "DRAFT" ? <Alert>The draft changed. Check the latest reminder.</Alert> :
          <>
            <p>{data.local ? "Same device only. Copy this link into a separate signed-out browser. Use only synthetic files." :
              "Keep this private. Share it only with the intended applicant."} The link expires in {c.ksk ? "48 hours" : "one hour"}.</p>
            <CopyLink link={modal.link} questionnaire={modal.questionnaire}/>
          </>}
        <div className={s.actions}>
          <button className={s.secondary} onClick={close}>Done</button>
          {(!modal.draft || activeReminder?.status === "DRAFT") && <a href={modal.link} target="_blank" rel="noopener noreferrer" className={s.primary}>{modal.questionnaire ? "Open questionnaire" : "Open upload page"}<ChevronRight size={17}/></a>}
        </div>
      </div>
    </Dialog>}
    {modal?.type === "assign" && data.admin && <AssignmentEditor detail={c} data={data} ops={guard} close={close}/>}
    {modal?.type === "checklist" && c.canReview && <ChecklistEditor detail={c} ops={guard} close={close}/>}
    {modal?.type === "preview" && activeDocument && <DocumentPreview {...activeDocument} initialPage={modal.page}
      canReview={c.canReview} ops={guard} close={close}/>}
    {modal?.type === "resolve" && c.canReview && <Dialog title="Resolve finding" close={close} busy={ops.busy} error={ops.error}>
      <form className={s.stack} onSubmit={async e => {
        e.preventDefault();
        const reason = new FormData(e.currentTarget).get("reason");
        if (await guard.run("resolve", {findingId: modal.finding.id, reason})) close();
      }}>
        <p>{modal.finding.message}</p>
        <label className={s.field}>Resolution reason<textarea name="reason" required minLength={5} maxLength={500}
          rows={4} placeholder="Cite the corrected document, version and page that support your decision."/></label>
        <div className={s.actions}><button className={s.primary} disabled={ops.busy}><CircleCheck size={17}/>Record resolution</button></div>
      </form>
    </Dialog>}
  </div>;
}
