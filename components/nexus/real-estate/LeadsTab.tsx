"use client";

import { startPageRequest } from "../start-page-request";

import { useCallback, useEffect, useState } from "react";
import { Download, Mail, Plus, RefreshCw } from "lucide-react";
import type { LeadView } from "@/lib/nexus/real-estate/service";
import type { GmailCheckResult, GmailEnquiry } from "@/lib/nexus/real-estate/gmail";
import { LANGUAGES, LANGUAGE_LABEL, LEAD_SOURCES, PROPERTY_TYPE_LABEL, SOURCE_LABEL, STATUS_LABEL, sgd, type LeadSource, type LeadStatus } from "@/lib/nexus/real-estate/rules";
import { card, grid, hint, input, label } from "@/components/nexus/safety/styles";
import { useNexusToast } from "@/components/nexus/ui";
import { BandTag, DemoTag, Notice, Tag, disabled, errorText, ghostBtn, h2, primaryBtn, reaApi, reaGet, reaPost, row } from "./shared";

interface AddResult {
  duplicate: LeadView | null;
  lead: LeadView | null;
}
interface Draft {
  name: string;
  phone: string;
  email: string;
  source: LeadSource;
  sourceNote: string;
  language: string;
  consent: string;
}
const EMPTY: Draft = { name: "", phone: "", email: "", source: "WHATSAPP", sourceNote: "", language: "EN", consent: "NOT_RECORDED" };

