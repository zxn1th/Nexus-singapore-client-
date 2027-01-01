"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, FileUp, LockKeyhole, Paperclip, Upload } from "lucide-react";
import type { Intake } from "@/lib/nexus/immigration/types";
import Questionnaire from "./Questionnaire";
import KskConfirmation from "./KskConfirmation";
import { Alert, Brand, dateTime, json, Loading, message, request } from "./ui";
import s from "./workspace.module.css";

async function exchange(previous?: Promise<Intake>) {
  const token = location.hash.slice(1);
  if (token) window.history.replaceState(window.history.state, "", location.pathname);
  // The response sets a session cookie. Finish earlier exchanges first so
  // a late response cannot replace the newer invitation's session.
  if (previous) await previous.catch(() => undefined);
  return json<Intake>("/api/intake", token ? {token} : {});
}

export default function ApplicantPortal() {
  // Reuse the initial exchange across StrictMode effect replays.
  const pending = useRef<Promise<Intake> | null>(null);
  const refreshSequence = useRef(0);
  const [grant, setGrant] = useState<Intake>();
  const [error, setError] = useState("");
  const [refreshError, setRefreshError] = useState("");
  useEffect(() => {
    let active = true;
    pending.current ??= exchange();
    function display(result: Promise<Intake>) {
      void result.then(value => {
        if (active && result === pending.current) setGrant(value);
      }).catch(err => {
        if (active && result === pending.current) setError(message(err));
      });
    }
    display(pending.current);
    // A new /intake#... invitation can open in this tab without remounting.
    function changeInvitation() {
      if (!location.hash.slice(1)) return;
      setGrant(undefined);
      setError("");
      setRefreshError("");
      pending.current = exchange(pending.current ?? undefined);
      display(pending.current);
    }
    window.addEventListener("hashchange", changeInvitation);
    return () => {
      active = false;
      window.removeEventListener("hashchange", changeInvitation);
    };
  }, []);

  async function refreshKsk() {
    const invitation = pending.current;
    const sequence = ++refreshSequence.current;
    try {
      const updated = await json<Intake>("/api/intake", {});
      if (sequence === refreshSequence.current && invitation === pending.current) {
        setGrant(updated);
        setRefreshError("");
      }
    } catch (err) {
      if (sequence === refreshSequence.current && invitation === pending.current) setRefreshError(message(err));
    }
  }

  return <main className={s.shell}>
    <div className={s.portal}>
      <header className={s.row}>
        <Brand/>
        <span className={s.hint}><LockKeyhole size={15}/>{grant?.questionnaire ? "Private questionnaire" : "Upload only"}</span>
      </header>
      <div className={s.surface}>
        <div className={s.pad}>
          <h1>{grant?.questionnaire ? "Tell us about your application" : "Send your documents"}</h1>
          {error ? <div className={s.stack}>
            <Alert>{error}</Alert>
            <p>Reopen your original link or ask your consultant for a new one.</p>
          </div> : grant?.questionnaire ? <Questionnaire grant={grant}/> : grant ? <>
            <p>Choose a requested document, then attach one file at a time. Your consultant reviews each file.</p>
            <p className={s.hint}>PDF, PNG or JPEG · Up to 5 MB · Link expires {dateTime(grant.expiresAt)} SGT</p>
            {grant.local && grant.fixtures.length > 0 && <div className={s.note}>
              <strong>Local demo · Synthetic files only</strong>
              <p>Use the sample files below. This test accepts known samples in place of malware scanning. Never upload personal documents.</p>
            </div>}
            {grant.local && grant.fixtures.length === 0 && <p className={s.note}>Local demo · Use synthetic documents only.</p>}
          </> : <Loading>Checking your link…</Loading>}
        </div>
        {grant && grant.items.length > 1 && <UploadRow id="auto" label="Automatic matching" fixtures={grant.fixtures} onReceipt={grant.ksk ? refreshKsk : undefined}/>}
        {grant?.items.map(item => <UploadRow key={item.id} {...item} fixtures={grant.fixtures} onReceipt={grant.ksk ? refreshKsk : undefined}/>)}
        {refreshError && <div className={s.pad}><Alert>{refreshError}</Alert>
          <button className={s.secondary} onClick={() => void refreshKsk()}>Refresh questionnaire</button></div>}
        {grant?.ksk && <KskConfirmation key={grant.ksk.revision} questionnaire={grant.ksk} refresh={refreshKsk}/>}
      </div>
      <p className={s.hint}>{!grant?.questionnaire && !grant?.ksk && "This page only accepts files. "}Your case, earlier files and consultant notes stay private.</p>
    </div>
  </main>;
}

function UploadRow({id, label, fixtures, onReceipt}: {id: string; label: string; fixtures: string[]; onReceipt?: () => Promise<void>}) {
  const [fixture, setFixture] = useState("");
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [restoreToken, setRestoreToken] = useState("");
  const [receipt, setReceipt] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const operation = useRef("");
  function reset() {
    operation.current = "";
    setRestoreToken("");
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
          ...(restoreToken ? { "X-Restore-Token": restoreToken } : {}),
          "X-File-Name": encodeURIComponent(file?.name || fixture),
        },
        body: blob,
      });
      const result: {matched?: string; duplicate: boolean; ok: boolean; restoreToken?: string; restored?: boolean} = await res.json();
      if (!result.ok) throw new Error();
      if (result.restoreToken) {
        operation.current = "";
        setRestoreToken(result.restoreToken);
        return;
      }
      setRestoreToken("");
      setReceipt(result.matched ? "Received for review · " + result.matched : result.restored ? "Earlier version restored for review." : result.duplicate ? "Already received. This file is current." : "Received for review.");
      setFixture("");
      setFile(undefined);
      if (picker.current) picker.current.value = "";
      operation.current = "";
      await onReceipt?.();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return <section className={s.uploadRow}>
    <div className={s.inline}><FileUp size={18}/><h3>{label}</h3></div>
    {id === "auto" && <p className={s.hint}>Match a labelled PDF to a requested item. For replacements, scans or unrecognised files, choose the item below.</p>}
    {receipt && <div className={s.success} role="status"><CheckCircle2 size={17}/>{receipt}</div>}
    {restoreToken && <div role="status" className={s.note}>
      This matches an earlier version. The current file is unchanged. Restoring the earlier version will send it back for review.
      <button type="button" disabled={busy} onClick={() => { reset(); setFile(undefined); setFixture(""); if (picker.current) picker.current.value = ""; }}>Keep current file</button>
    </div>}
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
      <button aria-label={(restoreToken ? "Restore earlier " : error ? "Retry " : "Upload ") + label} className={s.primary} onClick={upload}
        disabled={busy || (!fixture && !file)}>
        <Upload size={16}/>{busy ? "Uploading…" : restoreToken ? "Restore earlier version" : error ? "Retry" : "Upload"}
      </button>
    </div>
    {error && <Alert>{error}</Alert>}
  </section>;
}
