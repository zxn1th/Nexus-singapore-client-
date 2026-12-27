"use client";

import { useState } from "react";
import { AlertTriangle, ArrowLeft, CalendarCheck, Landmark, Trash2 } from "lucide-react";
import { NexusButton, NexusConfirmDialog } from "@/components/nexus/ui";
import {
  ADVICE_ONLY,
  CHAIR_QUESTIONS,
  COLLECT_EVIDENCE,
  FACT_IDS,
  LENSES,
  MAX_OUTCOME_NOTE,
  OPINION_LABEL,
  OPTION_LETTERS,
  OUTCOMES,
  OUTCOME_LABELS,
  SCORE_KEYS,
  SCORE_LABELS,
  factText,
  shortDate,
  type CouncilRound,
  type Outcome,
  type Verdict,
} from "@/lib/nexus/boardroom/rules";
import type { BoardroomSessionView } from "@/lib/nexus/boardroom/store";
import NumbersTable from "./NumbersTable";
import { badge, body, card, check, h2, h3, input, muted, row, warn } from "./styles";

function optionText(s: BoardroomSessionView, letter: string): string {
  const i = (OPTION_LETTERS as readonly string[]).indexOf(letter);
  return i >= 0 && s.brief.options[i] ? s.brief.options[i] : letter;
}

function Rounds({ rounds }: { rounds: CouncilRound[] }) {
  return (
    <>
      {rounds.map((r) => (
        <div key={r.round}>
          <h3 style={h3}>
            Round {r.round}: {r.title}
          </h3>
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {r.round === 1
              ? r.entries.map((e) => (
                  <li key={e.lens} style={row}>
                    <strong style={{ color: "#4ecdc4", fontSize: "13px" }}>{LENSES[e.lens].name}</strong>
                    <span style={{ ...muted, marginLeft: "8px" }}>{e.favours === "none" ? "favours no option yet" : `favours option ${e.favours}`}</span>
                    <p style={body}>{e.position}</p>
                  </li>
                ))
              : r.entries.map((e) => (
                  <li key={e.lens} style={row}>
                    <strong style={{ color: "#4ecdc4", fontSize: "13px" }}>{LENSES[e.lens].name}</strong>
                    {e.replyTo && <span style={{ ...muted, marginLeft: "8px" }}>answers {LENSES[e.replyTo].name}</span>}
                    <p style={body}>{e.point}</p>
                  </li>
                ))}
          </ul>
        </div>
      ))}
    </>
  );
}

