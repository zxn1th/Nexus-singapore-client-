import { useDeferredValue, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, CheckCheck, ChevronRight, CircleDashed, ClipboardList, FileSearch, Plus, Search } from "lucide-react";
import type { CaseSummary, Dashboard } from "@/lib/nexus/immigration/types";
import type { Controls } from "./ImmigrationClient";
import CaseAssistant from "./CaseAssistant";
import { Alert, Dialog } from "./ui";
import s from "./workspace.module.css";

type Props = {data: Dashboard; ops: Controls};
const queues = [
  {label: "Missing documents", icon: CircleDashed, color: "amber", include: (c: CaseSummary) => c.confirmed && c.missing > 0},
  {label: "Needs review", icon: FileSearch, color: "blue", include: (c: CaseSummary) => c.needsReview},
  {label: "Awaiting approval", icon: FileSearch, color: "blue", include: (c: CaseSummary) => !!c.approvalPending},
  {label: "Ready for review", icon: CheckCheck, color: "green", include: (c: CaseSummary) => c.ready},
];

export function Status({item}: {item: CaseSummary}) {
  if (!item.confirmed) return <span className={s.badge}>Checklist pending</span>;
  return <span className={s.inline}>
    {item.missing > 0 && <span className={s.badge} data-color="amber">{item.missing} missing</span>}
    {item.needsReview && <span className={s.badge} data-color="blue">Needs review</span>}
    {item.ready && <span className={s.badge} data-color="green">Ready for review</span>}
  </span>;
}

export function Progress({item}: {item: CaseSummary}) {
  return <span className={s.progress}>
    <progress value={item.verified} max={item.required || 1} aria-label="Verified required items"/>
    {item.verified}/{item.required}
  </span>;
}

export default function CaseList({data, ops, home}: Props & {home: boolean}) {
  const [create, setCreate] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(30);
  const search = useDeferredValue(query.trim().toLowerCase());
  const queue = queues.find(q => q.label === filter);
  const rows = data.cases.filter(c => (!queue || queue.include(c)) &&
    [c.applicant, c.reference, c.owner].some(v => v.toLowerCase().includes(search)));
  function open() { ops.clear(); setCreate(true); }
  return <div className={s.stack}>
    <div className={s.titleRow}>
      <div>
        <h1>{home ? "Case overview" : "Cases"}</h1>
        <p>Singapore permanent residence · Individual Employment Pass holders</p>
      </div>
      {(data.admin || data.kskDemo) && <button className={s.primary} onClick={open}><Plus size={18}/>New case</button>}
    </div>
    {ops.error && !create && <Alert>{ops.error}</Alert>}
    {home && <div className={s.queues}>
      {queues.map(({label, icon: Icon, color, include}) =>
        <button key={label} className={s.queue} aria-pressed={filter === label} data-color={color}
          onClick={() => { setFilter(filter === label ? "" : label); setQuery(""); setLimit(30); }}>
          <span className={s.queueLabel}><Icon size={19}/>{label}</span>
          <span className={s.number}>{data.cases.filter(include).length}</span>
          <ArrowRight className={s.queueArrow} size={18}/>
        </button>)}
    </div>}
    {home && data.cases.length > 0 && <CaseAssistant data={data} ops={ops}/>}
    <section className={s.surface}>
      <header className={s.tableHead}>
        <div className={s.inline}>
          <h2>{queue?.label || "Assigned cases"}</h2>
          <span className={s.count}>{rows.length}</span>
          {queue && <button className={s.inlineLink} onClick={() => setFilter("")}>Show all</button>}
        </div>
        <div className={s.inline}>
          {!home && <select value={filter} onChange={e => { setFilter(e.target.value); setLimit(30); }} aria-label="Filter cases">
            <option value="">All statuses</option>
            {queues.map(q => <option key={q.label}>{q.label}</option>)}
          </select>}
          <label className={s.search}><Search size={16}/>
            <input type="search" placeholder="Search cases" aria-label="Search cases" value={query} onChange={e => { setQuery(e.target.value); setLimit(30); }}/>
          </label>
        </div>
      </header>
      {rows.length > 0 ? <>
        <div className={s.headings} aria-hidden="true">
          <span>Applicant</span><span>Status</span><span>Verified</span><span>Next action</span><span>Owner</span>
        </div>
        {rows.slice(0, limit).map(c => <Link href={ops.url + "/" + encodeURIComponent(c.id)} className={s.caseRow} key={c.id} prefetch={false}>
          <span><strong>{c.applicant}</strong><span className={s.hint}>{c.reference}</span></span>
          <Status item={c}/>
          {c.confirmed ? <Progress item={c}/> : <span className={s.hint}>Pending</span>}
          <span>{c.nextAction}</span>
          <span className={s.owner}>{c.owner}</span>
          <ChevronRight size={17}/>
        </Link>)}
        {rows.length > limit && <div className={s.more}>
          <span className={s.hint}>Showing {limit} of {rows.length} cases</span>
          <button className={s.secondary} onClick={() => setLimit(n => n + 30)}>Show more cases</button>
        </div>}
      </> : <div className={s.empty}>
        <span className={s.emptyIcon}><ClipboardList size={26}/></span>
        <h3>{data.cases.length ? "No matching cases" : "No cases assigned yet"}</h3>
        <p>{data.cases.length ? "Try a different name or status." : data.admin ?
          "Create a case to review the checklist and request files." : "An administrator can assign you a case."}</p>
        {data.cases.length === 0 && data.admin && data.local &&
          <button className={s.inlineLink} onClick={open}>Start with a sample applicant <ArrowRight size={15}/></button>}
        {data.cases.length > 0 && <button className={s.inlineLink} onClick={() => { setFilter(""); setQuery(""); setLimit(30); }}>Clear filters</button>}
      </div>}
    </section>
    {data.local && <p className={s.hint}>Synthetic data only · {data.storage} · Test inbox · No messages sent to applicants</p>}
    {create && <NewCase data={data} ops={ops} close={() => { setCreate(false); ops.clear(); }}/>}
  </div>;
}

