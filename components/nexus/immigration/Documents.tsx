import { useEffect, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Download, Plus, Trash2 } from "lucide-react";
import type { CaseDetail, CaseDocument, ChecklistInput } from "@/lib/nexus/immigration/types";
import type { Controls } from "./ImmigrationClient";
import { Alert, Dialog, json, Loading, message } from "./ui";
import s from "./workspace.module.css";

type Props = {ops: Controls; close: () => void};

export function ChecklistEditor({detail, ops, close}: Props & {detail: CaseDetail}) {
  const [items, setItems] = useState<ChecklistInput[]>(() => detail.items.map(
    ({label, required, applicable, category, source, checkedAt}) => ({
      label, required, applicable, category, source, checkedAt: checkedAt.slice(0,10),
    })
  ));
  function update(index: number, delta: Partial<ChecklistInput>) {
    setItems(prev => prev.map((item, i) => i === index ? {...item,...delta} : item));
  }
  const valid = items.some(item => item.applicable && item.required);
  return <Dialog title="Edit checklist" wide close={close} error={ops.error} busy={ops.busy}>
    <form className={s.stack} onSubmit={async e => {
      e.preventDefault();
      if (await ops.run("checklist", {items})) close();
    }}>
      <p>Save your proposal, then confirm it in the case before requesting documents.</p>
      {items.map((item, i) => <fieldset className={s.editor} key={i}>
        <legend>Item {i + 1}</legend>
        <div className={s.fields}>
          <label>Document<input value={item.label} required maxLength={80} onChange={e => update(i, {label: e.target.value})}/></label>
          <label>Category<select value={item.category} onChange={e => {
            const category = e.target.value as ChecklistInput["category"];
            update(i, {category, required: category !== "OPTIONAL"});
          }}>
            <option value="OFFICIAL">Official requirement</option>
            <option value="SUPPORTING">Consultant request</option>
            <option value="OPTIONAL">Optional</option>
          </select></label>
          <label>Source<input value={item.source} required maxLength={180} onChange={e => update(i, {source:e.target.value})}/></label>
          <label>Date checked<input type="date" value={item.checkedAt} required onChange={e => update(i, {checkedAt:e.target.value})}/></label>
        </div>
        <div className={s.row}>
          <div className={s.inline}>
            <label className={s.check}><input type="checkbox" checked={item.applicable} onChange={e => update(i, {applicable:e.target.checked})}/>Applicable</label>
            <label className={s.check}><input type="checkbox" checked={item.required} disabled={item.category === "OPTIONAL"}
              onChange={e => update(i, {required:e.target.checked})}/>Required</label>
          </div>
          <button type="button" className={s.inlineLink} aria-label={"Remove " + item.label} onClick={() => setItems(items.filter((_, n) => n !== i))}><Trash2 size={15}/>Remove</button>
        </div>
      </fieldset>)}
      <button type="button" className={s.secondary} onClick={() => setItems([...items,
        {label:"", applicable:true, required:true, category:"SUPPORTING", source:"", checkedAt:""}])}>
        <Plus size={16}/>Add document
      </button>
      {!valid && <Alert>Include at least one applicable required item.</Alert>}
      <div className={s.actions}><button className={s.primary} disabled={!valid || ops.busy}>Save checklist</button></div>
    </form>
  </Dialog>;
}

type Preview = {doc: CaseDocument; label: string; initialPage: number; canReview: boolean};
type Page = {page: number; pages: number; text: string; mime: string};

// A salary line produces both an amount and a currency. Display its source once
// without combining manual and machine readings or losing distinct confidence levels.
export function pageExcerpts(doc: CaseDocument, page: number) {
  const readings = new Map<string, CaseDocument["facts"][number]>();
  for (const fact of doc.facts) {
    if (fact.page !== page) continue;
    readings.set(JSON.stringify([fact.excerpt, fact.method, fact.confidence]), fact);
  }
  return [...readings.values()];
}

function PageView({doc, page, ops, close, review}: Props & {doc: CaseDocument; page: number; review: boolean}) {
  const [source, setSource] = useState<Page>();
  const [failure, setFailure] = useState("");
  useEffect(() => {
    let active = true;
    void json<Page>(ops.base + "/documents/" + encodeURIComponent(doc.id) + "?page=" + page)
      .then(result => { if (active) setSource(result); })
      .catch(err => { if (active) setFailure(message(err)); });
    return () => { active = false; };
  }, [ops.base, doc.id, page]);
  if (failure) return <Alert>{failure}</Alert>;
  if (!source) return <Loading>Opening page…</Loading>;
  const facts = pageExcerpts(doc, page);
  return <>
    <div className={s.paper}>
      <span className={s.hint}>Source text · Page {page}</span>
      <pre>{source.text.trim() || "No readable text on this page. Inspect the original file."}</pre>
    </div>
    {facts.length > 0 && <div>
      <h3>Extracted evidence</h3>
      {facts.map((fact, i) => <div key={i} className={s.ruleRow}>
        <span>{fact.excerpt}</span>
        <span className={s.hint}>{fact.method.replaceAll("_", " ")} · {Math.round(fact.confidence * 100)}%</span>
      </div>)}
    </div>}
    {review && <details>
      <summary>Add a manual transcription</summary>
      <form className={s.stackSmall} onSubmit={async e => {
        e.preventDefault();
        const text = new FormData(e.currentTarget).get("text");
        if (await ops.run("transcribe", {documentId: doc.id, page, text})) close();
      }}>
        <label className={s.field}>Exact text on page {page}
          <textarea name="text" rows={4} required maxLength={2000} placeholder="Use only text you can read on this page."/>
        </label>
        <button className={s.secondary} disabled={ops.busy}>Save transcription</button>
      </form>
    </details>}
  </>;
}

export function DocumentPreview({ops, close, doc, label, canReview, initialPage}: Preview & Props) {
  const [page, setPage] = useState(initialPage);
  const review = doc.current && canReview;
  return <Dialog wide title={label + " · v" + doc.version} error={ops.error} busy={ops.busy} close={close}>
    <div className={s.stack}>
      <div className={s.row}>
        <div className={s.inline}>
          <button className={s.iconButton} aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page-1)}><ChevronLeft size={17}/></button>
          <span aria-live="polite">Page {page} of {doc.pages}</span>
          <button className={s.iconButton} aria-label="Next page" disabled={page >= doc.pages} onClick={() => setPage(page+1)}><ChevronRight size={17}/></button>
        </div>
        <a className={s.inlineLink} href={ops.base + "/documents/" + encodeURIComponent(doc.id)} download>
          <Download size={16}/>Download original
        </a>
      </div>
      {!doc.current && <p className={s.note}>An updated file has replaced this version. This copy is kept for reference.</p>}
      <PageView key={page} ops={ops} close={close} doc={doc} page={page} review={review && !doc.verifiedAt}/>
      {review && !doc.verifiedAt && <div className={s.actions}>
        <button className={s.primary} disabled={ops.busy} onClick={async () => {
          if (await ops.run("verify", {documentId: doc.id})) close();
        }}><Check size={17}/>Verify {label}</button>
      </div>}
    </div>
  </Dialog>;
}
