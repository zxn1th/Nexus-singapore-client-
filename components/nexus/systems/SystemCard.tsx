"use client";
import { featureAvailable } from "@/lib/nexus/product-profile";

import { forwardRef, useState } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Handshake,
  Laptop,
  ListChecks,
  Megaphone,
  Pencil,
  Plus,
  Scale,
  Sparkles,
  Trash2,
  Users,
  Wallet,
  Wrench,
} from "lucide-react";
import { NexusButton } from "@/components/nexus/ui";
import {
  MAX_LINKS,
  MAX_ROUTINE,
  PDPA_LEARN_MORE,
  SYSTEMS,
  tryItHref,
  type SystemKey,
  type SystemText,
} from "@/lib/nexus/systems/rules";
import type { SystemCardView } from "@/lib/nexus/systems/service";
import NumberTile from "./NumberTile";
import s from "./systems.module.css";

const ICONS = { Megaphone, Handshake, Wrench, ListChecks, Wallet, Users, Laptop, Scale } as const;
const NAMES = Object.fromEntries(SYSTEMS.map((x) => [x.key, x.name])) as Record<SystemKey, string>;

export interface SystemCardProps {
  workspaceId: string;
  sys: SystemCardView;
  open: boolean;
  canEdit: boolean;
  pdpa?: Array<{ id: string; text: string; done: boolean }>;
  onToggle: () => void;
  onJump: (key: SystemKey) => void;
  onTick: (itemId: string, list: "week" | "pdpa", done: boolean) => void;
  onSave: (text: SystemText) => Promise<boolean>;
  onRevert: () => Promise<boolean>;
  onRetry: () => void;
}

function LinkList({ links, empty, onJump }: { links: SystemText["inputs"]; empty: string; onJump: (k: SystemKey) => void }) {
  if (links.length === 0) return <p className={s.chip}>{empty}</p>;
  return (
    <div>
      {links.map((l, i) => (
        <p className={s.chip} key={`${l.system}-${i}`}>
          <button type="button" className={s.chipBtn} onClick={() => onJump(l.system)}>
            {NAMES[l.system]}
          </button>
          <span>{l.text}</span>
        </p>
      ))}
    </div>
  );
}

let nextId = 0;
function newItemId(prefix: string, used: Set<string>): string {
  for (let n = 1; n < 100; n += 1) {
    const id = `${prefix}${n}`;
    if (!used.has(id)) return id;
  }
  nextId += 1;
  return `${prefix}x${nextId}`;
}

