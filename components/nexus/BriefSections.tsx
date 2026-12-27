"use client";

import { BarChart3, Landmark, CalendarDays, ListChecks, CloudSun, CreditCard, HandCoins, Receipt, Film, HardHat, Home, MessageCircle, PackageSearch, ShieldCheck, ShoppingCart, Sparkles, Brain } from "lucide-react";
import type { BriefSection, BriefSectionId, BriefView } from "@/lib/nexus/brief/rules";

const ICONS: Record<BriefSectionId, typeof ShieldCheck> = {
  weather: CloudSun,
  invoices: Receipt,
  moneyChaser: HandCoins,
  weekReport: BarChart3,
  routines: ListChecks,
  approvals: ShieldCheck,
  posts: Film,
  safety: HardHat,
  boardroom: Landmark,
  productFinder: PackageSearch,
  flats: Home,
  shopping: ShoppingCart,
  secondBrain: Brain,
  calendar: CalendarDays,
  payments: CreditCard,
  dms: MessageCircle,
};

const STATE_COLOR: Record<BriefSection["state"], string> = {
  ok: "#e2e8f0",
  empty: "#94a3b8",
  not_connected: "#64748b",
  unavailable: "#fbbf24",
};

function SectionBlock({ section }: { section: BriefSection }) {
  const Icon = ICONS[section.id] || Sparkles;
  return (
    <div style={{ display: "flex", gap: "12px", padding: "12px 0", borderTop: "1px solid rgba(255,255,255,0.06)" }}>
      <Icon size={16} color={section.state === "ok" ? "#4ecdc4" : "#64748b"} style={{ flexShrink: 0, marginTop: "2px" }} aria-hidden="true" />
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontSize: "13px", fontWeight: 600, color: "#f8fafc" }}>
          {section.title}
          {section.count ? <span style={{ color: "#94a3b8", fontWeight: 500 }}> ({section.count})</span> : null}
        </div>
        {section.items.length > 0 && (
          <ul style={{ margin: "6px 0 0", paddingLeft: "18px", display: "grid", gap: "4px" }}>
            {section.items.map((item, i) => (
              <li key={i} style={{ fontSize: "13px", color: "#cbd5e1", wordBreak: "break-word" }}>
                {item}
              </li>
            ))}
          </ul>
        )}
        {section.note && <p style={{ margin: "6px 0 0", fontSize: "12.5px", color: STATE_COLOR[section.state] }}>{section.note}</p>}
      </div>
    </div>
  );
}

/** A brief's focus line and its sections, exactly as stored. */
export default function BriefSections({ brief }: { brief: BriefView }) {
  return (
    <div>
      {brief.focus && (
        <div style={{ padding: "12px 14px", borderRadius: "10px", background: "rgba(78, 205, 196, 0.08)", border: "1px solid rgba(78, 205, 196, 0.25)", marginBottom: "6px" }}>
          <div style={{ fontSize: "11px", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "#4ecdc4", marginBottom: "4px" }}>
            Focus for today
          </div>
          <p style={{ margin: 0, fontSize: "13.5px", color: "#e2e8f0", lineHeight: 1.55 }}>{brief.focus}</p>
        </div>
      )}
      {brief.sections.map((s) => (
        <SectionBlock key={s.id} section={s} />
      ))}
    </div>
  );
}