function NewCase({data, ops, close}: Props & {close: () => void}) {
  const [family, setFamily] = useState(false);
  const [route, setRoute] = useState("EP");
  const [channel, setChannel] = useState("EMAIL");
  const [ksk, setKsk] = useState(!data.admin);
  const demo = data.local && data.cases.length === 0;
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    await ops.run("create", {reference: form.get("reference"), applicant: form.get("applicant"),
      contact: form.get("contact"), ownerId: form.get("ownerId"), route, channel, family,
      ...(ksk && {workflow: "ksk-demo", consultantId: form.get("consultantId"), templateVersion: form.get("templateVersion")})});
  }
  return <Dialog title="New case" close={close} busy={ops.busy} error={ops.error}>
    <form className={s.stack} onSubmit={submit} autoComplete="off">
      {data.local && <p className={s.note}>Use fictional details only. Reminders go to the local test inbox.</p>}
      {data.kskDemo && data.admin && <label className={s.check}><input type="checkbox" checked={ksk} onChange={e => {
        setKsk(e.target.checked);
        if (e.target.checked) setChannel("EMAIL");
      }}/>Use automated KSK demo workflow</label>}
      <div className={s.fields}>
        <label>Applicant name<input required name="applicant" defaultValue={demo ? "Sam Tan" : ""} maxLength={100}/></label>
        <label>Case reference<input required name="reference" defaultValue={demo ? "DEMO-001" : ""} placeholder="DEMO-001" maxLength={40}/></label>
        <label>Preferred contact<select value={channel} disabled={ksk} onChange={e => setChannel(e.target.value)}>
          <option value="EMAIL">Email</option><option value="WHATSAPP">WhatsApp</option>
        </select></label>
        <label>{channel === "EMAIL" ? "Email address" : "WhatsApp number"}
          <input key={channel} name="contact" required type={channel === "EMAIL" ? "email" : "tel"} maxLength={180}
            defaultValue={demo ? channel === "EMAIL" ? "sam@example.test" : "+6590000000" : ""}/>
        </label>
        <label>Application route<select value={route} onChange={e => setRoute(e.target.value)}>
          <option value="EP">Employment Pass · PR</option><option value="OTHER">Other route</option>
        </select></label>
        {data.admin ? <label>Case owner<select name="ownerId" required defaultValue={data.userId}>
          {data.members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select></label> : <input type="hidden" name="ownerId" value={data.userId}/>}
        {ksk && <label>Assigned consultant<select name="consultantId" required defaultValue="demo-consultant">
          {data.members.filter(m => m.admin).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select></label>}
        {ksk && <label>Checklist and questionnaire<select name="templateVersion" required>
          {data.kskTemplates.map(template => <option key={template.version} value={template.version}>{template.label} · {template.version}</option>)}
        </select></label>}
      </div>
      <label className={s.check}><input type="checkbox" checked={family} onChange={e => setFamily(e.target.checked)}/>Include family members</label>
      {(family || route !== "EP") && <Alert>This checklist only supports individual Employment Pass holders applying for PR.</Alert>}
      <div className={s.actions}>
        <button type="button" className={s.secondary} disabled={ops.busy} onClick={close}>Cancel</button>
        <button className={s.primary} disabled={ops.busy || family || route !== "EP"}>Create case<ArrowRight size={16}/></button>
      </div>
    </form>
  </Dialog>;
}

export function WorkspaceSettings({data, ops}: Props) {
  const [confirm, setConfirm] = useState(false);
  const [templateError, setTemplateError] = useState("");
  return <div className={s.stack}>
    <h1>Settings</h1>
    <section className={s.surface}>
      <div className={s.pad}>
        <div className={s.titleRow}>
          <h2>Immigration workspace</h2><span className={s.badge} data-color={data.enabled ? "green" : "neutral"}>{data.enabled ? "Enabled" : "Disabled"}</span>
        </div>
        <p>{data.workspaceName} · Signed in as {data.userName}</p>
        <p>Only assigned people can open a case. Reviewers verify files and prepare packs. An assigned administrator approves reminders.</p>
        {data.admin && <button className={s.secondary} disabled={ops.busy} onClick={() => { ops.clear(); setConfirm(true); }}>
          {data.enabled ? "Disable immigration" : "Enable immigration"}
        </button>}
      </div>
    </section>
    {ops.error && !confirm && <Alert>{ops.error}</Alert>}
    {data.admin && <section className={s.surface}>
      <div className={s.pad}>
        <h2>Integrations</h2>
        <p>{data.local ? "Local demo. Use only the supplied synthetic documents." : "Integration settings are managed on the server."}</p>
        {[["Document storage", data.storage], ["Upload checks", data.scanner], ["Message delivery", data.delivery]].map(([label, value]) =>
          <div className={s.ruleRow} key={label}><strong>{label}</strong><span>{value}</span></div>)}
      </div>
    </section>}
    {data.canApproveTemplate && <section className={s.surface}>
      <div className={s.pad}>
        <h2>KSK templates</h2>
        <p>{data.kskTemplates.map(template => template.version).join(", ")}</p>
        <form className={s.stack} onSubmit={async event => {
          event.preventDefault();
          const form = event.currentTarget;
          setTemplateError("");
          let template: unknown;
          try { template = JSON.parse(String(new FormData(form).get("template"))); }
          catch { setTemplateError("Enter a valid JSON template."); return; }
          if (await ops.run("approve-template", {template})) form.reset();
        }}>
          <label className={s.field}>Checklist and questionnaire JSON<textarea name="template" rows={8} maxLength={22000} required/></label>
          {templateError && <Alert>{templateError}</Alert>}
          <button className={s.secondary} disabled={ops.busy}>Approve template version</button>
        </form>
      </div>
    </section>}
    {confirm && <Dialog title={data.enabled ? "Disable immigration?" : "Enable immigration?"}
      close={() => setConfirm(false)} busy={ops.busy} error={ops.error}>
      <p>{data.enabled ? "This stops case access for everyone in this workspace. Existing records are retained." :
        "This lets authorized staff use immigration cases in " + data.workspaceName + "."}</p>
      <div className={s.actions}><button className={s.primary} disabled={ops.busy} onClick={async () => {
        if (await ops.run("settings", {enabled: !data.enabled})) setConfirm(false);
      }}>{data.enabled ? "Disable workspace access" : "Enable workspace access"}</button></div>
    </Dialog>}
  </div>;
}
