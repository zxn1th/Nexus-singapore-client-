"use client";

import { startPageRequest } from "@/components/nexus/start-page-request";

import { errorMessage } from "@/lib/error-message";
import { useCallback, useEffect, useState } from "react";
import { Smartphone } from "lucide-react";
import { useNexusToast } from "@/components/nexus/ui";

type PairState = "none" | "code" | "confirm" | "paired";
interface LinkStatus {
  state: PairState;
  phoneLabel: string | null;
  check: string | null;
  expiresAt: string | null;
  elsewhere?: boolean;
}

const card = { background: "rgba(15, 23, 42, 0.6)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "14px", padding: "18px" };
const hint = { margin: "8px 0 0", fontSize: "12px", color: "#94a3b8", lineHeight: 1.5 } as const;
const button = { padding: "8px 14px", borderRadius: "8px", border: "1px solid rgba(78,205,196,0.5)", background: "rgba(78,205,196,0.12)", color: "#e2e8f0", fontSize: "13px", cursor: "pointer" } as const;
const quiet = { ...button, border: "1px solid rgba(255,255,255,0.15)", background: "transparent" } as const;
const big = { fontSize: "28px", letterSpacing: "4px", fontWeight: 700, color: "#f8fafc", margin: "10px 0 0", fontVariantNumeric: "tabular-nums" } as const;
const input = { padding: "8px 10px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.15)", background: "rgba(2,6,23,0.6)", color: "#f8fafc", fontSize: "13px", width: "220px" } as const;

const POLL_MS = 3000;
const timeOf = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("en-SG", { hour: "2-digit", minute: "2-digit" }) : "");
const spaced = (code: string) => `${code.slice(0, 4)} ${code.slice(4)}`;

/** "Phone app": pair the NEXUS phone app with this PC, allow the phone, or unpair it. */
export default function PhoneAppCard({ workspaceId }: { workspaceId: string }) {
  const { addToast } = useNexusToast();
  const [status, setStatus] = useState<LinkStatus | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const url = `/api/workspaces/${workspaceId}/app-link`;

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch(url, { signal });
      if (res.ok) {
        const data: LinkStatus = await res.json();
        if (!signal?.aborted) setStatus(data);
      }
    } catch {
      // The card keeps what it showed; the next check tries again.
    }
  }, [url]);

  useEffect(() => {
    return startPageRequest(signal => void load(signal));
  }, [load]);

  // While a code is showing or a phone is waiting, keep checking so the next step appears by itself.
  const waiting = status?.state === "code" || status?.state === "confirm";
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, load]);

  const post = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = (await res.json().catch(() => ({}))) as LinkStatus & { code?: string; error?: string };
      if (!res.ok) throw new Error(data.error || "NEXUS couldn't do that.");
      return data;
    } catch (err) {
      addToast({ type: "error", title: "Not done", description: errorMessage(err) });
      return null;
    } finally {
      setBusy(false);
    }
  };

  const start = async () => {
    const data = await post({ action: "start", password });
    setPassword("");
    if (!data?.code) return;
    setAsking(false);
    setCode(data.code);
    setStatus({ state: "code", phoneLabel: null, check: null, expiresAt: data.expiresAt, elsewhere: false });
  };

  const confirm = async (allow: boolean) => {
    const data = await post({ action: "confirm", allow });
    setCode(null);
    if (data) {
      setStatus(data);
      addToast({ type: "success", title: allow ? "Phone paired" : "Phone refused", description: allow ? "You can now chat and approve from your phone." : "Nothing was paired." });
    } else void load();
  };

  const unpair = async () => {
    const data = await post({ action: "unpair" });
    setCode(null);
    if (data) {
      setStatus(data);
      addToast({ type: "success", title: "Phone unpaired", description: "The phone can no longer reach this PC." });
    } else void load();
  };

  const state = status?.state ?? "none";
  return (
    <section style={card} aria-label="Phone app">
      <h2 style={{ fontSize: "15px", fontWeight: 600, color: "#f8fafc", margin: "0 0 10px", display: "flex", alignItems: "center", gap: "8px" }}>
        <Smartphone size={16} color="#4ecdc4" /> Phone app
      </h2>

      {state === "none" && !asking && (
        <>
          <button type="button" style={button} disabled={busy || !status} onClick={() => setAsking(true)}>
            Pair my phone
          </button>
          <p style={hint}>
            Chat with NEXUS and approve things from the NEXUS phone app. One phone per PC. From the phone you can chat and approve only: settings, accounts and
            deleting stay on this PC.
          </p>
          {status?.elsewhere && <p style={{ ...hint, color: "#fbbf24" }}>A phone is paired with another workspace on this PC. Pairing here unpairs it there.</p>}
        </>
      )}

      {state === "none" && asking && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void start();
          }}
        >
          <p style={{ ...hint, marginTop: 0 }}>Type your NEXUS password to show a pairing code.</p>
          <div style={{ display: "flex", gap: "8px", marginTop: "8px", flexWrap: "wrap" }}>
            <input type="password" autoFocus autoComplete="current-password" aria-label="NEXUS password" style={input} value={password} onChange={(e) => setPassword(e.target.value)} />
            <button type="submit" style={button} disabled={busy || !password}>
              Show code
            </button>
            <button type="button" style={quiet} disabled={busy} onClick={() => { setAsking(false); setPassword(""); }}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {state === "code" && (
        <>
          <p style={{ ...hint, marginTop: 0 }}>Open the NEXUS app on your phone and type this code.</p>
          {code ? <p style={big}>{spaced(code)}</p> : <p style={hint}>A code is waiting, but it is only shown once. Press Start again for a new one.</p>}
          <p style={hint}>The code works once, until {timeOf(status?.expiresAt ?? null)}.</p>
          <div style={{ marginTop: "10px" }}>
            <button type="button" style={quiet} disabled={busy} onClick={() => void unpair()}>
              {code ? "Cancel" : "Start again"}
            </button>
          </div>
        </>
      )}

      {state === "confirm" && (
        <>
          <p style={{ ...hint, marginTop: 0, color: "#e2e8f0" }}>
            A phone called <b>{status?.phoneLabel || "Phone"}</b> wants to pair. Your phone shows a check number. Allow it only if it is this one:
          </p>
          <p style={big}>{status?.check}</p>
          <div style={{ display: "flex", gap: "8px", marginTop: "12px" }}>
            <button type="button" style={button} disabled={busy} onClick={() => void confirm(true)}>
              Allow this phone
            </button>
            <button type="button" style={quiet} disabled={busy} onClick={() => void confirm(false)}>
              No, refuse
            </button>
          </div>
          <p style={hint}>If the numbers are different, or this is not your phone, press No.</p>
        </>
      )}

      {state === "paired" && (
        <>
          <p style={{ ...hint, marginTop: 0, color: "#e2e8f0" }}>
            Paired with <b>{status?.phoneLabel || "your phone"}</b>.
          </p>
          <p style={hint}>Your phone can chat with NEXUS and approve or reject what is waiting. It works while this PC is on.</p>
          <div style={{ marginTop: "10px" }}>
            <button type="button" style={quiet} disabled={busy} onClick={() => void unpair()}>
              Unpair
            </button>
          </div>
        </>
      )}
    </section>
  );
}
