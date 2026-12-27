"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import type { WorkflowEdge, WorkflowNodeKind, WorkflowTool } from "@/lib/nexus/real-estate/workflows";
import { card, hint } from "@/components/nexus/safety/styles";
import { ACCENT, Notice, Tag, errorText, ghostBtn, h2, reaApi, reaGet, row } from "./shared";

interface NodeView {
  name: string;
  kind: WorkflowNodeKind;
  tool: WorkflowTool;
  detail: string;
  setup: string;
  col: number;
  row: number;
}
interface WorkflowView {
  key: string;
  name: string;
  summary: string;
  nodes: NodeView[];
  edges: WorkflowEdge[];
}
interface ToolView {
  key: string;
  name: string;
  role: string;
  inNexus: string;
}

const KIND_COLOR: Record<WorkflowNodeKind, string> = { trigger: "#c4b5fd", action: "#94a3b8", decision: "#fbbf24", ai: "#4ecdc4", approval: "#f87171" };
const KIND_LABEL: Record<WorkflowNodeKind, string> = { trigger: "Starts here", action: "Step", decision: "Decision", ai: "AI", approval: "Your approval" };

const W = 170;
const H = 64;
const GAP_X = 46;
const GAP_Y = 34;
const x = (col: number) => col * (W + GAP_X) + 8;
const y = (r: number) => r * (H + GAP_Y) + 8;

