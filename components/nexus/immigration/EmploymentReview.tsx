import { useState } from "react";
import { Sparkles } from "lucide-react";
import type { reviewEmployment } from "@/lib/nexus/immigration/employment-review";
import type { CaseDetail } from "@/lib/nexus/immigration/types";
import { Alert, json, message } from "./ui";
import s from "./workspace.module.css";

type Result = Awaited<ReturnType<typeof reviewEmployment>>;
type Props = { item: CaseDetail; base: string; preview: (id: string, page: number) => void };
export default function EmploymentReview({item, base, preview}: Props) {
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function check() {
    setBusy(true); setError(""); setResult(undefined);
    try {
      setResult(await json<Result>(base + "/assistant", {caseId:item.id, revision:item.revision}));
    } catch (err) { setError(message(err)); }
    finally { setBusy(false); }
  }
  return <div className={s.stackSmall}>
    <button className={s.secondary} disabled={busy} onClick={check}>
      <Sparkles size={16}/>{busy ? "Checking letter…" : "Compare with local AI"}
    </button>
    <p className={s.hint}>Checks the first 4,000 characters of the employment letter on this server. Confirm any suggestions against the original.</p>
    {error && <Alert>{error}</Alert>}
    {result?.fields.map(field => <div key={field.label} className={s.stackSmall}>
      <strong>{field.label} · {field.value ? field.matches ? "Text matches" : "Check difference" : "No reliable match"}</strong>
      {field.page && <button className={s.inlineLink} onClick={() => preview(result.documentId, field.page!)}>
        {field.value} · Page {field.page}
      </button>}
    </div>)}
  </div>;
}
