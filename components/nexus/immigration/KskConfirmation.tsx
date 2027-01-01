import { useState } from "react";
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
  const confirmed = done || questionnaire.confirmed;
  return <section className={s.uploadRow}>
    <h2>KSK demo questionnaire</h2>
    <p className={s.hint}>Fictional information only · {questionnaire.version}</p>
    <form className={s.stack} onSubmit={async event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const answers = Object.fromEntries(questionnaire.fields.filter(field => field.status === "missing")
        .map(field => [field.key, data.get(field.key)]));
      setBusy(true);
      setError("");
      try {
        await json("/api/intake/profile", { revision: questionnaire.revision, answers, declared: data.get("declaration") === "on" });
        setDone(true);
        await refresh();
      } catch (err) {
        setError(message(err));
      } finally { setBusy(false); }
    }}>
      {questionnaire.fields.map(field => <div className={s.stackSmall} key={field.key}>
        {field.status === "missing" && !confirmed && questionnaire.canConfirm ? <label className={s.field}>{field.label}
          <input name={field.key} required maxLength={120} disabled={busy}/>
        </label> : <div>
          <strong>{field.label}</strong>
          <p>{field.status === "conflict" ? "Your consultant will review the conflicting values." :
            field.value ?? (confirmed ? "Answer received" : "Waiting for document evidence")}</p>
          {field.sources.map((source, index) => <p key={index} className={s.hint}>
            {source.label} · v{source.version} · Page {source.page}{field.status === "conflict" && ` · ${source.value}`}
          </p>)}
        </div>}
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
