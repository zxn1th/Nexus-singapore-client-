"use client";
import { featureAvailable } from "@/lib/nexus/product-profile";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, Briefcase, CheckSquare, ChevronDown, ChevronRight, Copy, HardHat, Lock } from "lucide-react";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import type { PackView } from "@/lib/nexus/packs/packs";
import type { PackTemplate } from "@/lib/nexus/packs/types";
import WorkspaceSubpageHeader from "@/components/nexus/WorkspaceSubpageHeader";
import PackJobButtons from "@/components/nexus/packs/PackJobButtons";
import { useNexusToast } from "@/components/nexus/ui";
import { card, hint, link } from "@/components/nexus/safety/styles";

interface PacksResponse {
  packs: PackView[];
  canManage: boolean;
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || "NEXUS could not do that. Please try again.");
  return data;
}

const h2 = { fontSize: "14px", fontWeight: 600, color: "#f8fafc", margin: "0 0 8px" } as const;

function TemplateItem({ template, onCopy }: { template: PackTemplate; onCopy: (t: PackTemplate) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <li style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          style={{ display: "flex", alignItems: "center", gap: "6px", flex: 1, padding: "10px 0", background: "none", border: 0, color: "#e2e8f0", fontSize: "13px", cursor: "pointer", textAlign: "left" }}
        >
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          {template.title}
        </button>
        <button type="button" onClick={() => onCopy(template)} style={{ display: "flex", alignItems: "center", gap: "5px", background: "none", border: 0, color: "#4ecdc4", fontSize: "12px", cursor: "pointer" }}>
          <Copy size={12} /> Copy
        </button>
      </div>
      {open && (
        <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: "12px", color: "#cbd5e1", background: "rgba(2,6,23,0.6)", borderRadius: "8px", padding: "10px", margin: "0 0 10px" }}>{template.body}</pre>
      )}
    </li>
  );
}

