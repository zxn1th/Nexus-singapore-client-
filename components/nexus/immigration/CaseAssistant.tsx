import { useState } from "react";
import Link from "next/link";
import { ArrowUp, ChevronRight, MessageCircleQuestion, X } from "lucide-react";
import type { Dashboard } from "@/lib/nexus/immigration/types";
import { prompts, caseAnswer, intentFor, type Intent } from "@/lib/nexus/immigration/questions";
import type { Controls } from "./ImmigrationClient";
import { json, message } from "./ui";
import s from "./workspace.module.css";

export default function CaseAssistant({data, ops}: {data: Dashboard; ops: Controls}) {
  const [question, setQuestion] = useState("");
  const [scope, setScope] = useState("");
  const [intent, setIntent] = useState<Intent>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [limit, setLimit] = useState(5);
  const cases = data.cases.filter(c => !scope || scope === c.id);
  const answer = intent && caseAnswer(intent, cases);

  async function ask(value: string) {
    setQuestion(value);
    setError("");
    setLimit(5);
    const match = intentFor(value);
    if (match !== "unknown" || !data.localAI) return setIntent(match);
    setBusy(true);
    setIntent(undefined);
    try {
      const result = await json<{intent: Intent}>(ops.base + "/assistant", {question: value});
      setIntent(result.intent);
    } catch (err) { setError(message(err)); }
    finally { setBusy(false); }
  }

  return <section className={s.surface} aria-label="Case assistant">
    <div className={s.pad}>
      <div className={s.row}>
        <div className={s.inline}><MessageCircleQuestion size={20}/><h2>Ask Nexus</h2></div>
        <span className={s.hint}>{data.localAI ? "Local AI enabled" : "Local case search"} · Read only</span>
      </div>
      <form className={s.ask} onSubmit={e => {e.preventDefault(); void ask(question.trim());}}>
        <select aria-label="Assistant case" value={scope} disabled={busy} onChange={e => setScope(e.target.value)}>
          <option value="">All assigned cases</option>
          {data.cases.map(c => <option key={c.id} value={c.id}>{c.applicant} · {c.reference}</option>)}
        </select>
        <input aria-label="Ask about cases" autoComplete="off" maxLength={300} value={question}
          placeholder="Who needs a follow-up today?" disabled={busy}
          onChange={e => {setQuestion(e.target.value); setIntent(undefined); setError("");}}/>
        <button className={s.primary} aria-label="Ask" disabled={busy || question.trim().length < 2}><ArrowUp size={18}/></button>
      </form>
      <div className={s.inline}>
        {Object.entries(prompts).map(([key, [label, prompt]]) =>
          <button key={key} className={s.prompt} disabled={busy} aria-pressed={intent === key}
            onClick={() => void ask(prompt)}>{label}</button>)}
      </div>
      <div aria-live="polite" hidden={!answer && !busy && !error}>
        {busy && "Interpreting your question…"}
        {error && <p>{error}</p>}
        {answer && <>
          <div className={s.ruleRow}>
            <strong>{intent !== "unknown" && answer.rows.length + " · "}{answer.title}</strong>
            <button className={s.iconButton} aria-label="Clear answer" onClick={() => {setIntent(undefined); setQuestion("");}}><X size={16}/></button>
          </div>
          {answer.rows.slice(0,limit).map(({item, reason}) =>
            <Link className={s.ruleRow} key={item.id} prefetch={false} href={ops.url + "/" + encodeURIComponent(item.id)}>
              <strong>{item.applicant} · {item.reference}</strong>
              <span className={s.inline}>{reason}<ChevronRight size={15}/></span>
            </Link>)}
          {answer.rows.length > limit && <button className={s.inlineLink} onClick={() => setLimit(limit+10)}>Show more results</button>}
          {intent === "follow" && <p className={s.hint}>Includes outstanding requests, drafts and delivery checks. Later schedules and reminders sent today are excluded.</p>}
        </>}
      </div>
    </div>
  </section>;
}