function EditForm({ sys, onCancel, onSave, onRevert }: { sys: SystemCardView; onCancel: () => void; onSave: (t: SystemText) => Promise<boolean>; onRevert: () => Promise<boolean> }) {
  const [text, setText] = useState<SystemText>(() => JSON.parse(JSON.stringify(sys.text)));
  const [busy, setBusy] = useState(false);
  const [confirmRevert, setConfirmRevert] = useState(false);
  const prefix = sys.text.routine[0]?.id.replace(/\d+$/, "") || SYSTEMS.find((x) => x.key === sys.key)?.defaults.routine[0]?.id.replace(/\d+$/, "") || sys.key[0];
  const set = (patch: Partial<SystemText>) => setText((t) => ({ ...t, ...patch }));
  const others = SYSTEMS.filter((x) => x.key !== sys.key);

  const linkRows = (field: "inputs" | "outputs", label: string) => (
    <div>
      <div className={s.label}>{label}</div>
      {text[field].map((l, i) => (
        <div className={s.formRow} key={i}>
          <select
            className={s.select}
            aria-label={`${label}, part ${i + 1}`}
            value={l.system}
            onChange={(e) => set({ [field]: text[field].map((x, j) => (j === i ? { ...x, system: e.target.value as SystemKey } : x)) })}
          >
            {others.map((o) => (
              <option key={o.key} value={o.key}>
                {o.name}
              </option>
            ))}
          </select>
          <input className={s.input} aria-label={`${label}, what`} value={l.text} maxLength={60} onChange={(e) => set({ [field]: text[field].map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} />
          <NexusButton variant="ghost" size="sm" icon={<Trash2 size={13} />} onClick={() => set({ [field]: text[field].filter((_, j) => j !== i) })}>
            Remove
          </NexusButton>
        </div>
      ))}
      {text[field].length < MAX_LINKS && (
        <NexusButton variant="ghost" size="sm" icon={<Plus size={13} />} onClick={() => set({ [field]: [...text[field], { system: others[0].key, text: "" }] })}>
          Add
        </NexusButton>
      )}
    </div>
  );

  const move = (i: number, d: -1 | 1) => {
    const r = [...text.routine];
    const j = i + d;
    if (j < 0 || j >= r.length) return;
    [r[i], r[j]] = [r[j], r[i]];
    set({ routine: r });
  };

  const save = async () => {
    setBusy(true);
    const ok = await onSave({ ...text, inputs: text.inputs.filter((l) => l.text.trim()), outputs: text.outputs.filter((l) => l.text.trim()) });
    setBusy(false);
    if (ok) onCancel();
  };

  return (
    <div>
      <div className={s.label}>What it&apos;s for</div>
      <input className={s.input} aria-label="What it's for" value={text.purpose} maxLength={120} onChange={(e) => set({ purpose: e.target.value })} />
      {!sys.support && linkRows("inputs", "What it gets, and from which part")}
      {!sys.support && linkRows("outputs", "What it hands on, and to which part")}
      <div className={s.label}>Who looks after it</div>
      <input className={s.input} aria-label="Who looks after it" value={text.ownerRole} maxLength={60} onChange={(e) => set({ ownerRole: e.target.value })} />
      <div className={s.label}>Weekly checklist</div>
      {text.routine.map((item, i) => (
        <div className={s.formRow} key={item.id}>
          <input className={s.input} aria-label={`Checklist item ${i + 1}`} value={item.text} maxLength={80} onChange={(e) => set({ routine: text.routine.map((x) => (x.id === item.id ? { ...x, text: e.target.value } : x)) })} />
          <NexusButton variant="ghost" size="sm" icon={<ArrowUp size={13} />} disabled={i === 0} onClick={() => move(i, -1)}>
            Move up
          </NexusButton>
          <NexusButton variant="ghost" size="sm" icon={<ArrowDown size={13} />} disabled={i === text.routine.length - 1} onClick={() => move(i, 1)}>
            Move down
          </NexusButton>
          <NexusButton variant="ghost" size="sm" icon={<Trash2 size={13} />} onClick={() => set({ routine: text.routine.filter((x) => x.id !== item.id) })}>
            Remove
          </NexusButton>
        </div>
      ))}
      {text.routine.length < MAX_ROUTINE && (
        <NexusButton
          variant="ghost"
          size="sm"
          icon={<Plus size={13} />}
          onClick={() => set({ routine: [...text.routine, { id: newItemId(prefix, new Set(text.routine.map((x) => x.id))), text: "" }] })}
        >
          Add an item
        </NexusButton>
      )}
      <div className={s.actions}>
        <NexusButton variant="primary" size="sm" loading={busy} onClick={() => void save()}>
          Save
        </NexusButton>
        <NexusButton variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </NexusButton>
        {!confirmRevert ? (
          <NexusButton variant="text" size="sm" className={s.actionsRight} onClick={() => setConfirmRevert(true)}>
            Go back to NEXUS&apos;s draft
          </NexusButton>
        ) : (
          <span className={s.actionsRight} role="alertdialog" aria-label="Go back to NEXUS's draft?" style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            <span className={s.small}>Go back to NEXUS&apos;s draft? Your changes to this part will be lost.</span>
            <NexusButton
              variant="danger"
              size="sm"
              onClick={async () => {
                if (await onRevert()) onCancel();
                setConfirmRevert(false);
              }}
            >
              Go back
            </NexusButton>
            <NexusButton variant="ghost" size="sm" onClick={() => setConfirmRevert(false)}>
              Keep my changes
            </NexusButton>
          </span>
        )}
      </div>
    </div>
  );
}

const SystemCard = forwardRef<HTMLButtonElement, SystemCardProps>(function SystemCard({ workspaceId, sys, open, canEdit, pdpa, onToggle, onJump, onTick, onSave, onRevert, onRetry }, buttonRef) {
  const [editing, setEditing] = useState(false);
  const Icon = ICONS[sys.icon as keyof typeof ICONS] || Sparkles;
  const total = sys.text.routine.length;
  const allDone = total > 0 && sys.routineDone === total;
  const bodyId = `system-body-${sys.key}`;
  const [primary, ...rest] = sys.tryIts;

  const tryButton = (t: SystemCardView["tryIts"][number], isPrimary: boolean) => (
    <span key={t.id} style={{ display: "contents" }}>
      <Link
        href={tryItHref(workspaceId, t)}
        className={`nexus-btn ${isPrimary ? "nexus-btn-primary" : "nexus-btn-ghost"} nexus-btn-sm ${s.btnLink}`}
        title={t.kind === "ask" ? t.starter : undefined}
      >
        <span className="nexus-btn-content">{t.label}</span>
      </Link>
    </span>
  );
  const missing = sys.tryIts.filter((t) => t.missing);

  return (
    <article className={s.sysCard} id={`system-${sys.key}`}>
      <h3 style={{ margin: 0 }}>
      <button type="button" ref={buttonRef} className={s.sysHeadBtn} aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
        <Icon size={18} color="#4ecdc4" aria-hidden="true" style={{ flexShrink: 0, marginTop: "2px" }} />
        <span style={{ minWidth: 0, flex: 1 }}>
          <span className={s.sysTitle}>
            {sys.name}{" "}
            <span className={s.nodeSub} style={{ fontSize: "13px", display: "inline" }}>
              {sys.plain}
            </span>
            {sys.startHere && <span className={s.pillStart}>Start here</span>}
          </span>
          <span className={s.sysPurpose} style={{ display: "block", fontWeight: 400 }}>{sys.text.purpose}</span>
        </span>
        <span className={s.sysRight}>
          <span className={s.doneText} aria-live="polite" style={allDone ? { color: "#34d399", display: "inline-flex", gap: "4px", alignItems: "center" } : undefined}>
            {allDone ? (
              <>
                <CheckCircle2 size={13} aria-hidden="true" /> All done this week
              </>
            ) : (
              `${sys.routineDone} of ${total} done`
            )}
          </span>
          {sys.needsYou && <span className={s.pillNeeds}>Needs you</span>}
          {open ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
        </span>
      </button>
      </h3>

      {open && (
        <div className={s.body} id={bodyId}>
          {editing ? (
            <EditForm sys={sys} onCancel={() => setEditing(false)} onSave={onSave} onRevert={onRevert} />
          ) : (
            <>
              <div className={s.threeCol}>
                <div>
                  <div className={s.label}>Gets from</div>
                  <LinkList links={sys.text.inputs} empty={sys.support ? "Supports every part" : "Nothing listed"} onJump={onJump} />
                </div>
                <div>
                  <div className={s.label}>Hands to</div>
                  <LinkList links={sys.text.outputs} empty={sys.support ? "Supports every part" : "Nothing listed"} onJump={onJump} />
                </div>
                <div>
                  <div className={s.label}>Who looks after it</div>
                  <p className={s.chip}>{sys.text.ownerRole}</p>
                </div>
              </div>

              <div className={s.twoCol}>
                <div>
                  <div className={s.label}>This week</div>
                  {total === 0 ? (
                    <p className={s.small}>No checklist items. Add one so this part shows up in your Monday brief.</p>
                  ) : (
                    sys.text.routine.map((item) => (
                      <label className={s.check} key={item.id}>
                        <input type="checkbox" checked={sys.checked.includes(item.id)} onChange={(e) => onTick(item.id, "week", e.target.checked)} />
                        <span>{item.text}</span>
                      </label>
                    ))
                  )}
                  {canEdit && (
                    <NexusButton variant="ghost" size="sm" icon={<Plus size={13} />} onClick={() => setEditing(true)}>
                      Add an item
                    </NexusButton>
                  )}
                </div>
                <div>
                  <div className={s.label}>Numbers</div>
                  <div className={s.tiles}>
                    {sys.kpis.map((k) => (
                      <NumberTile key={k.id} kpi={k} workspaceId={workspaceId} onRetry={onRetry} />
                    ))}
                  </div>
                  <p className={s.small} style={{ marginTop: "8px" }}>
                    Counts only work done in NEXUS.
                  </p>
                </div>
              </div>

              {pdpa && (
                <div style={{ borderTop: "1px solid rgba(255,255,255,0.06)", marginTop: "14px" }}>
                  <div className={s.label}>PDPA starter list (tick once)</div>
                  {pdpa.map((item) => (
                    <label className={s.check} key={item.id}>
                      <input type="checkbox" checked={item.done} onChange={(e) => onTick(item.id, "pdpa", e.target.checked)} />
                      <span>{item.text}</span>
                    </label>
                  ))}
                  <p className={s.small}>
                    {PDPA_LEARN_MORE.replace(/pdpc\.gov\.sg$/, "")}
                    <a className={s.link} href="https://www.pdpc.gov.sg" target="_blank" rel="noreferrer noopener">
                      pdpc.gov.sg
                    </a>
                    .
                  </p>
                </div>
              )}

              {featureAvailable("real-estate") && sys.fromRealEstate.length > 0 && (
                <div style={{ borderTop: "1px solid rgba(255,255,255,0.06)", marginTop: "14px" }}>
                  <div className={s.label}>Real Estate Automator</div>
                  <ul style={{ margin: "6px 0 0", paddingLeft: "18px" }}>
                    {sys.fromRealEstate.map((line) => (
                      <li key={line} className={s.small} style={{ marginBottom: "3px" }}>
                        {line}
                      </li>
                    ))}
                  </ul>
                  <Link className={s.link} href={`/app/w/${workspaceId}/real-estate`}>
                    Open Real Estate Automator
                  </Link>
                </div>
              )}

              {featureAvailable("product-finder") && sys.fromFinder.length > 0 && (
                <div style={{ borderTop: "1px solid rgba(255,255,255,0.06)", marginTop: "14px" }}>
                  <div className={s.label}>From Product Finder</div>
                  {sys.fromFinder.map((h) => (
                    <div key={h.productId} style={{ marginBottom: "10px" }}>
                      <Link className={s.link} href={`/app/w/${workspaceId}/product-finder/${h.productId}`}>
                        {h.title}
                      </Link>
                      <ul style={{ margin: "6px 0 0", paddingLeft: "18px" }}>
                        {h.items.map((item, i) => (
                          <li key={i} className={s.small} style={{ marginBottom: "3px" }}>
                            <strong>{item.label}:</strong> {item.text}
                            {item.basis && item.basis !== "observed" ? ` (${item.basis === "estimate" ? "estimate" : item.basis === "not_checked" ? "not checked" : "search result only"})` : item.basis === "observed" ? " (source)" : ""}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}

              <div className={s.actions}>
                {primary && tryButton(primary, true)}
                {rest.map((t) => tryButton(t, false))}
                {canEdit && (
                  <NexusButton variant="ghost" size="sm" icon={<Pencil size={13} />} className={s.actionsRight} onClick={() => setEditing(true)}>
                    Edit this system
                  </NexusButton>
                )}
              </div>
              {missing.length > 0 && (
                <p className={s.warn}>
                  {[...new Set(missing.map((t) => t.agentName))].join(" and ")} isn&apos;t in your workforce yet. Add it from the Agent Catalogue.{" "}
                  <Link className={s.link} href={`/app/w/${workspaceId}/workforce/catalogue`}>
                    Open Agent Catalogue
                  </Link>
                </p>
              )}
              <p className={s.footer}>{sys.footer}</p>
            </>
          )}
        </div>
      )}
    </article>
  );
});

export default SystemCard;
