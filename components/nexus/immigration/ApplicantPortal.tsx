"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, FileUp, LockKeyhole, Paperclip, Upload } from "lucide-react";
import type { Intake } from "@/lib/nexus/immigration/types";
import { Alert, Brand, dateTime, json, Loading, message, request } from "./ui";
import s from "./workspace.module.css";

async function exchange() {
  const token = location.hash.slice(1);
  if (token) window.history.replaceState(window.history.state, "", location.pathname);
  return json<Intake>("/api/intake", token ? {token} : {});
}

export default function ApplicantPortal() {
  // A single exchange per mount, even under StrictMode. Never persist a raw link.
  const pending = useRef<Promise<Intake> | null>(null);
  const [grant, setGrant] = useState<Intake>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    pending.current ??= exchange();
    void pending.current.then(value => { if (active) setGrant(value); })
      .catch(err => { if (active) setError(message(err)); });
    return () => { active = false; };
  }, []);

  return <main className={s.shell}>
    <div className={s.portal}>
      <header className={s.row}>
        <Brand/>
        <span className={s.hint}><LockKeyhole size={15}/>Upload only</span>
      </header>
      <div className={s.surface}>
        <div className={s.pad}>
          <h1>Send your documents</h1>
          {error ? <div className={s.stack}>
            <Alert>{error}</Alert>
            <p>Reopen your original link or ask your consultant for a new one.</p>
          </div> : grant ? <>
            <p>Choose a requested document, then attach one file at a time. Your consultant reviews each file.</p>
            <p className={s.hint}>PDF, PNG or JPEG · Up to 5 MB · Link expires {dateTime(grant.expiresAt)} SGT</p>
            {grant.local && grant.fixtures.length > 0 && <div className={s.note}>
              <strong>Local demo · Synthetic files only</strong>
              <p>Use the sample files below. This test accepts known samples in place of malware scanning. Never upload personal documents.</p>
            </div>}
            {grant.local && grant.fixtures.length === 0 && <p className={s.note}>Local demo · Use synthetic documents only.</p>}
          </> : <Loading>Checking your link…</Loading>}
        </div>
        {grant?.items.map(item => <UploadRow key={item.id} {...item} fixtures={grant.fixtures}/>)}
      </div>
      <p className={s.hint}>This page only accepts files. Your case, earlier files and consultant notes stay private.</p>
    </div>
  </main>;
}

function UploadRow({id, label, fixtures}: {id: string; label: string; fixtures: string[]}) {
  const [fixture, setFixture] = useState("");
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const operation = useRef("");
  function reset() {
    operation.current = "";
    setReceipt("");
    setError("");
  }

  async function upload() {
    if (busy || (!fixture && !file)) return;
    if (file && file.size > 5_000_000) {
      setError("Choose a smaller file. The limit is 5 MB.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const blob = file ?? await (await request("/api/intake/fixtures/" + encodeURIComponent(fixture))).blob();
      operation.current ||= crypto.randomUUID();
      const res = await request("/api/intake/upload?itemId=" + encodeURIComponent(id), {
        method: "POST",
        headers: {
          "Content-Type": blob.type || "application/octet-stream",
          "Idempotency-Key": operation.current,
          "X-File-Name": encodeURIComponent(file?.name || fixture),
        },
        body: blob,
      });
      const result: {duplicate: boolean; ok: boolean} = await res.json();
      if (!result.ok) throw new Error();
      setReceipt(result.duplicate ? "Already received. No extra copy was added." : "Received for review.");
      setFixture("");
      setFile(undefined);
      if (picker.current) picker.current.value = "";
      operation.current = "";
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return <section className={s.uploadRow}>
    <div className={s.inline}><FileUp size={18}/><h3>{label}</h3></div>
    {receipt && <div className={s.success} role="status"><CheckCircle2 size={17}/>{receipt}</div>}
    <div className={s.uploadOptions}>
      {fixtures.length > 0 && <select disabled={busy} aria-label={label + " sample"} value={fixture} onChange={e => {
        reset();
        setFixture(e.target.value);
        setFile(undefined);
        if (picker.current) picker.current.value = "";
      }}>
        <option value="">Choose a sample</option>
        {fixtures.map(name => <option key={name} value={name}>{name}</option>)}
      </select>}
      <label className={s.picker}>
        <Paperclip size={16}/><span>{file?.name || "Choose file"}</span>
        <input ref={picker} type="file" accept=".pdf,.png,.jpg,.jpeg" aria-label={label + " file"} disabled={busy}
          onChange={e => {
            reset();
            setFixture("");
            setFile(e.target.files?.[0]);
          }}/>
      </label>
      <button aria-label={(error ? "Retry " : "Upload ") + label} className={s.primary} onClick={upload}
        disabled={busy || (!fixture && !file)}>
        <Upload size={16}/>{busy ? "Uploading…" : error ? "Retry" : "Upload"}
      </button>
    </div>
    {error && <Alert>{error}</Alert>}
  </section>;
}
