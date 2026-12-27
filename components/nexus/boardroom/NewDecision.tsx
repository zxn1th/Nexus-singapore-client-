"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, ArrowRight, Landmark, Plus, X } from "lucide-react";
import { NexusButton } from "@/components/nexus/ui";
import {
  ADVICE_ONLY,
  AI_CALLS,
  CHAIR_QUESTIONS,
  FACT_IDS,
  LENSES,
  LENS_IDS,
  MAX_DECISION,
  MAX_FACT,
  MAX_OPTION,
  MIN_KNOWN_FACTS,
  QUICK_LENS_COUNT,
  detectTopics,
  knownFactCount,
  orderLenses,
  pickLenses,
  professionalNote,
  type BoardroomBrief,
  type BoardroomNumber,
  type CouncilMode,
  type FactId,
  type LensId,
} from "@/lib/nexus/boardroom/rules";
import NumbersTable from "./NumbersTable";
import { body, card, check, h2, h3, input, label, muted, pill, warn } from "./styles";

type Facts = BoardroomBrief["facts"];
const EMPTY_FACTS = Object.fromEntries(FACT_IDS.map((id) => [id, { value: "", unknown: false }])) as Facts;

export interface StartRequest extends BoardroomBrief {
  mode: CouncilMode;
  lenses?: LensId[];
}

function Warning({ text }: { text: string }) {
  return (
    <p style={warn}>
      <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: "2px" }} aria-hidden /> <span>{text}</span>
    </p>
  );
}

function FactField({ id, fact, onChange }: { id: FactId; fact: Facts[FactId]; onChange: (f: Facts[FactId]) => void }) {
  const q = CHAIR_QUESTIONS[id];
  return (
    <div style={{ marginTop: "14px" }}>
      <label htmlFor={`fact-${id}`} style={label}>
        {q.label}
      </label>
      <p style={{ ...muted, margin: "2px 0 6px" }}>{q.hint}</p>
      <input
        id={`fact-${id}`}
        style={{ ...input, opacity: fact.unknown ? 0.5 : 1 }}
        value={fact.value}
        maxLength={MAX_FACT}
        disabled={fact.unknown}
        placeholder={q.placeholder}
        onChange={(e) => onChange({ ...fact, value: e.target.value })}
      />
      <label style={{ ...check, marginTop: "6px" }}>
        <input type="checkbox" checked={fact.unknown} onChange={(e) => onChange({ ...fact, unknown: e.target.checked })} /> I don&apos;t know
      </label>
    </div>
  );
}

function OptionsField({ options, onChange }: { options: string[]; onChange: (o: string[]) => void }) {
  return (
    <div style={{ marginTop: "6px" }}>
      <span style={label}>What are your 2 or 3 options?</span>
      <p style={{ ...muted, margin: "2px 0 6px" }}>For example: raise prices, keep prices, or add a cheaper package.</p>
      <div style={{ display: "grid", gap: "8px" }}>
        {options.map((o, i) => (
          <div key={i} style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <span style={{ fontSize: "13px", fontWeight: 700, color: "#4ecdc4", width: "16px" }}>{String.fromCharCode(65 + i)}</span>
            <input
              aria-label={`Option ${String.fromCharCode(65 + i)}`}
              style={input}
              value={o}
              maxLength={MAX_OPTION}
              onChange={(e) => onChange(options.map((x, j) => (j === i ? e.target.value : x)))}
            />
            {options.length > 2 && (
              <NexusButton variant="ghost" size="sm" aria-label="Remove this option" icon={<X size={13} />} onClick={() => onChange(options.filter((_, j) => j !== i))} />
            )}
          </div>
        ))}
      </div>
      {options.length < 3 && (
        <NexusButton variant="ghost" size="sm" icon={<Plus size={13} />} onClick={() => onChange([...options, ""])} style={{ marginTop: "8px" }}>
          Add a third option
        </NexusButton>
      )}
    </div>
  );
}

function CouncilPicker({ mode, lenses, onMode, onLenses }: { mode: CouncilMode; lenses: LensId[]; onMode: (m: CouncilMode) => void; onLenses: (l: LensId[]) => void }) {
  const toggle = (id: LensId) => onLenses(orderLenses(lenses.includes(id) ? lenses.filter((l) => l !== id) : [...lenses, id]));
  return (
    <div>
      <div style={{ display: "grid", gap: "8px", marginTop: "8px" }}>
        <label style={check}>
          <input type="radio" name="mode" checked={mode === "QUICK"} onChange={() => onMode("QUICK")} />
          <span>
            <strong style={{ color: "#f8fafc" }}>Quick council</strong>: {QUICK_LENS_COUNT} lenses that fit your decision. About {AI_CALLS.QUICK} calls to your AI.
          </span>
        </label>
        <label style={check}>
          <input type="radio" name="mode" checked={mode === "FULL"} onChange={() => onMode("FULL")} />
          <span>
            <strong style={{ color: "#f8fafc" }}>Full council</strong>: all 7 lenses. About {AI_CALLS.FULL} calls to your AI, and longer answers.
          </span>
        </label>
      </div>
      {mode === "QUICK" && (
        <>
          <p style={muted}>Pick {QUICK_LENS_COUNT}. NEXUS picked these from your words; change them if you like.</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "8px" }}>
            {LENS_IDS.map((id) => (
              <button key={id} type="button" style={pill(lenses.includes(id))} aria-pressed={lenses.includes(id)} title={LENSES[id].asks} onClick={() => toggle(id)}>
                {LENSES[id].name}
              </button>
            ))}
          </div>
          {lenses.length !== QUICK_LENS_COUNT && <Warning text={`Pick exactly ${QUICK_LENS_COUNT} lenses (${lenses.length} picked).`} />}
        </>
      )}
    </div>
  );
}

