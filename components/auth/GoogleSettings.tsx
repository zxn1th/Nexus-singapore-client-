"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Check, Copy, Eye, EyeOff, KeyRound } from "lucide-react";
import s from "./auth.module.css";

type GoogleStatus = {
  clientId?: string;
  hasSecret?: boolean;
  redirectUris?: string[];
  error?: string;
};

export default function GoogleSettings({
  onDirty,
}: {
  onDirty: (value: boolean) => void;
}) {
  const [saved, setSaved] = useState<GoogleStatus>();
  const [clientId, setId] = useState("");
  const [secret, setSecret] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const dirty =
    !!saved && (clientId.trim() !== (saved.clientId || "") || !!secret.trim());
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/settings/google-oauth", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw Error();
        const data = (await response.json()) as GoogleStatus;
        if (controller.signal.aborted) return;
        setSaved(data);
        setId(data.clientId || "");
      } catch {
        if (!controller.signal.aborted)
          setError(
            "Google settings could not be loaded. Refresh the page to retry.",
          );
      }
    }
    void load();
    return () => controller.abort();
  }, []);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !dirty) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const response = await fetch("/api/settings/google-oauth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId, clientSecret: secret }),
      });
      const data = (await response.json()) as GoogleStatus;
      if (!response.ok) {
        setError(data.error || "Could not save Google credentials.");
        return;
      }
      setId(data.clientId || "");
      setSaved({ ...saved, ...data, hasSecret: !!(saved?.hasSecret || data.hasSecret) });
      setSecret("");
      setShow(false);
      setMessage("Google credentials updated for this server session.");
    } catch {
      setError(
        "Could not save Google credentials. Check the connection and retry.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={s.panel} id="google-connections">
      <h2>
        <KeyRound size={20} />
        Google connections
      </h2>
      <p className={s.muted}>
        These Google OAuth credentials apply to all workspaces until the server restarts.
        Register each redirect URI below in Google Cloud.
      </p>
      {!saved && !error && <p role="status">Checking configuration…</p>}
      {saved && (
        <form className={s.form} onSubmit={save} autoComplete="off">
          <div className={s.field}>
            <label htmlFor="account-google-client-id">Google client ID</label>
            <input
              id="account-google-client-id"
              value={clientId}
              required
              disabled={busy}
              maxLength={200}
              spellCheck={false}
              autoCapitalize="none"
              onChange={(e) => setId(e.target.value)}
            />
          </div>
          <div className={s.field}>
            <label htmlFor="account-google-client-secret">
              Google client secret
            </label>
            <div className={s.inputWrap}>
              <input
                id="account-google-client-secret"
                value={secret}
                required={!saved.hasSecret}
                autoComplete="off"
                disabled={busy}
                maxLength={200}
                type={show ? "text" : "password"}
                spellCheck={false}
                onChange={(e) => setSecret(e.target.value)}
              />
              <button
                type="button"
                className={s.toggle}
                aria-label={show ? "Hide client secret" : "Show client secret"}
                onClick={() => setShow(!show)}
              >
                {show ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
            {saved.hasSecret && (
              <span className={s.hint}>
                A secret is configured. Leave this blank to keep it.
              </span>
            )}
          </div>
          {saved.redirectUris?.map(redirect => (
            <div key={redirect} className={s.uri}>
              <div className={s.row}>
                <strong>Authorized redirect URI</strong>
                <button
                  type="button"
                  className={s.link}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(redirect);
                      setCopied(redirect);
                      setError("");
                    } catch {
                      setError("Select and copy the redirect address below.");
                    }
                  }}
                >
                  {copied === redirect ? <Check size={15} /> : <Copy size={15} />}
                  {copied === redirect ? "Copied" : "Copy URI"}
                </button>
              </div>
              <code>{redirect}</code>
            </div>
          ))}
          <div>
            <button
              type="submit"
              className={s.primary}
              disabled={busy || !dirty}
            >
              {busy ? "Saving…" : "Save Google credentials"}
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className={s.error}>
          {error}
        </p>
      )}
      {message && !dirty && (
        <p role="status" className={s.notice}>
          {message}
        </p>
      )}
    </section>
  );
}
