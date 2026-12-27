"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { FileSpreadsheet, FlaskConical, PackageSearch, RefreshCw, Search, Sparkles } from "lucide-react";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import WorkspaceSubpageHeader from "@/components/nexus/WorkspaceSubpageHeader";
import { useNexusToast } from "@/components/nexus/ui";
import { ProductCard } from "@/components/nexus/product-finder/parts";
import AutomationPanel from "@/components/nexus/product-finder/AutomationPanel";
import s from "@/components/nexus/product-finder/finder.module.css";
import { SATURATIONS, type FiltersValue } from "@/lib/nexus/product-finder/rules";
import type { FinderListView, ProductCardView } from "@/lib/nexus/product-finder/service";

type Tab = "top" | "search" | "saved";
const LOAD_ERROR = "Couldn't load Product Finder. Check NEXUS is running, then press Refresh.";

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init, headers: init?.body ? { "Content-Type": "application/json" } : undefined });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || "NEXUS could not complete your request.");
  return data;
}

interface FormState {
  q: string;
  niche: string;
  minPrice: string;
  maxPrice: string;
  saturation: string;
  minScore: string;
}
const EMPTY_FORM: FormState = { q: "", niche: "", minPrice: "", maxPrice: "", saturation: "", minScore: "" };

function toFilters(f: FormState): FiltersValue {
  const out: FiltersValue = {};
  if (f.q.trim()) out.q = f.q.trim();
  if (f.niche.trim()) out.niche = f.niche.trim();
  if (f.minPrice.trim() && Number.isFinite(Number(f.minPrice))) out.minPrice = Number(f.minPrice);
  if (f.maxPrice.trim() && Number.isFinite(Number(f.maxPrice))) out.maxPrice = Number(f.maxPrice);
  if ((SATURATIONS as readonly string[]).includes(f.saturation)) out.saturation = f.saturation as FiltersValue["saturation"];
  if (f.minScore.trim() && Number.isInteger(Number(f.minScore))) out.minScore = Number(f.minScore);
  return out;
}
function toQuery(f: FiltersValue): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== "") p.set(k, String(v));
  return p.toString();
}

