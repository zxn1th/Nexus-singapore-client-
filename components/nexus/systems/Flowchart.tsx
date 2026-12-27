"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, CornerUpLeft } from "lucide-react";
import {
  FLOW_CAPTIONS,
  FLOW_CAPTION_DEFAULT,
  FLOW_EDGES,
  FLOW_TEXT,
  MAIN_FLOW,
  SUPPORT_SYSTEMS,
  type SystemKey,
} from "@/lib/nexus/systems/rules";
import type { SystemCardView } from "@/lib/nexus/systems/service";
import s from "./systems.module.css";

/**
 * "How your business flows": HTML buttons in a grid, one SVG behind them for the arrows. The SVG is
 * drawn in real pixels from the buttons' positions, so arrowheads never stretch. Under 760 px the
 * chart becomes a vertical list (no SVG). The arrows are aria-hidden; the flow is also written out.
 */

interface Props {
  systems: SystemCardView[];
  /** Greyed out, no numbers (before setup). */
  preview?: boolean;
  onOpen?: (key: SystemKey) => void;
}

const SUPPORT_SUB: Record<string, string> = { hr: "your people", it: "computers and apps", legal: "rules and contracts" };

function accessibleName(sys: SystemCardView): string {
  const parts = [sys.name + "."];
  if (sys.startHere) parts.push("Start here.");
  if (sys.needsYou) parts.push("Needs you.");
  parts.push(`${sys.routineDone} of ${sys.text.routine.length} checklist items done this week.`);
  parts.push(`Opens the ${sys.name} card.`);
  return parts.join(" ");
}

interface Geo {
  w: number;
  h: number;
  nodes: Record<string, { x: number; y: number; w: number; h: number }>;
}

