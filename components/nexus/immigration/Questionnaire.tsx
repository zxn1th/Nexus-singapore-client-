import { useState } from "react";
import { CheckCircle2, Sparkles } from "lucide-react";
import { questions, type Profile } from "@/lib/nexus/immigration/profile";
import type { Intake } from "@/lib/nexus/immigration/types";
import { Alert, dateTime, json, message } from "./ui";
import s from "./workspace.module.css";

export default function Questionnaire({grant}: {grant: Intake}) {
  const [notes, setNotes] = useState("");
  const [employer, setEmployer] = useState("");
  const [occupation, setOccupation] = useState("");
  const [error, setError] = useState("");
  const [hint, setHint] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const endpoint = "/api/intake/profile";

  async function suggest() {
    setError(""); setBusy(true); setHint("");
    try {
      const fields = await json<Partial<Profile>>(endpoint, {notes});
      if (fields.employer) setEmployer(fields.employer);
      if (fields.occupation) setOccupation(fields.occupation);
      setHint("Check both fields and fill in anything missing before sending.");
    } catch (err) { setError(message(err)); }
    finally { setBusy(false); }
  }

  if (done) return <div className={s.success} role="status"><CheckCircle2 size={18}/>Answers received. Your consultant will review the checklist before requesting documents.</div>;
  return <form className={s.stack} autoComplete="off" onSubmit={async event => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const answers = Object.fromEntries(Object.keys(questions).map(key => [key, fields.get(key) === "yes"]));
    setBusy(true); setError("");
    try {
      await json(endpoint, {profile: { employer, occupation, ...answers }});
      setDone(true);
    } catch (err) { setError(message(err)); }
    finally { setBusy(false); }
  }}>
    <p>For individual Employment Pass holders preparing a Singapore PR application. If your circumstances differ, please contact your consultant.</p>
    <p className={s.note}>Evaluation only · Use fictional details. Link expires {dateTime(grant.expiresAt)} SGT.</p>
    {grant.localAI && <div className={s.stackSmall}>
      <label className={s.field}>Describe your work in one sentence (optional)
        <textarea value={notes} maxLength={500} rows={2} disabled={busy} onChange={e => setNotes(e.target.value)}
          placeholder="I work as a designer at Example Studio."/>
      </label>
      <p className={s.hint}>The consultancy’s local AI can suggest the two fields below. Leave out identification numbers and contact details.</p>
      <button type="button" className={s.secondary} onClick={suggest} disabled={busy || notes.trim().length < 5}>
        <Sparkles size={16}/>Suggest work details
      </button>
      {hint && <p role="status">{hint}</p>}
    </div>}
    <div className={s.fields}>
      <label>Current employer<input required minLength={2} maxLength={100} value={employer} disabled={busy} onChange={e => setEmployer(e.target.value)}/></label>
      <label>Job title<input required minLength={2} maxLength={100} value={occupation} disabled={busy} onChange={e => setOccupation(e.target.value)}/></label>
    </div>
    {Object.entries(questions).map(([key, label]) => <label className={s.field} key={key}>{label}
      <select name={key} required defaultValue="" disabled={busy}>
        <option value="" disabled>Choose an answer</option>
        <option value="yes">Yes</option><option value="no">No</option>
      </select>
    </label>)}
    {error && <Alert>{error}</Alert>}
    <button disabled={busy} className={s.primary}>Send answers for review</button>
  </form>;
}