function ScoreTable({ s, v }: { s: BoardroomSessionView; v: Verdict }) {
  const cell = { padding: "6px 8px", borderTop: "1px solid rgba(255,255,255,0.06)", fontSize: "13px", color: "#e2e8f0", textAlign: "center" as const };
  return (
    // The table keeps its columns readable and scrolls inside this box on a phone, never the page.
    <div style={{ overflowX: "auto", maxWidth: "100%" }} role="region" aria-label="Scores for each option" tabIndex={0}>
      <table style={{ width: "100%", borderCollapse: "collapse", minWidth: "420px" }}>
        <caption style={{ ...muted, textAlign: "left", captionSide: "top", margin: "0 0 6px" }}>
          Scores 1 (bad) to 5 (good). {OPINION_LABEL}.
        </caption>
        <thead>
          <tr>
            <th style={{ ...cell, textAlign: "left", color: "#94a3b8", fontWeight: 600 }}>Option</th>
            {SCORE_KEYS.map((k) => (
              <th key={k} style={{ ...cell, color: "#94a3b8", fontWeight: 600 }}>
                {SCORE_LABELS[k]}
              </th>
            ))}
            <th style={{ ...cell, color: "#94a3b8", fontWeight: 600 }}>Total (of 20)</th>
          </tr>
        </thead>
        <tbody>
          {v.scores.map((sc) => (
            <tr key={sc.option} style={v.recommendation === sc.option ? { background: "rgba(78, 205, 196, 0.08)" } : undefined}>
              <td style={{ ...cell, textAlign: "left" }}>
                <strong>{sc.option}.</strong> {optionText(s, sc.option)}
              </td>
              {SCORE_KEYS.map((k) => (
                <td key={k} style={cell}>
                  {sc[k]}
                </td>
              ))}
              <td style={{ ...cell, fontWeight: 700 }}>{sc.total}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function VerdictBlock({ s, v }: { s: BoardroomSessionView; v: Verdict }) {
  const collect = v.recommendation === COLLECT_EVIDENCE;
  return (
    <div>
      <h3 style={h3}>Verdict</h3>
      <div style={{ padding: "12px 14px", borderRadius: "10px", background: "rgba(78, 205, 196, 0.08)", border: "1px solid rgba(78, 205, 196, 0.25)" }}>
        <div style={{ fontSize: "11px", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "#4ecdc4" }}>Recommended</div>
        <p style={{ margin: "4px 0 0", fontSize: "14px", color: "#f8fafc", fontWeight: 600 }}>
          {collect ? "Collect evidence first" : `Option ${v.recommendation}: ${optionText(s, v.recommendation)}`}
        </p>
        {!collect && <p style={muted}>NEXUS always recommends the option with the highest total score.</p>}
        {v.tieNote && <p style={muted}>{v.tieNote}</p>}
        <p style={body}>{v.why}</p>
        {v.aiLeaned && (
          <p style={muted}>
            The council&apos;s own words leaned to option {v.aiLeaned}, so the reason above and the 7-day test may be about that option. Check them against option {v.recommendation}.
          </p>
        )}
        {v.evidenceThin && <p style={muted}>Most key facts were unknown, so the council will not pick an option yet.</p>}
      </div>
      <div style={{ marginTop: "12px" }}>
        <ScoreTable s={s} v={v} />
      </div>
      {v.disagreements.length > 0 && (
        <>
          <h3 style={h3}>Where the lenses disagree</h3>
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {v.disagreements.map((d, i) => (
              <li key={i} style={row}>
                {d.lenses.length > 0 && <strong style={{ color: "#4ecdc4", fontSize: "13px" }}>{d.lenses.map((l) => LENSES[l].name).join(" and ")}: </strong>}
                <span style={{ fontSize: "13px", color: "#e2e8f0" }}>{d.about}</span>
                <p style={muted}>What would settle it: {d.settledBy}</p>
              </li>
            ))}
          </ul>
        </>
      )}
      <h3 style={h3}>Your 7-day test</h3>
      <dl style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "6px 14px", margin: 0, fontSize: "13px" }}>
        <dt style={{ color: "#94a3b8" }}>Do this</dt>
        <dd style={{ margin: 0, color: "#e2e8f0" }}>{v.test.action}</dd>
        <dt style={{ color: "#94a3b8" }}>Who</dt>
        <dd style={{ margin: 0, color: "#e2e8f0" }}>{v.test.owner}</dd>
        <dt style={{ color: "#94a3b8" }}>Watch this number</dt>
        <dd style={{ margin: 0, color: "#e2e8f0" }}>{v.test.metric}</dd>
        <dt style={{ color: "#94a3b8" }}>Spend no more than</dt>
        <dd style={{ margin: 0, color: "#e2e8f0" }}>{v.test.moneyLimit}</dd>
        <dt style={{ color: "#94a3b8" }}>Review on</dt>
        <dd style={{ margin: 0, color: "#e2e8f0" }}>{shortDate(v.test.reviewOn)} (it shows in your Today brief that morning)</dd>
      </dl>
    </div>
  );
}

/** Keep, change or stop, and what really happened. */
export function ReviewForm({ session, onSaved, busy }: { session: BoardroomSessionView; busy: boolean; onSaved: (outcome: Outcome, note: string) => void }) {
  const [outcome, setOutcome] = useState<Outcome | null>(session.outcome);
  const [note, setNote] = useState(session.outcomeNote || "");
  return (
    <div>
      <p style={body}>How did the 7-day test go? Record it in your own words. NEXUS only saves it here.</p>
      <div style={{ display: "flex", gap: "16px", flexWrap: "wrap", marginTop: "8px" }} role="radiogroup" aria-label="Keep, change or stop">
        {OUTCOMES.map((o) => (
          <label key={o} style={check}>
            <input type="radio" name={`outcome-${session.id}`} checked={outcome === o} onChange={() => setOutcome(o)} /> {OUTCOME_LABELS[o]}
          </label>
        ))}
      </div>
      <label htmlFor={`note-${session.id}`} style={{ ...muted, display: "block" }}>
        What actually happened?
      </label>
      <textarea
        id={`note-${session.id}`}
        style={{ ...input, minHeight: "60px", marginTop: "4px", resize: "vertical" }}
        value={note}
        maxLength={MAX_OUTCOME_NOTE}
        placeholder="e.g. 6 bookings at the new price, 1 customer complained"
        onChange={(e) => setNote(e.target.value)}
      />
      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "8px" }}>
        <NexusButton variant="primary" size="sm" icon={<CalendarCheck size={13} />} disabled={!outcome} loading={busy} onClick={() => outcome && onSaved(outcome, note)}>
          Save the result
        </NexusButton>
      </div>
    </div>
  );
}

export default function SessionView({
  session: s,
  busy,
  onBack,
  onDelete,
  onReview,
}: {
  session: BoardroomSessionView;
  busy: boolean;
  onBack: () => void;
  onDelete: () => void;
  onReview: (outcome: Outcome, note: string) => void;
}) {
  const [confirm, setConfirm] = useState(false);
  return (
    <section style={card} aria-label="Boardroom session">
      <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
        <NexusButton variant="ghost" size="sm" icon={<ArrowLeft size={13} />} onClick={onBack}>
          All sessions
        </NexusButton>
        <NexusButton variant="ghost" size="sm" icon={<Trash2 size={13} />} onClick={() => setConfirm(true)} disabled={busy}>
          Delete
        </NexusButton>
      </div>
      <h2 style={{ ...h2, marginTop: "10px", overflowWrap: "anywhere" }}>
        <Landmark size={16} color="#4ecdc4" /> {s.decision}
      </h2>
      <p style={{ ...muted, marginTop: 0 }}>
        {shortDate(s.createdOn)} · {s.mode === "FULL" ? "Full council" : "Quick council"}: {s.lenses.map((l) => LENSES[l].name).join(", ")} · {s.aiCalls} AI call{s.aiCalls === 1 ? "" : "s"}
      </p>
      {s.professionalNote && (
        <p style={warn}>
          <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: "2px" }} aria-hidden /> <span>{s.professionalNote}</span>
        </p>
      )}

      <h3 style={h3}>The brief</h3>
      <ul style={{ margin: 0, paddingLeft: "18px", display: "grid", gap: "4px", fontSize: "13px", color: "#cbd5e1" }}>
        {s.brief.options.map((o, i) => (
          <li key={i}>
            Option {OPTION_LETTERS[i]}: {o}
          </li>
        ))}
        {FACT_IDS.map((id) => (
          <li key={id}>
            {CHAIR_QUESTIONS[id].label} <span style={{ color: factText(s.brief.facts?.[id]) === "unknown" ? "#fbbf24" : "#e2e8f0" }}>{factText(s.brief.facts?.[id])}</span>
          </li>
        ))}
      </ul>
      <h3 style={h3}>NEXUS numbers the council used</h3>
      <NumbersTable numbers={s.numbers} />

      <Rounds rounds={s.rounds} />
      {s.status === "FAILED" && <p style={{ ...warn, color: "#f87171" }}>The council did not finish: {s.errorMessage || "Try again."}</p>}
      {s.status === "RUNNING" && <p style={muted}>The council is still meeting. Refresh in a minute.</p>}
      {s.verdict && <VerdictBlock s={s} v={s.verdict} />}

      {s.status === "DONE" && s.reviewOn && (
        <>
          <h3 style={h3}>
            Test result {s.outcome && <span style={badge("#4ecdc4")}>{OUTCOME_LABELS[s.outcome]}</span>}
          </h3>
          <ReviewForm key={`${s.id}-${s.outcomeAt || ""}`} session={s} busy={busy} onSaved={onReview} />
        </>
      )}
      <p style={{ ...muted, marginTop: "16px" }}>{ADVICE_ONLY}</p>

      <NexusConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          onDelete();
        }}
        title="Delete this session?"
        description="It is removed from this PC. This can't be undone."
        confirmText="Delete"
        variant="danger"
      />
    </section>
  );
}
