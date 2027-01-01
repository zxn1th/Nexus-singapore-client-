import { useState } from "react";
import { activeKskFields } from "@/lib/nexus/immigration/ksk-template";
import type { Intake } from "@/lib/nexus/immigration/types";
import { Alert, json, message } from "./ui";
import s from "./workspace.module.css";

export default function KskConfirmation({ questionnaire, refresh }: {
  questionnaire: NonNullable<Intake["ksk"]>;
  refresh: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const [answers, setAnswers] = useState(questionnaire.answers);
  const [corrections, setCorrections] = useState(questionnaire.corrections);
  const confirmed = done || questionnaire.confirmed;
  const proposedCorrections = Object.fromEntries(questionnaire.fields
    .filter(field => field.status !== "missing" && (corrections[field.key] ?? answers[field.key])?.trim())
    .map(field => [field.key, corrections[field.key] ?? answers[field.key]]));
  const proposedAnswers = { ...questionnaire.corrections, ...answers };
  const fields = activeKskFields(questionnaire.fields, proposedAnswers, proposedCorrections);
  return <section className={s.uploadRow}>
    <h2>KSK questionnaire</h2>
    <p className={s.hint}>Fictional information only · {questionnaire.version}</p>
    <form className={s.stack} onSubmit={async event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const missing = Object.fromEntries(fields.filter(field => field.status === "missing")
        .map(field => [field.key, answers[field.key] ?? corrections[field.key] ?? ""]));
      const corrected = Object.fromEntries(fields.filter(field => Object.hasOwn(proposedCorrections, field.key))
        .map(field => [field.key, proposedCorrections[field.key]]));
      setBusy(true);
      setError("");
      try {
        await json("/api/intake/profile", { revision: questionnaire.revision, answers: missing, corrections: corrected, declared: data.get("declaration") === "on" });
        setDone(true);
        await refresh();
      } catch (err) {
        setError(message(err));
      } finally { setBusy(false); }
    }}>
      {fields.map(field => <div className={s.stackSmall} key={field.key}>
        {field.status === "missing" && !confirmed && questionnaire.canConfirm ? <label className={s.field}>{field.label}
          <input name={field.key} required maxLength={120} disabled={busy} value={answers[field.key] ?? corrections[field.key] ?? ""}
            onChange={event => setAnswers(previous => ({ ...previous, [field.key]: event.target.value }))}/>
        </label> : <div>
          <strong>{field.label}</strong>
          <p>{field.status === "conflict" ? "Your consultant will review the conflicting values." :
            field.value ?? answers[field.key] ?? "Waiting for document evidence"}</p>
        </div>}
        {field.sources.map((source, index) => <p key={index} className={s.hint}>
          {source.label} · v{source.version} · Page {source.page} · {source.method === "LOCAL_OCR"
            ? `${Math.round(source.confidence * 100)}% OCR confidence` : "PDF text"}{field.status === "conflict" && ` · ${source.value}`}
        </p>)}
        {field.status !== "missing" && questionnaire.canConfirm && !confirmed && (
          <details open={!!corrections[field.key] || !!answers[field.key]}>
            <summary>Suggest a correction</summary>
            <label className={s.field}>Corrected {field.label.toLowerCase()}
              <input maxLength={120} disabled={busy} value={corrections[field.key] ?? answers[field.key] ?? ""}
                onChange={event => setCorrections(previous => ({ ...previous, [field.key]: event.target.value }))}/>
            </label>
          </details>
        )}
        {confirmed && corrections[field.key] && <p className={s.hint}>Correction submitted for consultant review</p>}
      </div>)}
      {confirmed ? <p role="status" className={s.success}>Answers and declaration received for consultant review.</p> : <>
        {!questionnaire.canConfirm && <p>Finish uploading the requested files before sending your confirmation.</p>}
        <label className={s.check}><input name="declaration" type="checkbox" required disabled={busy || !questionnaire.canConfirm}/>{questionnaire.declaration}</label>
        {error && <Alert>{error}</Alert>}
        <div className={s.actions}>
          {error && <button className={s.secondary} type="button" onClick={() => void refresh()}>Refresh questionnaire</button>}
          <button className={s.primary} disabled={busy || !questionnaire.canConfirm}>Confirm questionnaire and declaration</button>
        </div>
      </>}
    </form>
  </section>;
}