export default function LeadsTab({ workspaceId, canManage, gmailConnected, onOpenLead, onChanged }: { workspaceId: string; canManage: boolean; gmailConnected: boolean; onOpenLead: (id: string) => void; onChanged: () => void }) {
  const { addToast } = useNexusToast();
  const [leads, setLeads] = useState<LeadView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [duplicate, setDuplicate] = useState<{ existing: LeadView; lead: Record<string, unknown> } | null>(null);
  const [gmail, setGmail] = useState<GmailCheckResult | null>(null);
  const [includeBlocked, setIncludeBlocked] = useState(false);
  const [filter, setFilter] = useState("ALL");

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const { leads } = await reaGet<{ leads: LeadView[] }>(workspaceId, "leads", {}, signal);
      if (signal?.aborted) return;
      setLeads(leads);
      setError(null);
    } catch (err) {
      if (signal?.aborted) return;
      setError(errorText(err));
    }
  }, [workspaceId]);
  useEffect(() => {
    return startPageRequest(signal => void load(signal));
  }, [load]);

  const save = async (lead: Record<string, unknown>, choice: "ASK" | "ADD_SOURCE" | "ADD_ANYWAY") => {
    setBusy(true);
    try {
      const res = await reaPost<AddResult>(workspaceId, { action: "addLead", lead, choice });
      if (res.duplicate && !res.lead) {
        setDuplicate({ existing: res.duplicate, lead });
        return;
      }
      setDuplicate(null);
      setAdding(false);
      setDraft(EMPTY);
      if (lead.gmailMessageId && gmail) setGmail({ ...gmail, enquiries: gmail.enquiries.filter((e) => e.messageId !== lead.gmailMessageId) });
      addToast({ type: "success", title: choice === "ADD_SOURCE" ? "Source added to the existing lead" : "Lead added" });
      await load();
      onChanged();
    } catch (err) {
      addToast({ type: "error", title: "Not added", description: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const checkGmail = async () => {
    setBusy(true);
    try {
      const res = await reaPost<GmailCheckResult>(workspaceId, { action: "checkGmail" });
      setGmail(res);
      if (res.enquiries.length === 0) addToast({ type: "info", title: "No enquiries found", description: "NEXUS checked up to 15 emails from the last 14 days that mention property words." });
    } catch (err) {
      addToast({ type: "error", title: "Gmail not checked", description: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const fromEnquiry = (e: GmailEnquiry) => ({
    name: e.suggested.name || e.email,
    phone: e.suggested.phone || "",
    email: e.email,
    source: "GMAIL",
    sourceNote: `Email: ${e.subject}`.slice(0, 200),
    budgetSgd: e.suggested.budgetSgd,
    location: e.suggested.location,
    propertyType: e.suggested.propertyType,
    consent: "NOT_RECORDED",
  });

  const shown = (leads || []).filter((l) => filter === "ALL" || l.band === filter || (filter === "NONE" && !l.band));

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      <section style={card} aria-label="Lead inbox actions">
        <div style={{ ...row, justifyContent: "space-between" }}>
          <div style={row}>
            <button type="button" style={primaryBtn} onClick={() => setAdding((v) => !v)}>
              <Plus size={14} style={{ verticalAlign: "-2px" }} /> Add a lead
            </button>
            {canManage && (
              <button type="button" style={disabled(ghostBtn, busy || !gmailConnected)} disabled={busy || !gmailConnected} onClick={() => void checkGmail()}>
                <Mail size={14} style={{ verticalAlign: "-2px" }} /> Check Gmail for enquiries
              </button>
            )}
            <button type="button" style={ghostBtn} onClick={() => void load()} aria-label="Refresh the lead list">
              <RefreshCw size={14} style={{ verticalAlign: "-2px" }} /> Refresh
            </button>
          </div>
          <div style={row}>
            <label style={{ ...hint, display: "flex", gap: "6px", alignItems: "center" }}>
              <input type="checkbox" checked={includeBlocked} onChange={(e) => setIncludeBlocked(e.target.checked)} />
              Also include the phone and email of leads you must not message (owner or admin only)
            </label>
            <a style={{ ...ghostBtn, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "6px" }} href={`${reaApi(workspaceId)}?view=export${includeBlocked ? "&includeBlocked=1" : ""}`}>
              <Download size={14} /> Export leads (CSV)
            </a>
          </div>
        </div>
        {canManage && (
          <p style={{ ...hint, marginTop: "10px" }}>
            {gmailConnected
              ? "Check Gmail reads the sender, subject and short preview of up to 15 emails from the last 14 days that mention words like property, condo, HDB or viewing, in the Gmail account connected to this workspace. It is read only. If you set up an AI in AI Setup, the sender's name, the subject and the preview are sent to your AI service to pick out the name, budget and area. The sender's email address is not sent. Nothing is added until you confirm each one."
              : "Connect Gmail on the Integrations page to check it for enquiries."}
          </p>
        )}

        {adding && (
          <form
            style={{ display: "grid", gap: "12px", marginTop: "14px" }}
            onSubmit={(e) => {
              e.preventDefault();
              void save({ ...draft }, "ASK");
            }}
          >
            <div style={grid}>
              <label style={label}>
                Buyer&apos;s name
                <input style={input} required maxLength={80} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </label>
              <label style={label}>
                Phone (Singapore, or with +country code)
                <input style={input} inputMode="tel" maxLength={40} value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
              </label>
              <label style={label}>
                Email
                <input style={input} type="email" maxLength={200} value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} />
              </label>
              <label style={label}>
                Where the lead came from
                <select style={input} value={draft.source} onChange={(e) => setDraft({ ...draft, source: e.target.value as LeadSource })}>
                  {LEAD_SOURCES.map((s) => (
                    <option key={s} value={s}>
                      {SOURCE_LABEL[s]}
                    </option>
                  ))}
                </select>
              </label>
              <label style={label}>
                Language for messages
                <select style={input} value={draft.language} onChange={(e) => setDraft({ ...draft, language: e.target.value })}>
                  {LANGUAGES.map((l) => (
                    <option key={l} value={l}>
                      {LANGUAGE_LABEL[l]}
                    </option>
                  ))}
                </select>
              </label>
              <label style={label}>
                Did the buyer agree to be contacted?
                <select style={input} value={draft.consent} onChange={(e) => setDraft({ ...draft, consent: e.target.value })}>
                  <option value="YES">Yes</option>
                  <option value="NOT_RECORDED">Not recorded</option>
                  <option value="NO">No</option>
                </select>
              </label>
            </div>
            <label style={label}>
              Note (optional)
              <input style={input} maxLength={200} value={draft.sourceNote} onChange={(e) => setDraft({ ...draft, sourceNote: e.target.value })} />
            </label>
            <p style={hint}>Add a phone or an email. NEXUS checks for the same phone or email before saving.</p>
            <div style={row}>
              <button type="submit" style={disabled(primaryBtn, busy)} disabled={busy}>
                Save lead
              </button>
              <button type="button" style={ghostBtn} onClick={() => setAdding(false)}>
                Cancel
              </button>
            </div>
          </form>
        )}

        {duplicate && (
          <div role="alertdialog" aria-label="This lead may already be in your inbox" style={{ marginTop: "14px", border: "1px solid rgba(251,191,36,0.5)", borderRadius: "10px", padding: "12px" }}>
            <p style={{ color: "#fbbf24", fontSize: "13px", margin: "0 0 6px", fontWeight: 600 }}>This phone or email is already in your inbox</p>
            <p style={hint}>
              Existing lead: {duplicate.existing.name}
              {duplicate.existing.phone ? `, ${duplicate.existing.phone}` : ""}
              {duplicate.existing.email ? `, ${duplicate.existing.email}` : ""}. Came from {duplicate.existing.sources.map((s) => SOURCE_LABEL[s]).join(", ")}.
            </p>
            <div style={{ ...row, marginTop: "10px" }}>
              <button type="button" style={ghostBtn} onClick={() => onOpenLead(duplicate.existing.id)}>
                Open the existing lead
              </button>
              <button type="button" style={disabled(primaryBtn, busy)} disabled={busy} onClick={() => void save(duplicate.lead, "ADD_SOURCE")}>
                Add the new source to it
              </button>
              <button type="button" style={disabled(ghostBtn, busy)} disabled={busy} onClick={() => void save(duplicate.lead, "ADD_ANYWAY")}>
                Add as a separate lead
              </button>
              <button type="button" style={ghostBtn} onClick={() => setDuplicate(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>

      {gmail && gmail.enquiries.length > 0 && (
        <section style={card} aria-label="Enquiries found in Gmail">
          <h2 style={h2}>Enquiries found in Gmail</h2>
          <p style={{ ...hint, marginBottom: "10px" }}>
            {gmail.usedAi ? "Your AI service picked out these details. " : "No AI was used. "}Check each one. Nothing is added until you press Add as a lead.
          </p>
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "10px" }}>
            {gmail.enquiries.map((e) => (
              <li key={e.messageId} style={{ borderTop: "1px solid rgba(255,255,255,0.06)", paddingTop: "10px" }}>
                <p style={{ color: "#e2e8f0", fontSize: "13px", margin: 0 }}>
                  <strong>{e.suggested.name || e.email}</strong> ({e.email})
                </p>
                <p style={hint}>
                  {e.subject}. {e.preview}
                </p>
                <p style={hint}>
                  Picked out: {e.suggested.phone || "no phone"}, {e.suggested.budgetSgd ? sgd(e.suggested.budgetSgd) : "no budget"}, {e.suggested.location || "no area"}, {e.suggested.propertyType ? PROPERTY_TYPE_LABEL[e.suggested.propertyType] : "no property type"}
                </p>
                <div style={{ ...row, marginTop: "6px" }}>
                  {e.existingLeadId ? (
                    <button type="button" style={ghostBtn} onClick={() => onOpenLead(e.existingLeadId as string)}>
                      Already a lead: open it
                    </button>
                  ) : (
                    <button type="button" style={disabled(primaryBtn, busy)} disabled={busy} onClick={() => void save({ ...fromEnquiry(e), gmailMessageId: e.messageId }, "ASK")}>
                      Add as a lead
                    </button>
                  )}
                  <button type="button" style={ghostBtn} onClick={() => setGmail({ ...gmail, enquiries: gmail.enquiries.filter((x) => x.messageId !== e.messageId) })}>
                    Skip
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section style={card} aria-label="Leads">
        <div style={{ ...row, justifyContent: "space-between", marginBottom: "8px" }}>
          <h2 style={{ ...h2, margin: 0 }}>Leads{leads ? ` (${shown.length})` : ""}</h2>
          <label style={{ ...hint, display: "flex", gap: "6px", alignItems: "center" }}>
            Show
            <select style={{ ...input, width: "auto" }} value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="ALL">All</option>
              <option value="HOT">HOT</option>
              <option value="WARM">WARM</option>
              <option value="COLD">COLD</option>
            </select>
          </label>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        {!leads && !error && <p style={hint}>Loading...</p>}
        {leads && leads.length === 0 && <p style={hint}>No leads yet. Add your first lead, or load the demo leads from the Dashboard to see how it works.</p>}
        {leads && leads.length > 0 && shown.length === 0 && <p style={hint}>No leads match this filter.</p>}
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {shown.map((l) => (
            <li key={l.id} style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
              <button type="button" onClick={() => onOpenLead(l.id)} style={{ width: "100%", textAlign: "left", background: "none", border: 0, padding: "10px 0", cursor: "pointer", color: "#e2e8f0" }}>
                <span style={{ ...row, justifyContent: "space-between" }}>
                  <span style={row}>
                    <strong style={{ fontSize: "14px" }}>{l.name}</strong>
                    {l.isDemo && <DemoTag />}
                    <BandTag band={l.band} score={l.score} />
                    {l.needsAnswer && <Tag color="#fbbf24">Needs your answer</Tag>}
                    {l.blocked && <Tag color="#f87171">Do not message</Tag>}
                  </span>
                  <span style={{ fontSize: "12px", color: "#94a3b8" }}>{STATUS_LABEL[l.status as LeadStatus] || l.status}</span>
                </span>
                <span style={{ ...hint, display: "block", marginTop: "3px" }}>
                  {l.sources.map((s) => SOURCE_LABEL[s]).join(", ")}
                  {l.budgetSgd ? ` · ${sgd(l.budgetSgd)}` : ""}
                  {l.location ? ` · ${l.location}` : ""}
                  {l.propertyType ? ` · ${PROPERTY_TYPE_LABEL[l.propertyType]}` : ""}
                  {l.phone ? ` · ${l.phone}` : l.email ? ` · ${l.email}` : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