export default function ProductFinderClient({ workspace, initialOn }: { workspace: WorkspaceViewModel; initialOn: boolean }) {
  const { addToast } = useNexusToast();
  const base = `/api/workspaces/${workspace.id}/product-finder`;
  const [on, setOn] = useState(initialOn);
  const [tab, setTab] = useState<Tab>("top");
  const [top, setTop] = useState<FinderListView | null>(null);
  const [results, setResults] = useState<FinderListView | null>(null);
  const [saved, setSaved] = useState<ProductCardView[] | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [finding, setFinding] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [findNote, setFindNote] = useState<{ kind: "ok" | "warn"; text: string; ai?: boolean } | null>(null);

  const loadTop = useCallback(async () => {
    setLoading(true);
    try {
      setTop(await call<FinderListView>(base));
      setError(null);
    } catch (e) {
      setError(e instanceof Error && e.message !== "NEXUS could not complete your request." ? e.message : LOAD_ERROR);
    } finally {
      setLoading(false);
    }
  }, [base]);

  const loadSaved = useCallback(async () => {
    try {
      setSaved((await call<{ items: ProductCardView[] }>(`${base}?view=saved`)).items);
    } catch (e) {
      setError(e instanceof Error ? e.message : LOAD_ERROR);
    }
  }, [base]);

  useEffect(() => {
    if (!on) return;
    // Loads once on open (and when switched on); Refresh loads again.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadTop();
    void loadSaved();
  }, [on, loadTop, loadSaved]);

  const runSearch = async (e?: FormEvent) => {
    e?.preventDefault();
    setLoading(true);
    try {
      setResults(await call<FinderListView>(`${base}?${toQuery(toFilters(form))}`));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : LOAD_ERROR);
    } finally {
      setLoading(false);
    }
  };

  const find = async () => {
    setFinding(true);
    setFindNote(null);
    try {
      const data = await call<{ result: { outcome: string; found: number; dropped: number }; list: FinderListView }>(base, {
        method: "POST",
        body: JSON.stringify({ action: "find", filters: toFilters(form) }),
      });
      setTop(data.list);
      setTab("top");
      if (data.result.outcome === "NO_AI") setFindNote({ kind: "warn", text: "Connect your own AI first. Product Finder uses your AI key to suggest products.", ai: true });
      else if (data.result.outcome === "AI_FAILED") setFindNote({ kind: "warn", text: "Your AI did not give a usable answer. Nothing was added. Try again, or try a different niche." });
      else
        setFindNote({
          kind: "ok",
          text: `Added ${data.result.found} product${data.result.found === 1 ? "" : "s"} from your AI. Scores are its judgement (estimate). Prices show only where NEXUS could read them on a public page; the rest say "Not checked".`,
        });
    } catch (err) {
      setFindNote({ kind: "warn", text: err instanceof Error ? err.message : "NEXUS could not finish the search." });
    } finally {
      setFinding(false);
    }
  };

  const save = async (id: string, value: boolean) => {
    const flip = (list: ProductCardView[] | undefined) => list?.map((p) => (p.id === id ? { ...p, saved: value } : p));
    setTop((v) => (v ? { ...v, items: flip(v.items)! } : v));
    setResults((v) => (v ? { ...v, items: flip(v.items)! } : v));
    try {
      await call(`${base}/${id}`, { method: "POST", body: JSON.stringify({ action: "save", saved: value }) });
      void loadSaved();
    } catch (err) {
      setTop((v) => (v ? { ...v, items: v.items.map((p) => (p.id === id ? { ...p, saved: !value } : p)) } : v));
      addToast({ type: "error", title: "Not saved", description: err instanceof Error ? err.message : "Try again." });
    }
  };

  const exportSaved = async () => {
    if (!saved) return;
    setExporting(true);
    setFindNote(null);
    try {
      const res = await call<{ file: string; checkFile: string; products: number }>(base, {
        method: "POST",
        body: JSON.stringify({ action: "exportShopee", productIds: saved.filter((p) => p.status === "READY").map((p) => p.id) }),
      });
      setFindNote({
        kind: "ok",
        text: `Shopee file saved with ${res.products} product${res.products === 1 ? "" : "s"}: ${res.file}. Fill the yellow cells (see ${res.checkFile}), then upload it yourself in Seller Centre > My Products > Mass Upload.`,
      });
    } catch (err) {
      setFindNote({ kind: "warn", text: err instanceof Error ? err.message : "NEXUS could not make the file." });
    } finally {
      setExporting(false);
    }
  };

  const switchMode = async (mode: "OWNER" | "OFF") => {
    try {
      const res = await call<{ allowed: boolean }>("/api/product-finder/access", { method: "POST", body: JSON.stringify({ mode }) });
      setOn(res.allowed);
    } catch (err) {
      addToast({ type: "error", title: "Not changed", description: err instanceof Error ? err.message : "Try again." });
    }
  };

  const field = (key: keyof FormState) => ({
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value })),
  });

  const list = tab === "top" ? top?.items : tab === "search" ? results?.items : saved;
  const niches = top?.niches || [];

  return (
    <div className="workspace-subpage-layout">
      <WorkspaceSubpageHeader workspace={workspace} activeTab="product-finder" />
      <main className={`subpage-content ${s.main}`} aria-busy={loading || finding}>
        <section className={s.hero} aria-label="Winning Product Finder">
          <div className={s.heroTop}>
            <div style={{ minWidth: 0 }}>
              <h1 className={s.heroTitle}>
                <PackageSearch size={24} color="#38bdf8" aria-hidden="true" /> Winning Product Finder
              </h1>
              <p className={s.heroText}>
                Find one product to build a small brand around in Singapore. Every number shows its source, or says Estimate or Not checked.
              </p>
            </div>
            {on && (
              <div className={s.heroButtons}>
                <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={() => void find()} disabled={finding}>
                  <Sparkles size={15} aria-hidden="true" /> {finding ? "Finding products..." : "Find products"}
                </button>
                <button type="button" className={`${s.btn} ${s.btnGhostDark}`} onClick={() => void loadTop()} disabled={loading}>
                  <RefreshCw size={14} aria-hidden="true" /> Refresh
                </button>
              </div>
            )}
          </div>
          <div className={s.testPill}>
            <FlaskConical size={13} aria-hidden="true" /> Test feature. Only you can see it.{" "}
            {on ? (
              <button type="button" onClick={() => void switchMode("OFF")} style={{ background: "none", border: 0, color: "#fde68a", textDecoration: "underline", cursor: "pointer", padding: 0, font: "inherit" }}>
                Switch off
              </button>
            ) : null}
          </div>
          {on && (
            <div className={s.tabs} role="tablist" aria-label="Product Finder views">
              {(
                [
                  ["top", "Top 10"],
                  ["search", "Search"],
                  ["saved", `Saved${saved ? ` (${saved.length})` : ""}`],
                ] as Array<[Tab, string]>
              ).map(([id, label]) => (
                <button key={id} type="button" role="tab" aria-selected={tab === id} className={`${s.tab} ${tab === id ? s.tabActive : ""}`} onClick={() => setTab(id)}>
                  {label}
                </button>
              ))}
            </div>
          )}
        </section>

        {!on ? (
          <section className={`${s.card} ${s.empty}`}>
            <p className={s.noteCard}>Product Finder is switched off.</p>
            <button type="button" className={`${s.btn} ${s.btnDark}`} onClick={() => void switchMode("OWNER")}>
              Switch on for me
            </button>
          </section>
        ) : (
          <>
            {error && (
              <div className={s.errorBox} role="alert">
                {error}
              </div>
            )}
            {findNote && (
              <div className={findNote.kind === "ok" ? s.okBox : s.warnBox} role="status" style={{ marginBottom: "14px" }}>
                {findNote.text}{" "}
                {findNote.ai && (
                  <Link className={s.link} href={`/app/w/${workspace.id}/ai`}>
                    Open AI Setup
                  </Link>
                )}
              </div>
            )}

            {(tab === "search" || finding) && tab !== "saved" && (
              <form className={s.card} style={{ marginBottom: "14px" }} onSubmit={(e) => void runSearch(e)} aria-label="Search and filters">
                <div className={s.filters}>
                  <label className={`${s.field} ${s.wide}`}>
                    Search
                    <input className={s.input} placeholder="e.g. fan, lamp, pet" maxLength={80} {...field("q")} />
                  </label>
                  <label className={`${s.field} ${s.wide}`}>
                    Niche
                    <input className={s.input} list="finder-niches" placeholder="Any niche" maxLength={60} {...field("niche")} />
                    <datalist id="finder-niches">
                      {niches.map((n) => (
                        <option key={n} value={n} />
                      ))}
                    </datalist>
                  </label>
                  <label className={s.field}>
                    Min price (S$)
                    <input className={s.input} type="number" min={0} step="0.5" inputMode="decimal" {...field("minPrice")} />
                  </label>
                  <label className={s.field}>
                    Max price (S$)
                    <input className={s.input} type="number" min={0} step="0.5" inputMode="decimal" {...field("maxPrice")} />
                  </label>
                  <label className={s.field}>
                    Saturation
                    <select className={s.input} {...field("saturation")}>
                      <option value="">Any</option>
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                    </select>
                  </label>
                  <label className={s.field}>
                    Min score
                    <input className={s.input} type="number" min={0} max={100} step={1} inputMode="numeric" {...field("minScore")} />
                  </label>
                </div>
                <div className={s.formButtons}>
                  <button type="submit" className={`${s.btn} ${s.btnDark}`} disabled={loading}>
                    <Search size={14} aria-hidden="true" /> Search my list
                  </button>
                  <button type="button" className={`${s.btn} ${s.btnLight}`} onClick={() => void find()} disabled={finding}>
                    <Sparkles size={14} aria-hidden="true" /> Find new products like this
                  </button>
                  <button
                    type="button"
                    className={`${s.btn} ${s.btnLight}`}
                    onClick={() => {
                      setForm(EMPTY_FORM);
                      setResults(null);
                    }}
                  >
                    Clear
                  </button>
                </div>
                <p className={s.small} style={{ margin: "10px 0 0" }}>
                  The price filter only matches prices NEXUS got from a source. Products with no checked price are left out, not guessed.
                </p>
              </form>
            )}

            {tab === "top" && top && (top.seed.problems.length > 0 || !top.seed.found) && (
              <p className={s.note}>
                {!top.seed.found
                  ? "The research file for the 3 examples was not found, so they show as research pending."
                  : `Some research could not be loaded: ${top.seed.problems.join(" ")}`}
              </p>
            )}
            {tab === "top" && <AutomationPanel workspaceId={workspace.id} />}
            {tab === "saved" && saved && saved.some((p) => p.status === "READY") && (
              <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap", marginBottom: "12px" }}>
                <button type="button" className={`${s.btn} ${s.btnPrimary}`} disabled={exporting} onClick={() => void exportSaved()}>
                  <FileSpreadsheet size={14} aria-hidden="true" /> {exporting ? "Making the file..." : "Export saved for Shopee"}
                </button>
                <span className={s.note} style={{ margin: 0 }}>
                  A filled copy of your Shopee Mass Upload template. You upload it yourself; NEXUS never uploads.
                </span>
              </div>
            )}
            {tab === "search" && results && (results.hiddenNoPrice > 0 || results.hiddenPending > 0) && (
              <p className={s.note}>
                {results.hiddenNoPrice > 0 && `${results.hiddenNoPrice} product${results.hiddenNoPrice === 1 ? " is" : "s are"} left out because the price was not checked. `}
                {results.hiddenPending > 0 && `${results.hiddenPending} still waiting for research ${results.hiddenPending === 1 ? "is" : "are"} left out.`}
              </p>
            )}

            {tab === "search" && !results ? (
              <p className={s.note}>Set the filters and press Search my list. Or press Find new products like this to ask your AI for more.</p>
            ) : !list ? (
              <p className={s.note}>{loading ? "Loading..." : ""}</p>
            ) : list.length === 0 ? (
              <section className={`${s.card} ${s.empty}`}>
                <p className={s.noteCard} style={{ margin: 0 }}>
                  {tab === "saved" ? "No saved products yet. Press Save on a product to keep it here." : "No products match. Try fewer filters."}
                </p>
              </section>
            ) : (
              <section className={s.grid} aria-label={tab === "top" ? "Top 10 products" : tab === "saved" ? "Saved products" : "Search results"}>
                {list.map((p, i) => (
                  <ProductCard key={p.id} p={p} rank={tab === "top" ? i + 1 : undefined} workspaceId={workspace.id} onSave={(id, v) => void save(id, v)} />
                ))}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