/** Step 1 the decision, step 2 the Chair's facts and NEXUS numbers, step 3 the council. */
export default function NewDecision({
  workspaceId,
  numbers,
  aiConnected,
  busy,
  onCancel,
  onStart,
}: {
  workspaceId: string;
  numbers: BoardroomNumber[];
  aiConnected: boolean;
  busy: boolean;
  onCancel: () => void;
  onStart: (req: StartRequest) => void;
}) {
  const [step, setStep] = useState(1);
  const [decision, setDecision] = useState("");
  const [options, setOptions] = useState<string[]>(["", ""]);
  const [facts, setFacts] = useState<Facts>(EMPTY_FACTS);
  const [mode, setMode] = useState<CouncilMode>("QUICK");
  const [lenses, setLenses] = useState<LensId[] | null>(null);

  const allText = [decision, ...options, ...FACT_IDS.map((id) => facts[id].value)].join(" ");
  const note = professionalNote(detectTopics(allText));
  const suggested = useMemo(() => orderLenses(pickLenses(`${decision} ${options.join(" ")}`)), [decision, options]);
  const chosen = lenses ?? suggested;
  const filledOptions = options.map((o) => o.trim()).filter(Boolean);
  const thin = knownFactCount({ facts }) < MIN_KNOWN_FACTS;
  const canNext1 = decision.trim().length >= 5;
  const canNext2 = filledOptions.length >= 2;
  const canStart = aiConnected && !busy && (mode === "FULL" || chosen.length === QUICK_LENS_COUNT);

  const start = () =>
    onStart({ decision: decision.trim(), options: filledOptions, facts, mode, lenses: mode === "QUICK" ? chosen : undefined });

  return (
    <section style={card} aria-label="New Boardroom decision">
      <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
        <h2 style={h2}>
          <Landmark size={16} color="#4ecdc4" /> {step === 1 ? "Your decision" : step === 2 ? "The Chair needs a few facts" : "Choose your council"}
        </h2>
        <span style={{ ...muted, margin: 0 }}>Step {step} of 3</span>
      </div>

      {step === 1 && (
        <div>
          <label htmlFor="decision" style={{ ...label, marginTop: "8px" }}>
            What decision do you need to make?
          </label>
          <p style={{ ...muted, margin: "2px 0 6px" }}>One decision, in one or two lines.</p>
          <textarea
            id="decision"
            style={{ ...input, minHeight: "70px", resize: "vertical" }}
            value={decision}
            maxLength={MAX_DECISION}
            placeholder='e.g. "Should I raise my haircut price from S$18 to S$22 in January?"'
            onChange={(e) => setDecision(e.target.value)}
          />
        </div>
      )}

      {step === 2 && (
        <div>
          <p style={body}>Answer what you can. &quot;I don&apos;t know&quot; is a fine answer: the council will say what to find out.</p>
          <OptionsField options={options} onChange={setOptions} />
          {FACT_IDS.map((id) => (
            <FactField key={id} id={id} fact={facts[id]} onChange={(f) => setFacts({ ...facts, [id]: f })} />
          ))}
          {thin && <Warning text="Most key facts are unknown. That is allowed, but the verdict will likely be: collect evidence first." />}
          <h3 style={h3}>Your numbers from NEXUS</h3>
          <p style={{ ...muted, marginTop: 0 }}>The council uses these. &quot;Unknown&quot; means NEXUS doesn&apos;t have it; it is never guessed.</p>
          <NumbersTable numbers={numbers} />
        </div>
      )}

      {step === 3 && (
        <div>
          <CouncilPicker mode={mode} lenses={chosen} onMode={setMode} onLenses={setLenses} />
          <p style={muted}>Your decision, your answers and the NEXUS numbers are sent to your own AI to run the council. {ADVICE_ONLY}</p>
          {!aiConnected && (
            <p style={warn}>
              <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: "2px" }} aria-hidden />
              <span>
                NEXUS needs your AI connection to run the council. Set one up in{" "}
                <Link href={`/app/w/${workspaceId}/ai`} style={{ color: "#4ecdc4" }}>
                  AI Setup
                </Link>
                .
              </span>
            </p>
          )}
        </div>
      )}

      {note && <Warning text={note} />}

      <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end", flexWrap: "wrap", marginTop: "18px" }}>
        <NexusButton variant="ghost" size="sm" onClick={onCancel} disabled={busy}>
          Cancel
        </NexusButton>
        {step > 1 && (
          <NexusButton variant="ghost" size="sm" icon={<ArrowLeft size={13} />} onClick={() => setStep(step - 1)} disabled={busy}>
            Back
          </NexusButton>
        )}
        {step < 3 ? (
          <NexusButton variant="primary" size="sm" icon={<ArrowRight size={13} />} disabled={step === 1 ? !canNext1 : !canNext2} onClick={() => setStep(step + 1)}>
            Next
          </NexusButton>
        ) : (
          <NexusButton variant="primary" size="sm" icon={<Landmark size={13} />} loading={busy} disabled={!canStart} onClick={start}>
            Start the council
          </NexusButton>
        )}
      </div>
      {busy && (
        <p style={muted} role="status">
          The council is meeting: opening positions, then rebuttals, then a verdict. This uses about {AI_CALLS[mode]} calls to your AI and can take a minute or two. Keep this window open.
        </p>
      )}
    </section>
  );
}