export default function Flowchart({ systems, preview, onOpen }: Props) {
  const [focus, setFocus] = useState<SystemKey | null>(null);
  const [hover, setHover] = useState<SystemKey | null>(null);
  const [geo, setGeo] = useState<Geo | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const nodeRefs = useRef<Partial<Record<SystemKey, HTMLButtonElement | null>>>({});
  const byKey = new Map(systems.map((x) => [x.key, x]));
  const active = hover || focus;

  const measure = useCallback(() => {
    const box = boxRef.current;
    if (!box) return;
    const b = box.getBoundingClientRect();
    if (b.width === 0) return setGeo(null);
    const nodes: Geo["nodes"] = {};
    for (const key of MAIN_FLOW) {
      const el = nodeRefs.current[key];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      nodes[key] = { x: r.left - b.left, y: r.top - b.top, w: r.width, h: r.height };
    }
    setGeo({ w: b.width, h: b.height, nodes });
  }, []);

  useLayoutEffect(() => {
    measure();
    const box = boxRef.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(box);
    return () => ro.disconnect();
  }, [measure, systems.length]);

  const click = (key: SystemKey) => {
    if (preview) return;
    setFocus((f) => (f === key ? null : key));
    if (focus !== key) onOpen?.(key);
  };

  const touches = (key: SystemKey, e: (typeof FLOW_EDGES)[number]) => e.from === key || e.to === key;
  const edgeStyle = (e: (typeof FLOW_EDGES)[number]) => {
    if (!active) return { stroke: "rgba(148,163,184,0.45)", opacity: 1 };
    if (SUPPORT_SYSTEMS.includes(active)) return { stroke: "rgba(148,163,184,0.45)", opacity: 1 };
    return touches(active, e) ? { stroke: "#4ecdc4", opacity: 1 } : { stroke: "rgba(148,163,184,0.45)", opacity: 0.25 };
  };

  const node = (key: SystemKey, extraClass = "", withSub = false) => {
    const sys = byKey.get(key);
    if (!sys) return null;
    const supportFaint = active && SUPPORT_SYSTEMS.includes(active) && MAIN_FLOW.includes(key);
    const cls = [s.node, sys.startHere ? s.nodeStart : "", active === key ? s.nodeActive : "", supportFaint ? s.nodeFaint : "", extraClass].filter(Boolean).join(" ");
    return (
      <button
        key={key}
        type="button"
        className={cls}
        ref={(el) => {
          if (!extraClass) nodeRefs.current[key] = el;
        }}
        aria-label={preview ? sys.name : accessibleName(sys)}
        aria-current={focus === key ? "true" : undefined}
        onClick={() => click(key)}
        onMouseEnter={() => setHover(key)}
        onMouseLeave={() => setHover(null)}
        tabIndex={preview ? -1 : undefined}
      >
        <span className={s.nodeName}>
          {sys.name}
          {withSub && SUPPORT_SUB[key] ? <span className={s.nodeSub}> · {SUPPORT_SUB[key]}</span> : null}
        </span>
        {!preview && (
          <span className={s.nodeMeta}>
            <span>
              {sys.routineDone} of {sys.text.routine.length} done
            </span>
            {sys.startHere && <span style={{ color: "#4ecdc4" }}>Start here</span>}
            {sys.needsYou && (
              <span style={{ color: "#fbbf24", display: "inline-flex", gap: "4px", alignItems: "center" }}>
                <span className={s.dot} aria-hidden="true" /> Needs you
              </span>
            )}
          </span>
        )}
      </button>
    );
  };

  /** Arrows in pixels. Forward: right edge to left edge. Returns: down from Finance, along the bottom, up into the target. */
  const svg = () => {
    if (!geo) return null;
    const n = geo.nodes;
    const out: React.ReactNode[] = [];
    const bottomY = geo.h - 14;
    FLOW_EDGES.forEach((e, i) => {
      const a = n[e.from];
      const b = n[e.to];
      if (!a || !b) return;
      const st = edgeStyle(e);
      if (!e.back) {
        const y = a.y + a.h / 2;
        const x1 = a.x + a.w + 3;
        const x2 = b.x - 5;
        out.push(
          <g key={i} style={{ opacity: st.opacity, transition: "opacity 150ms" }}>
            <line x1={x1} y1={y} x2={x2} y2={y} stroke={st.stroke} strokeWidth={1.5} markerEnd="url(#bs-arrow)" />
          </g>
        );
        return;
      }
      const startX = a.x + a.w / 2 + (e.to === "marketing" ? -10 : 10);
      const endX = b.x + b.w / 2;
      const y0 = a.y + a.h + 2;
      const lane = e.to === "marketing" ? bottomY : bottomY - 14;
      const top = b.y + b.h + 6;
      out.push(
        <g key={i} style={{ opacity: st.opacity, transition: "opacity 150ms" }}>
          <path d={`M ${startX} ${y0} V ${lane} H ${endX} V ${top}`} fill="none" stroke={st.stroke} strokeWidth={1.5} strokeDasharray="5 4" markerEnd="url(#bs-arrow)" />
        </g>
      );
    });
    return (
      <svg className={s.flowSvg} width={geo.w} height={geo.h} aria-hidden="true" focusable="false">
        <defs>
          <marker id="bs-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="rgba(148,163,184,0.8)" />
          </marker>
        </defs>
        {out}
      </svg>
    );
  };

  /** Arrow labels as HTML, so they stay sharp and can hide on narrow windows. */
  const labels = () => {
    if (!geo) return null;
    const n = geo.nodes;
    return FLOW_EDGES.map((e, i) => {
      const a = n[e.from];
      const b = n[e.to];
      if (!a || !b) return null;
      const style: React.CSSProperties = { position: "absolute", fontSize: "11px", color: "#94a3b8", whiteSpace: "nowrap", pointerEvents: "none", zIndex: 2 };
      if (!e.back) {
        const mid = (a.x + a.w + b.x) / 2;
        return (
          <span key={i} className={s.arrowLabel} aria-hidden="true" style={{ ...style, left: mid, top: a.y - 2, transform: "translate(-50%, -100%)" }}>
            {e.label}
          </span>
        );
      }
      const lane = e.to === "marketing" ? geo.h - 14 : geo.h - 28;
      const x = e.to === "marketing" ? (n.sales?.x ?? 0) + (n.sales?.w ?? 0) / 2 : (n.operations?.x ?? 0) + (n.operations?.w ?? 0) / 2;
      return (
        <span key={i} className={s.arrowLabel} aria-hidden="true" style={{ ...style, left: x, top: lane, transform: "translate(-50%, -50%)", background: "rgba(15,23,42,0.95)", padding: "0 6px" }}>
          {e.label}
        </span>
      );
    });
  };

  const caption = active ? FLOW_CAPTIONS[active] : FLOW_CAPTION_DEFAULT;

  return (
    <div className={preview ? s.greyed : undefined}>
      {/* Desktop and narrow window */}
      <div className={s.horizontal}>
        <div ref={boxRef} className={s.flow} style={{ paddingTop: "18px", paddingBottom: "44px" }}>
          {svg()}
          {labels()}
          <div className={s.flowRow}>{MAIN_FLOW.map((k) => node(k))}</div>
        </div>
      </div>

      {/* Phone width: a vertical list */}
      <div className={s.vertical}>
        {MAIN_FLOW.map((k, i) => {
          const next = FLOW_EDGES.find((e) => e.from === k && !e.back);
          return (
            <div key={k}>
              {node(k, "v")}
              {i < MAIN_FLOW.length - 1 && next && (
                <div className={s.downArrow} aria-hidden="true">
                  <ArrowDown size={13} /> {next.label}
                </div>
              )}
            </div>
          );
        })}
        <p className={s.downArrow} style={{ alignItems: "flex-start" }}>
          <CornerUpLeft size={13} aria-hidden="true" style={{ flexShrink: 0, marginTop: "2px" }} /> Finance sends budget back to Marketing and prices back to Product &amp; Service.
        </p>
      </div>

      <div className={s.supportBand}>
        <div className={s.small}>Support for everything above</div>
        <div className={s.supportRow}>{SUPPORT_SYSTEMS.map((k) => node(k, "", true))}</div>
      </div>

      {!preview && (
        <p className={s.caption} aria-live="polite">
          {caption}
        </p>
      )}
      <ol className={s.srOnly}>
        {FLOW_TEXT.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ol>
    </div>
  );
}