function PackCard({ workspaceId, pack, canManage, busy, onToggle }: { workspaceId: string; pack: PackView; canManage: boolean; busy: boolean; onToggle: (on: boolean) => void }) {
  const { addToast } = useNexusToast();
  // The setup notes only show for packs whose jobs use invoices or the quote writer.
  const makesInvoices = pack.jobs.some((j) => j.agentKey === "finance");
  const writesQuotes = pack.jobs.some((j) => j.agentKey === "quote_proposal_writer");
  const copy = async (t: PackTemplate) => {
    try {
      await navigator.clipboard.writeText(t.body);
      addToast({ type: "success", title: "Copied", description: "Paste it into the chat or your own document, then fill the [gaps]." });
    } catch {
      addToast({ type: "error", title: "Not copied", description: "Your computer blocked copying. Open the layout and select the text instead." });
    }
  };

  return (
    <section style={{ ...card, border: pack.enabled ? "1px solid rgba(78,205,196,0.35)" : card.border }} aria-label={pack.name}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", alignItems: "flex-start" }}>
        <div style={{ flex: "1 1 320px" }}>
          <h2 style={{ fontSize: "17px", fontWeight: 600, color: "#f8fafc", margin: "0 0 4px" }}>{pack.name}</h2>
          <p style={{ ...hint, fontSize: "13px" }}>{pack.oneLine}</p>
        </div>
        <label style={{ display: "flex", gap: "8px", alignItems: "center", fontSize: "13px", color: "#e2e8f0", cursor: canManage ? "pointer" : "not-allowed" }}>
          <input type="checkbox" checked={pack.enabled} disabled={busy || !canManage} onChange={(e) => onToggle(e.target.checked)} />
          {pack.enabled ? "On" : "Off"}
        </label>
      </div>
      {!canManage && (
        <p style={{ ...hint, marginTop: "6px", display: "flex", gap: "6px", alignItems: "center" }}>
          <Lock size={12} /> Only the owner, an admin or a manager can switch packs on or off.
        </p>
      )}

      {!pack.enabled ? (
        <p style={{ ...hint, marginTop: "12px" }}>Switch it on to get these jobs: {pack.jobTitles.join(", ")}.</p>
      ) : (
        <div style={{ display: "grid", gap: "16px", marginTop: "14px" }}>
          <div>
            <h3 style={h2}>Jobs</h3>
            <p style={{ ...hint, marginBottom: "8px" }}>Each button opens the chat with a sentence typed in. Fill the [gaps] with your own details and prices, then press Enter.</p>
            <PackJobButtons workspaceId={workspaceId} jobs={pack.jobs} />
            {pack.key === "property_agent" && (
              <p style={{ ...hint, marginTop: "8px" }}>
                This pack also has its own page for leads, the 6 buyer questions, scoring, site visits and follow-ups: open{" "}
                <Link href={`/app/w/${workspaceId}/real-estate`} style={link}>
                  Real Estate Automator
                </Link>
                .
              </p>
            )}
            {makesInvoices && (
              <p style={{ ...hint, marginTop: "8px" }}>
                Invoices need your PayNow details once: open{" "}
                <Link href={`/app/w/${workspaceId}/invoices`} style={link}>
                  Invoices
                </Link>
                .
              </p>
            )}
            {writesQuotes && (
              <p style={{ ...hint, marginTop: "8px" }}>
                Keep your price list in the{" "}
                <Link href={`/app/w/${workspaceId}/second-brain`} style={link}>
                  NEXUS Brain folder
                </Link>{" "}
                and the quote writer can look prices up there.
              </p>
            )}
          </div>

          <div style={{ display: "grid", gap: "16px", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", alignItems: "start" }}>
            <div>
              <h3 style={h2}>Layouts to copy</h3>
              <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                {pack.templates.map((t) => (
                  <TemplateItem key={t.id} template={t} onCopy={(x) => void copy(x)} />
                ))}
              </ul>
            </div>
            <div>
              {pack.checklists.map((c) => (
                <div key={c.id} style={{ marginBottom: "12px" }}>
                  <h3 style={{ ...h2, display: "flex", gap: "6px", alignItems: "center" }}>
                    <CheckSquare size={14} color="#4ecdc4" /> {c.title}
                  </h3>
                  <ul style={{ margin: 0, paddingLeft: "18px", display: "grid", gap: "4px" }}>
                    {c.items.map((item) => (
                      <li key={item} style={{ fontSize: "13px", color: "#e2e8f0" }}>
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              <h3 style={h2}>Not in this pack</h3>
              <ul style={{ margin: 0, paddingLeft: "18px", display: "grid", gap: "4px" }}>
                {pack.notIncluded.map((item) => (
                  <li key={item} style={{ fontSize: "12px", color: "#94a3b8" }}>
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <p style={{ ...hint, display: "flex", gap: "8px" }}>
            <AlertCircle size={13} style={{ flexShrink: 0, marginTop: "2px" }} />
            <span>{pack.dataNote}</span>
          </p>
        </div>
      )}
    </section>
  );
}

export default function PacksClient({ workspace }: { workspace: WorkspaceViewModel }) {
  const { addToast } = useNexusToast();
  const base = `/api/workspaces/${workspace.id}/packs`;
  const [data, setData] = useState<PacksResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api<PacksResponse>(base)
      .then((d) => {
        if (cancelled) return;
        setData(d);
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [base]);

  const toggle = async (pack: PackView, enabled: boolean) => {
    setBusy(true);
    try {
      setData(await api<PacksResponse>(base, { method: "POST", body: JSON.stringify({ packKey: pack.key, enabled }) }));
      addToast({ type: "success", title: `${pack.name} is ${enabled ? "on" : "off"}` });
    } catch (err: unknown) {
      addToast({ type: "error", title: "Not changed", description: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="workspace-subpage-layout">
      <WorkspaceSubpageHeader workspace={workspace} activeTab="packs" />
      <main className="subpage-content" style={{ padding: "28px 36px", maxWidth: "1100px", margin: "0 auto" }}>
        <div style={{ marginBottom: "20px" }}>
          <h1 style={{ fontSize: "24px", fontWeight: 600, color: "#f8fafc", margin: "0 0 6px", display: "flex", alignItems: "center", gap: "10px" }}>
            <Briefcase size={22} color="#4ecdc4" /> Trade packs
          </h1>
          <p style={{ color: "#94a3b8", fontSize: "14px", margin: 0, maxWidth: "680px" }}>
            Ready-made jobs for your trade. Packs are included in your NEXUS plan at no extra cost. NEXUS only drafts: you check and send every quote, invoice and reply yourself.
          </p>
        </div>

        {loadError && (
          <div style={{ color: "#f87171", fontSize: "13px", marginBottom: "16px", display: "flex", gap: "8px", alignItems: "center" }}>
            <AlertCircle size={14} /> {loadError}
          </div>
        )}
        {!data && !loadError && <p style={hint}>Loading...</p>}

        <div style={{ display: "grid", gap: "18px" }}>
          {data?.packs.map((pack) => (
            <PackCard key={pack.key} workspaceId={workspace.id} pack={pack} canManage={data.canManage} busy={busy} onToggle={(on) => void toggle(pack, on)} />
          ))}
        </div>
        {featureAvailable("safety") && <section style={{ ...card, marginTop: "18px" }} aria-label="Site Safety pack">
          <h2 style={{ fontSize: "17px", fontWeight: 600, color: "#f8fafc", margin: "0 0 4px", display: "flex", alignItems: "center", gap: "8px" }}>
            <HardHat size={18} color="#4ecdc4" /> Site Safety pack
          </h2>
          <p style={{ ...hint, fontSize: "13px" }}>
            For construction and other site work: risk assessments, permits, toolbox talks and incident drafts. It has its own page and its own on/off switch:{" "}
            <Link href={`/app/w/${workspace.id}/safety`} style={link}>
              open Site Safety
            </Link>
            .
          </p>
        </section>}
      </main>
    </div>
  );
}
