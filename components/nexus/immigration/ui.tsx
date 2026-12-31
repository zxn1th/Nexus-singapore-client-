import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AlertCircle, Check, Copy, LoaderCircle, X } from "lucide-react";
import s from "./workspace.module.css";

export class RequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function request(url: string, options: RequestInit = {}) {
  let response: Response;
  try {
    response = await fetch(url, {
      cache: "no-store",
      credentials: "same-origin",
      referrerPolicy: "no-referrer",
      ...options,
    });
  } catch {
    throw new RequestError("Connection interrupted. Check your network and try again.", 0);
  }
  if (!response.ok) {
    const failure: unknown = await response.json().catch(() => null);
    const detail = failure && typeof failure === "object" && "error" in failure
      ? failure.error : null;
    throw new RequestError(typeof detail === "string" ? detail :
      "This request could not be completed. Refresh and try again.", response.status);
  }
  return response;
}

export async function json<T>(url: string, data?: object): Promise<T> {
  const response = await request(url, data && {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  try {
    return await response.json();
  } catch {
    throw new RequestError("Unexpected response. Please refresh this page.", response.status);
  }
}

export function message(error: unknown) {
  return error instanceof RequestError ? error.message : "Something went wrong. Please try again.";
}

export function dateTime(value: string) {
  return new Date(value).toLocaleString("en-SG", {
    timeZone: "Asia/Singapore", day: "numeric", month: "short", year: "numeric",
    hour: "numeric", minute: "2-digit",
  });
}

export function Brand() {
  return <span className={s.brand}><span aria-hidden="true" className={s.mark} />Nexus</span>;
}

export function Alert({children}: {children: ReactNode}) {
  return <div className={s.alert} role="alert"><AlertCircle size={18}/><div>{children}</div></div>;
}

export function Loading({children}: {children: ReactNode}) {
  return <div role="status" className={s.loading}><LoaderCircle className={s.spin} size={19}/>{children}</div>;
}

export function Dialog({title, children, close, busy, wide, error}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy?: boolean;
  wide?: boolean;
  error?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className={s.dialog} data-wide={wide} aria-labelledby={titleId}
    onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}>
    <header className={s.row}>
      <h2 id={titleId}>{title}</h2>
      <button type="button" className={s.iconButton} aria-label="Close dialog" disabled={busy} onClick={close}><X size={21}/></button>
    </header>
    <div className={s.dialogBody}>
      {children}
    </div>
    {error && <Alert>{error}</Alert>}
  </dialog>;
}

export function CopyLink({link, questionnaire}: {link: string; questionnaire?: boolean}) {
  const [result, setResult] = useState("");
  const input = useRef<HTMLInputElement>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setResult("Copied");
    } catch {
      input.current?.select();
      setResult("Copy the selected link manually.");
    }
  }
  return <div className={s.stackSmall}>
    <div className={s.linkBar}>
      <input aria-label={questionnaire ? "Questionnaire link" : "Upload link"} ref={input} value={link} readOnly onFocus={e => e.currentTarget.select()}/>
      <button className={s.secondary} onClick={copy}><Copy size={16}/>Copy link</button>
    </div>
    {result && <span role="status" className={s.hint}>{result === "Copied" && <Check size={15}/>}{result}</span>}
  </div>;
}
