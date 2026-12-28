"use client";

import { startPageRequest } from "../start-page-request";

import { useCallback, useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import type { LeadDetail, LeadView, MessageView } from "@/lib/nexus/real-estate/service";
import { LANGUAGES, LANGUAGE_LABEL, PAYMENT_LABEL, PROPERTY_TYPE_LABEL, PURPOSE_LABEL, QUESTION_KEYS, QUESTION_LABEL, REA_SYSTEM_NAME, SOURCE_LABEL, TIMELINE_LABEL, sgd, type QuestionKey } from "@/lib/nexus/real-estate/rules";
import { card, hint, input, label } from "@/components/nexus/safety/styles";
import { useNexusToast } from "@/components/nexus/ui";
import { ACCENT, BandTag, DemoTag, Notice, SimulatedTag, Tag, dangerBtn, disabled, errorText, ghostBtn, h2, primaryBtn, reaGet, reaPost, row, sgShort } from "./shared";

const KIND_LABEL: Record<string, string> = { QUESTION: "Question", REPLY: "Reply", VISIT_CONFIRM: "Visit confirmation", VISIT_REMINDER: "Visit reminder", VISIT_FEEDBACK: "After-visit feedback", FOLLOW_UP: "Follow-up" };
const STATUS_TEXT: Record<string, string> = { PENDING: "Waiting for your approval", APPROVED: "Approved (demo, not sent by NEXUS)", REJECTED: "Rejected" };

function factLine(lead: LeadView, key: QuestionKey): string {
  switch (key) {
    case "budget":
      return lead.budgetSgd ? sgd(lead.budgetSgd) : "";
    case "location":
      return lead.location || "";
    case "propertyType":
      return lead.propertyType ? PROPERTY_TYPE_LABEL[lead.propertyType] : "";
    case "timeline":
      return lead.timeline ? TIMELINE_LABEL[lead.timeline] : "";
    case "purpose":
      return lead.purpose ? PURPOSE_LABEL[lead.purpose] : "";
    case "payment":
      return lead.payment.map((p) => PAYMENT_LABEL[p]).join(" + ");
  }
}

function Bubble({ m, busy, onDecide }: { m: MessageView; busy: boolean; onDecide: (decision: "APPROVE" | "EDIT" | "REJECT", text?: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(m.text);
  const incoming = m.direction === "IN";
  const pending = m.status === "PENDING";
  return (
    <li style={{ display: "flex", justifyContent: incoming ? "flex-start" : "flex-end" }}>
      <div style={{ maxWidth: "min(520px, 92%)", background: incoming ? "rgba(255,255,255,0.06)" : "rgba(78,205,196,0.10)", border: `1px solid ${pending ? "rgba(251,191,36,0.6)" : "rgba(255,255,255,0.08)"}`, borderRadius: "12px", padding: "9px 11px" }}>
        <div style={{ ...row, gap: "6px", marginBottom: "4px" }}>
          <span style={{ fontSize: "11px", color: "#94a3b8" }}>{incoming ? "Buyer" : KIND_LABEL[m.kind] || "Message"}</span>
          {m.simulated && <SimulatedTag />}
          {!incoming && m.draftSource === "AI" && <Tag>AI wording</Tag>}
          {!incoming && m.draftSource === "TEMPLATE" && <Tag>Built-in wording</Tag>}
        </div>
        {editing ? (
          <textarea style={{ ...input, minHeight: "90px", resize: "vertical" }} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} aria-label="Edit the message" />
        ) : (
          <p style={{ color: "#e2e8f0", fontSize: "13px", margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{m.text}</p>
        )}
        {m.textEn && !editing && <p style={{ ...hint, marginTop: "6px" }}>In English: {m.textEn}</p>}
        {!incoming && <p style={{ ...hint, marginTop: "6px", color: pending ? "#fbbf24" : "#94a3b8" }}>{STATUS_TEXT[m.status] || m.status}</p>}
        {pending && (
          <div style={{ ...row, marginTop: "8px" }}>
            {editing ? (
              <>
                <button
                  type="button"
                  style={disabled(primaryBtn, busy)}
                  disabled={busy}
                  onClick={() => {
                    onDecide("EDIT", text);
                    setEditing(false);
                  }}
                >
                  Save wording
                </button>
                <button type="button" style={ghostBtn} onClick={() => (setEditing(false), setText(m.text))}>
                  Cancel
                </button>
              </>
            ) : (
              <>
                <button type="button" style={disabled(primaryBtn, busy)} disabled={busy} onClick={() => onDecide("APPROVE")}>
                  Approve
                </button>
                <button type="button" style={disabled(ghostBtn, busy)} disabled={busy} onClick={() => setEditing(true)}>
                  Edit
                </button>
                <button type="button" style={disabled(dangerBtn, busy)} disabled={busy} onClick={() => onDecide("REJECT")}>
                  Reject
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

export default function ChatTab({ workspaceId, leadId, onPickLead, onBookVisit, onChanged }: { workspaceId: string; leadId: string | null; onPickLead: (id: string | null) => void; onBookVisit: (leadId: string) => void; onChanged: () => void }) {
  const { addToast } = useNexusToast();
  const [leads, setLeads] = useState<LeadView[]>([]);
  const [detail, setDetail] = useState<LeadDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState("");
  const [consentTick, setConsentTick] = useState(false);
  const [whatsapp, setWhatsapp] = useState<{ url: string | null; text: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const loadLeads = useCallback(async (signal?: AbortSignal) => {
    try {
      const { leads } = await reaGet<{ leads: LeadView[] }>(workspaceId, "leads", {}, signal);
      if (signal?.aborted) return;
      setLeads(leads);
    } catch (err) {
      if (signal?.aborted) return;
      setError(errorText(err));
    }
  }, [workspaceId]);
  const loadDetail = useCallback(async (signal?: AbortSignal) => {
    if (!leadId) return setDetail(null);
    try {
      const detail = await reaGet<LeadDetail>(workspaceId, "lead", { id: leadId }, signal);
      if (signal?.aborted) return;
      setDetail(detail);
      setError(null);
    } catch (err) {
      if (signal?.aborted) return;
      setDetail(null);
      setError(errorText(err));
    }
  }, [workspaceId, leadId]);
  useEffect(() => {
    return startPageRequest(signal => void loadLeads(signal));
  }, [loadLeads]);
  const [previousLead, setPreviousLead] = useState(leadId);
  if (previousLead !== leadId) {
    setPreviousLead(leadId);
    setDetail(null);
    setWhatsapp(null);
    setNote(null);
    setConsentTick(false);
  }

  useEffect(() => {
    if (!leadId) return;
    return startPageRequest(signal => void loadDetail(signal));
  }, [leadId, loadDetail]);

  const run = async <T,>(body: Record<string, unknown>, after?: (res: T) => void) => {
    setBusy(true);
    try {
      const res = await reaPost<T>(workspaceId, body);
      after?.(res);
      await loadDetail();
      onChanged();
    } catch (err) {
      addToast({ type: "error", title: "Not done", description: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const lead = detail?.lead;
  const pending = detail?.messages.filter((m) => m.status === "PENDING") || [];
  const lastOut = [...(detail?.messages || [])].reverse().find((m) => m.direction === "OUT" && m.status === "APPROVED" && m.kind === "QUESTION");

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      <section style={card} aria-label="Pick a lead">
        <label style={label}>
          Lead
          <select style={input} value={leadId || ""} onChange={(e) => onPickLead(e.target.value || null)}>
            <option value="">Pick a lead...</option>
            {leads.map((l) => (
              <option key={l.id} value={l.id}>
                {l.isDemo ? "DEMO " : ""}
                {l.name}
                {l.band ? ` (${l.band} ${l.score})` : ""}
              </option>
            ))}
          </select>
        </label>
        <p style={{ ...hint, marginTop: "8px" }}>
          WhatsApp is in demo mode. NEXUS drafts each message and you approve, edit or reject it. NEXUS does not send anything: after you approve, use Open in WhatsApp and press send yourself.
        </p>
      </section>

      {error && <Notice tone="error">{error}</Notice>}

      {lead && detail && (
        <>
          <section style={card} aria-label="Lead details">
            <div style={{ ...row, justifyContent: "space-between" }}>
              <div style={row}>
                <h2 style={{ ...h2, margin: 0, fontSize: "17px" }}>{lead.name}</h2>
                {lead.isDemo && <DemoTag />}
                <BandTag band={lead.band} score={lead.score} />
                {lead.needsAnswer && <Tag color="#fbbf24">Needs your answer</Tag>}
              </div>
              <div style={row}>
                <button type="button" style={disabled(ghostBtn, busy || !(lead.band === "HOT" || lead.band === "WARM"))} disabled={busy || !(lead.band === "HOT" || lead.band === "WARM")} onClick={() => onBookVisit(lead.id)} title="Visits are for HOT and WARM leads">
                  Book a site visit
                </button>
              </div>
            </div>
            <p style={{ ...hint, marginTop: "6px" }}>
              {lead.sources.map((s) => SOURCE_LABEL[s]).join(", ")}
              {lead.phone ? ` · ${lead.phone}` : ""}
              {lead.email ? ` · ${lead.email}` : ""}
              {lead.sourceNote ? ` · ${lead.sourceNote}` : ""}
            </p>

            {lead.blocked && <div style={{ marginTop: "10px" }}><Notice tone="error">{lead.blocked}</Notice></div>}
            {lead.needsAnswer && (
              <div style={{ marginTop: "10px" }}>
                <Notice tone="warn">
                  The buyer asked about money rules or price, for example CPF, a loan, stamp duty, a grant or a discount. NEXUS does not answer these. Answer the buyer yourself, then{" "}
                  <button type="button" style={{ background: "none", border: 0, color: ACCENT, cursor: "pointer", padding: 0, textDecoration: "underline", fontSize: "12px" }} onClick={() => void run({ action: "updateLead", id: lead.id, patch: { needsAnswer: false } })}>
                    mark it as answered
                  </button>
                  .
                </Notice>
              </div>
            )}

            <div style={{ display: "grid", gap: "14px", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", marginTop: "14px" }}>
              <div>
                <h3 style={h2}>The 6 questions</h3>
                <ol style={{ margin: 0, paddingLeft: "18px", display: "grid", gap: "4px" }}>
                  {QUESTION_KEYS.map((k) => {
                    const value = factLine(lead, k);
                    return (
                      <li key={k} style={{ fontSize: "13px", color: value ? "#e2e8f0" : "#64748b" }}>
                        {QUESTION_LABEL[k]}: {value || (lead.nextQuestion === k ? "next to ask" : "not asked yet")}
                      </li>
                    );
                  })}
                </ol>
              </div>
              <div>
                <h3 style={h2}>Score</h3>
                {lead.breakdown ? (
                  <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "4px" }}>
                    {(["budget", "readiness", "payment"] as const).map((part) => (
                      <li key={part} style={{ fontSize: "13px", color: "#e2e8f0" }}>
                        {part === "budget" ? "Budget match" : part === "readiness" ? "Readiness" : "Payment"}: {lead.breakdown![part].points} of {lead.breakdown![part].max}
                        <span style={{ ...hint, display: "block" }}>{lead.breakdown![part].why}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p style={hint}>Scored once the buyer starts answering.</p>
                )}
                <p style={{ ...hint, marginTop: "6px" }}>Example rules to test. The owner can change them in Settings.</p>
              </div>
              <div>
                <h3 style={h2}>Your listings that fit</h3>
                {detail.matches.length === 0 ? (
                  <p style={hint}>None yet. Matches come only from your own listings.</p>
                ) : (
                  <ul style={{ margin: 0, paddingLeft: "18px", display: "grid", gap: "4px" }}>
                    {detail.matches.map((m) => (
                      <li key={m.listing.id} style={{ fontSize: "13px", color: "#e2e8f0" }}>
                        {m.listing.title}, {sgd(m.listing.priceSgd)}
                        <span style={{ ...hint, display: "block" }}>{m.why}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>

          <section style={card} aria-label="WhatsApp chat">
            <h2 style={h2}>Chat</h2>
            {detail.messages.length === 0 && <p style={hint}>No messages yet. Draft the first question below.</p>}
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "8px" }}>
              {detail.messages.map((m) => (
                <Bubble
                  key={`${m.id}:${m.text}`}
                  m={m}
                  busy={busy}
                  onDecide={(decision, text) =>
                    void run<{ message: MessageView; whatsappUrl: string | null }>({ action: "decide", messageId: m.id, decision, text }, (res) => {
                      if (decision === "APPROVE") setWhatsapp({ url: res.whatsappUrl, text: res.message.text });
                    })
                  }
                />
              ))}
            </ul>

            {whatsapp && (
              <div style={{ marginTop: "12px" }}>
                <Notice>
                  Approved. NEXUS has not sent it.{" "}
                  {whatsapp.url ? (
                    <a href={whatsapp.url} target="_blank" rel="noopener noreferrer" style={{ color: ACCENT }}>
                      Open in WhatsApp <ExternalLink size={12} style={{ verticalAlign: "-1px" }} />
                    </a>
                  ) : (
                    "This lead has no phone number, so there is no WhatsApp link. Copy the message and send it yourself."
                  )}
                </Notice>
              </div>
            )}
            {note && <div style={{ marginTop: "10px" }}><Notice>{note}</Notice></div>}

            {!lead.blocked && (
              <div style={{ display: "grid", gap: "10px", marginTop: "14px", borderTop: "1px solid rgba(255,255,255,0.06)", paddingTop: "12px" }}>
                {lead.needsConsentTick && (
                  <label style={{ ...hint, display: "flex", gap: "8px", alignItems: "flex-start", color: "#fbbf24" }}>
                    <input type="checkbox" checked={consentTick} onChange={(e) => setConsentTick(e.target.checked)} />
                    No consent is on record for this buyer. Tick to confirm: I have this buyer&apos;s consent to message them.
                  </label>
                )}
                <div style={row}>
                  <button
                    type="button"
                    style={disabled(primaryBtn, busy || pending.length > 0 || (lead.needsConsentTick && !consentTick))}
                    disabled={busy || pending.length > 0 || (lead.needsConsentTick && !consentTick)}
                    onClick={() =>
                      void run<{ message: MessageView | null }>({ action: "draft", leadId: lead.id, consentTick }, (res) => {
                        if (!res.message) setNote("All 6 questions are answered and the thank-you message is done. Nothing more to draft.");
                      })
                    }
                  >
                    {lead.nextQuestion ? `Draft question: ${QUESTION_LABEL[lead.nextQuestion]}` : "Draft the thank-you message"}
                  </button>
                  {lead.isDemo && (
                    <button type="button" style={disabled(ghostBtn, busy || !lastOut || !lead.nextQuestion)} disabled={busy || !lastOut || !lead.nextQuestion} onClick={() => void run({ action: "simulate", leadId: lead.id })} title="Makes up a buyer reply so you can test the flow">
                      Simulate buyer reply (DEMO)
                    </button>
                  )}
                </div>
                {pending.length > 0 && <p style={hint}>Approve, edit or reject the waiting message first.</p>}
                {lead.isDemo && pending.length === 0 && !lastOut && lead.nextQuestion && <p style={hint}>Approve a question first, then you can simulate the reply.</p>}
                <form
                  style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!reply.trim()) return;
                    void run<{ understood: string[]; optedOut: boolean }>({ action: "buyerSays", leadId: lead.id, text: reply }, (res) => {
                      setReply("");
                      setNote(res.understood.length ? res.understood.join(" ") : "Saved.");
                    });
                  }}
                >
                  <input style={{ ...input, flex: "1 1 240px", width: "auto" }} maxLength={1000} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Type or paste what the buyer said" aria-label="What the buyer said" />
                  <button type="submit" style={disabled(ghostBtn, busy || !reply.trim())} disabled={busy || !reply.trim()}>
                    Add buyer reply
                  </button>
                </form>
              </div>
            )}
          </section>

          <section style={card} aria-label="Timeline">
            <h2 style={h2}>What happened, step by step</h2>
            {detail.events.length === 0 && <p style={hint}>Nothing yet.</p>}
            <ol style={{ margin: 0, paddingLeft: "18px", display: "grid", gap: "8px" }}>
              {detail.events.map((e) => (
                <li key={e.id} style={{ fontSize: "13px", color: "#e2e8f0" }}>
                  {e.text}
                  <span style={{ ...hint, display: "block" }}>
                    {sgShort(e.createdAt)}
                    {e.systems.length ? ` · Updates: ${e.systems.map((s) => REA_SYSTEM_NAME[s]).join(", ")}` : ""}
                  </span>
                </li>
              ))}
            </ol>
          </section>

          <section style={card} aria-label="Lead settings">
            <h2 style={h2}>This lead</h2>
            <div style={{ display: "grid", gap: "12px", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
              <label style={label}>
                Language for messages
                <select style={input} value={lead.language} disabled={busy} onChange={(e) => void run({ action: "updateLead", id: lead.id, patch: { language: e.target.value } })}>
                  {LANGUAGES.map((l) => (
                    <option key={l} value={l}>
                      {LANGUAGE_LABEL[l]}
                    </option>
                  ))}
                </select>
              </label>
              <label style={label}>
                Consent to be contacted
                <select style={input} value={lead.consent} disabled={busy} onChange={(e) => void run({ action: "updateLead", id: lead.id, patch: { consent: e.target.value } })}>
                  <option value="YES">Yes</option>
                  <option value="NOT_RECORDED">Not recorded</option>
                  <option value="NO">No</option>
                </select>
              </label>
            </div>
            <div style={{ ...row, marginTop: "12px" }}>
              <label style={{ ...hint, display: "flex", gap: "6px", alignItems: "center" }}>
                <input type="checkbox" checked={lead.doNotContact} disabled={busy} onChange={(e) => void run({ action: "updateLead", id: lead.id, patch: { doNotContact: e.target.checked } })} />
                Do not contact
              </label>
              <label style={{ ...hint, display: "flex", gap: "6px", alignItems: "center" }}>
                <input type="checkbox" checked={lead.optedOut} disabled={busy} onChange={(e) => void run({ action: "updateLead", id: lead.id, patch: { optedOut: e.target.checked } })} />
                Opted out
              </label>
              <button
                type="button"
                style={disabled(dangerBtn, busy)}
                disabled={busy}
                onClick={() => {
                  if (!window.confirm(`Delete ${lead.name} and their chat, visits and follow-ups? This cannot be undone.`)) return;
                  void run({ action: "deleteLead", id: lead.id }, () => {
                    onPickLead(null);
                    void loadLeads();
                  });
                }}
              >
                Delete this lead
              </button>
            </div>
            <p style={{ ...hint, marginTop: "8px" }}>Do not contact, Opted out, or Consent set to No stop all drafting, approvals and follow-ups for this buyer, and reject any message that is waiting. Only the owner or an admin can undo them. If a buyer asks you to stop in any words, tick Opted out yourself: NEXUS only spots common phrases.</p>
          </section>
        </>
      )}
    </div>
  );
}
