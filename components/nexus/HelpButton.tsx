"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { HelpCircle, Send, X } from "lucide-react";
import { SUPPORT_TELEGRAM_LABEL, SUPPORT_TELEGRAM_URL, helpForPath } from "@/lib/nexus/help/page-help";

/** A "?" button that explains the current page in two lines and links to Karthik on Telegram. */
export default function HelpButton() {
  const pathname = usePathname() || "";
  const help = helpForPath(pathname);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onClick = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  return (
    <div ref={box} style={{ position: "relative", display: "inline-flex" }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Help with this page"
        title="Help with this page"
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "6px",
          padding: "6px 10px",
          borderRadius: "999px",
          border: "1px solid rgba(78,205,196,0.35)",
          background: "rgba(78,205,196,0.08)",
          color: "#99f6e4",
          fontSize: "12px",
          cursor: "pointer",
        }}
      >
        <HelpCircle size={14} /> Help
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={`Help: ${help.title}`}
          style={{
            position: "absolute",
            top: "calc(100% + 8px)",
            right: 0,
            width: "min(320px, calc(100vw - 76px))",
            zIndex: 9970,
            padding: "14px 16px",
            borderRadius: "10px",
            border: "1px solid rgba(255,255,255,0.12)",
            background: "#0f1118",
            boxShadow: "0 16px 40px rgba(0,0,0,0.55)",
            color: "#e5e7eb",
            fontSize: "13px",
            lineHeight: 1.55,
            textAlign: "left",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
            <strong style={{ fontSize: "14px" }}>{help.title}</strong>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close help" style={{ color: "#9ca3af", cursor: "pointer" }}>
              <X size={14} />
            </button>
          </div>
          <p style={{ margin: "0 0 6px" }}>{help.lines[0]}</p>
          <p style={{ margin: "0 0 12px", color: "#cbd5e1" }}>{help.lines[1]}</p>
          <a
            href={SUPPORT_TELEGRAM_URL}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "7px 12px",
              borderRadius: "8px",
              background: "#0f766e",
              color: "#f0fdfa",
              fontWeight: 600,
              textDecoration: "none",
            }}
          >
            <Send size={13} /> {SUPPORT_TELEGRAM_LABEL}
          </a>
        </div>
      )}
    </div>
  );
}