/** Read-only node diagram. Click a node to read what it does. */
function Diagram({ workflow }: { workflow: WorkflowView }) {
  const [picked, setPicked] = useState<string | null>(null);
  const cols = Math.max(...workflow.nodes.map((n) => n.col)) + 1;
  const rows = Math.max(...workflow.nodes.map((n) => n.row)) + 1;
  const width = cols * (W + GAP_X);
  const height = rows * (H + GAP_Y);
  const byName = new Map(workflow.nodes.map((n) => [n.name, n]));
  const node = picked ? byName.get(picked) : null;

  return (
    <div>
      <div style={{ overflowX: "auto", border: "1px solid rgba(255,255,255,0.06)", borderRadius: "10px", background: "rgba(2,6,23,0.4)" }}>
        <div style={{ position: "relative", width, height, minWidth: width }}>
          <svg width={width} height={height} style={{ position: "absolute", inset: 0 }} aria-hidden="true">
            <defs>
              <marker id={`arrow-${workflow.key}`} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                <path d="M0,0 L8,4 L0,8 z" fill="#64748b" />
              </marker>
            </defs>
            {workflow.edges.map((e) => {
              const a = byName.get(e.from);
              const b = byName.get(e.to);
              if (!a || !b) return null;
              const forward = b.col > a.col;
              const x1 = forward ? x(a.col) + W : x(a.col) + W / 2;
              const y1 = forward ? y(a.row) + H / 2 : b.row > a.row ? y(a.row) + H : y(a.row);
              const x2 = forward ? x(b.col) : x(b.col) + W / 2;
              const y2 = forward ? y(b.row) + H / 2 : b.row > a.row ? y(b.row) : y(b.row) + H;
              const mid = (x1 + x2) / 2;
              const d = forward ? `M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}` : `M${x1},${y1} L${x2},${y2}`;
              return (
                <g key={`${e.from}>${e.to}`}>
                  <path d={d} fill="none" stroke="#64748b" strokeWidth="1.5" markerEnd={`url(#arrow-${workflow.key})`} />
                  {e.label && (
                    <text x={forward ? x1 + 8 : (x1 + x2) / 2 + 6} y={forward ? (y1 === y2 ? y1 - 6 : y1 + (y2 > y1 ? 16 : -8)) : (y1 + y2) / 2} fill="#fbbf24" fontSize="11">
                      {e.label}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          {workflow.nodes.map((n) => (
            <button
              key={n.name}
              type="button"
              aria-pressed={picked === n.name}
              onClick={() => setPicked(picked === n.name ? null : n.name)}
              style={{ position: "absolute", left: x(n.col), top: y(n.row), width: W, height: H, background: "rgba(15,23,42,0.95)", border: `1.5px solid ${picked === n.name ? ACCENT : KIND_COLOR[n.kind]}`, borderRadius: "10px", color: "#e2e8f0", fontSize: "11.5px", lineHeight: 1.25, padding: "6px 8px", cursor: "pointer", textAlign: "left", overflow: "hidden" }}
            >
              <span style={{ display: "block", fontSize: "10px", color: KIND_COLOR[n.kind], marginBottom: "2px" }}>{n.tool}</span>
              {n.name}
            </button>
          ))}
        </div>
      </div>
      <div style={{ ...row, marginTop: "8px" }}>
        {(Object.keys(KIND_LABEL) as WorkflowNodeKind[]).map((k) => (
          <Tag key={k} color={KIND_COLOR[k]}>
            {KIND_LABEL[k]}
          </Tag>
        ))}
      </div>
      <div style={{ marginTop: "10px", minHeight: "58px" }} aria-live="polite">
        {node ? (
          <Notice>
            <strong style={{ color: "#e2e8f0" }}>
              {node.name} ({node.tool})
            </strong>
            <br />
            {node.detail}
            {node.setup && (
              <>
                <br />
                In n8n: {node.setup}
              </>
            )}
          </Notice>
        ) : (
          <p style={hint}>Tap a step to read what it does. Scroll sideways to see the rest.</p>
        )}
      </div>
    </div>
  );
}

export default function WorkflowsTab({ workspaceId }: { workspaceId: string }) {
  const [data, setData] = useState<{ tools: ToolView[]; workflows: WorkflowView[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    reaGet<{ tools: ToolView[]; workflows: WorkflowView[] }>(workspaceId, "workflows")
      .then(setData)
      .catch((err: unknown) => setError(errorText(err)));
  }, [workspaceId]);

  return (
    <div style={{ display: "grid", gap: "16px", gridTemplateColumns: "minmax(0, 1fr)" }}>
      <section style={{ ...card, minWidth: 0 }} aria-label="The six tools">
        <h2 style={h2}>The 6 tools in this system</h2>
        <p style={{ ...hint, marginBottom: "10px" }}>
          Inside NEXUS, WhatsApp and the calendar run in demo mode: NEXUS drafts and keeps records, and does not connect to them. This tab is for advanced users. n8n is a separate automation tool, not part of NEXUS. To run the system live, export the two workflow files below (JSON is the file type n8n reads) and import them into your own n8n.
        </p>
        {error && <Notice tone="error">{error}</Notice>}
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "8px", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
          {data?.tools.map((t) => (
            <li key={t.key} style={{ border: "1px solid rgba(255,255,255,0.08)", borderRadius: "10px", padding: "10px" }}>
              <p style={{ color: "#e2e8f0", fontSize: "13px", fontWeight: 600, margin: "0 0 3px" }}>{t.name}</p>
              <p style={hint}>{t.role}.</p>
              <p style={{ ...hint, marginTop: "4px" }}>In NEXUS: {t.inNexus}.</p>
            </li>
          ))}
        </ul>
      </section>

      {data?.workflows.map((w) => (
        <section key={w.key} style={{ ...card, minWidth: 0 }} aria-label={w.name}>
          <div style={{ ...row, justifyContent: "space-between", marginBottom: "6px" }}>
            <h2 style={{ ...h2, margin: 0 }}>{w.name}</h2>
            <a style={{ ...ghostBtn, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "6px" }} href={`${reaApi(workspaceId)}?view=workflowFile&key=${w.key}`}>
              <Download size={14} /> Export n8n JSON
            </a>
          </div>
          <p style={{ ...hint, marginBottom: "10px" }}>{w.summary}</p>
          <Diagram workflow={w} />
        </section>
      ))}

      <section style={card} aria-label="After you export">
        <h2 style={h2}>After you export</h2>
        <ol style={{ margin: 0, paddingLeft: "18px", display: "grid", gap: "4px", fontSize: "13px", color: "#e2e8f0" }}>
          <li>In n8n, open a new workflow, open the menu and choose Import from File.</li>
          <li>The file has no passwords or keys in it. Open each step and pick your own Claude, WhatsApp, Google Sheets and Google Calendar credentials.</li>
          <li>Fill in your spreadsheet, calendar and WhatsApp phone number id where a step asks for them. Each step has a note that says what it needs.</li>
          <li>Test it in n8n with a made-up lead before you switch it on.</li>
        </ol>
        <p style={{ ...hint, marginTop: "8px" }}>These files follow n8n&apos;s workflow file format. NEXUS has not run them in a live n8n, so test before you rely on them. Sending WhatsApp messages needs your own WhatsApp Business account. Check the consent and Do Not Call rules on pdpc.gov.sg before you message buyers.</p>
      </section>
    </div>
  );
}
