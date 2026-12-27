"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, Bookmark, BookmarkCheck, Clapperboard, ExternalLink, FileSpreadsheet, Mail, Workflow } from "lucide-react";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import WorkspaceSubpageHeader from "@/components/nexus/WorkspaceSubpageHeader";
import { BasisTag, ScoreBadge, VerdictPill, priceText } from "@/components/nexus/product-finder/parts";
import s from "@/components/nexus/product-finder/finder.module.css";
import { VERDICT_PLAIN, sgd, type Basis, type MoneyLine } from "@/lib/nexus/product-finder/rules";
import type { ProductDetailView } from "@/lib/nexus/product-finder/service";

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init, headers: init?.body ? { "Content-Type": "application/json" } : undefined });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || "NEXUS could not complete your request.");
  return data;
}

const SYSTEM_NAMES: Record<string, string> = { marketing: "Marketing", operations: "Operations", finance: "Finance" };

function Money({ label, line, pct }: { label: string; line: MoneyLine; pct?: boolean }) {
  return (
    <>
      <span>{label}</span>
      <span style={{ display: "inline-flex", gap: "6px", alignItems: "center", justifyContent: "flex-end" }}>
        <strong>{line.value === null ? "Not checked" : pct ? `${line.value}%` : sgd(line.value)}</strong>
        <BasisTag basis={line.value === null ? "not_checked" : line.basis} />
      </span>
    </>
  );
}

function FeeRow({ label, amount, url }: { label: string; amount: number; url: string }) {
  return (
    <>
      <span>{label}</span>
      <span style={{ display: "inline-flex", gap: "6px", alignItems: "center", justifyContent: "flex-end" }}>
        <strong>{sgd(amount)}</strong>
        <BasisTag basis="observed" url={url} />
      </span>
    </>
  );
}

export default function ProductDetailClient({ workspace, productId }: { workspace: WorkspaceViewModel; productId: string }) {
  const url = `/api/workspaces/${workspace.id}/product-finder/${productId}`;
  const [p, setP] = useState<ProductDetailView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ kind: "ok" | "warn"; text: string; href?: string; hrefText?: string } | null>(null);
  const [draft, setDraft] = useState<{ to: string; subject: string; body: string } | null>(null);
  const [autoSend, setAutoSend] = useState(false);
  const [orderPick, setOrderPick] = useState({ supplierIndex: -1, quantity: 50 });
  const [order, setOrder] = useState<{ id: string; amountSgd: number; subject: string; body: string; to: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setP(await call<ProductDetailView>(url));
      const settings = await call<{ autoSendEnquiries?: boolean }>(`/api/workspaces/${workspace.id}/product-finder/settings`).catch(() => null);
      setAutoSend(settings?.autoSendEnquiries === true);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load this product.");
    }
  }, [url, workspace.id]);
  useEffect(() => {
    // Loads once on open; each action loads again.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const act = async <T,>(name: string, body: Record<string, unknown>, done: (res: T) => void) => {
    setBusy(name);
    setNote(null);
    try {
      done(await call<T>(url, { method: "POST", body: JSON.stringify(body) }));
      void load();
    } catch (e) {
      setNote({ kind: "warn", text: e instanceof Error ? e.message : "Try again." });
    } finally {
      setBusy(null);
    }
  };

  if (error)
    return (
      <div className="workspace-subpage-layout">
        <WorkspaceSubpageHeader workspace={workspace} activeTab="product-finder" />
        <main className={`subpage-content ${s.main}`}>
          <div className={s.errorBox} role="alert">
            {error}
          </div>
        </main>
      </div>
    );

  const d = p?.data;
  // The supplier for an order: the one picked, or the first whose price NEXUS saw.
  const offerIndex = d ? (orderPick.supplierIndex >= 0 ? orderPick.supplierIndex : d.suppliers.findIndex((x) => x.status === "seen_on_page" && x.priceSgd !== null)) : -1;
  const pending = p?.status !== "READY";

  return (
    <div className="workspace-subpage-layout">
      <WorkspaceSubpageHeader workspace={workspace} activeTab="product-finder" />
      <main className={`subpage-content ${s.main}`} aria-busy={!p}>
        <section className={s.hero} aria-label="Product">
          <Link href={`/app/w/${workspace.id}/product-finder`} className={s.backLink}>
            <ArrowLeft size={14} aria-hidden="true" /> All products
          </Link>
          {!p || !d ? (
            <p className={s.heroText}>Loading...</p>
          ) : (
            <>
              <div className={s.heroTop}>
                <div style={{ display: "flex", gap: "14px", alignItems: "center", minWidth: 0 }}>
                  <ScoreBadge score={p.score} verdict={p.verdict} large />
                  <div style={{ minWidth: 0 }}>
                    <h1 className={s.heroTitle} style={{ marginBottom: "4px" }}>
                      {p.name}
                    </h1>
                    <p className={s.heroText}>{p.niche}</p>
                  </div>
                </div>
                <div className={s.heroButtons}>
                  <button
                    type="button"
                    className={`${s.btn} ${s.btnGhostDark}`}
                    aria-pressed={p.saved}
                    disabled={busy === "save"}
                    onClick={() => void act("save", { action: "save", saved: !p.saved }, () => undefined)}
                  >
                    {p.saved ? <BookmarkCheck size={15} aria-hidden="true" /> : <Bookmark size={15} aria-hidden="true" />} {p.saved ? "Saved" : "Save"}
                  </button>
                </div>
              </div>
              <div className={s.row} style={{ marginTop: "12px", color: "#e2e8f0" }}>
                <span style={{ background: "#fff", borderRadius: "999px", padding: "1px" }}>
                  <VerdictPill label={p.verdictLabel} verdict={p.verdict} />
                </span>
                <span>{p.verdict ? VERDICT_PLAIN[p.verdict] : "Research pending. No numbers are shown until real research is loaded."}</span>
              </div>
              {d.sourceLine && (
                <p className={s.heroText} style={{ marginTop: "8px", fontSize: "12.5px", color: "#94a3b8" }}>
                  {d.sourceLine}
                </p>
              )}
              {!pending && (
                <div className={s.actionsBar}>
                  <button
                    type="button"
                    className={`${s.btn} ${s.btnPrimary}`}
                    disabled={busy === "systems"}
                    onClick={() =>
                      void act<{ sent: Array<{ systemKey: string }> }>("systems", { action: "sendToSystems" }, () =>
                        setNote({ kind: "ok", text: "Sent. Angles and hooks are in Marketing, suppliers in Operations, price and margin in Finance.", href: `/app/w/${workspace.id}/systems`, hrefText: "Open Business Systems" })
                      )
                    }
                  >
                    <Workflow size={15} aria-hidden="true" /> Send to Business Systems
                  </button>
                  <button
                    type="button"
                    className={`${s.btn} ${s.btnGhostDark}`}
                    disabled={busy === "videos"}
                    onClick={() =>
                      void act<{ path: string }>("videos", { action: "makeVideos" }, (res) =>
                        setNote({ kind: "ok", text: `Brief saved for Ravi: ${res.path}. No video was made here. Ravi makes the videos in the reel session.` })
                      )
                    }
                  >
                    <Clapperboard size={15} aria-hidden="true" /> Make videos
                  </button>
                  <button
                    type="button"
                    className={`${s.btn} ${s.btnGhostDark}`}
                    disabled={busy === "draft"}
                    onClick={() =>
                      void act<{ subject: string; body: string }>("draft", { action: "draftSupplier" }, (res) => {
                        setDraft({ to: "", subject: res.subject, body: res.body });
                        setTimeout(() => document.getElementById("supplier-message")?.scrollIntoView({ behavior: "smooth" }), 50);
                      })
                    }
                  >
                    <Mail size={15} aria-hidden="true" /> Draft supplier message
                  </button>
                  <button
                    type="button"
                    className={`${s.btn} ${s.btnGhostDark}`}
                    disabled={busy === "export"}
                    onClick={() =>
                      void act<{ file: string; checkFile: string }>("export", { action: "exportShopee" }, (res) =>
                        setNote({
                          kind: "ok",
                          text: `Shopee file saved: ${res.file}. Fill the yellow cells (see ${res.checkFile}), then upload it yourself in Seller Centre > My Products > Mass Upload. NEXUS has not uploaded anything.`,
                        })
                      )
                    }
                  >
                    <FileSpreadsheet size={15} aria-hidden="true" /> Export for Shopee
                  </button>
                </div>
              )}
              {p.sentTo.length > 0 && (
                <p className={s.heroText} style={{ marginTop: "10px", fontSize: "12.5px" }}>
                  In Business Systems: {p.sentTo.map((x) => SYSTEM_NAMES[x.systemKey] || x.systemKey).join(", ")}.
                  {p.briefPath ? ` Video brief: ${p.briefPath}` : ""}
                </p>
              )}
            </>
          )}
        </section>

        {note && (
          <div className={note.kind === "ok" ? s.okBox : s.warnBox} role="status" style={{ marginBottom: "14px" }}>
            {note.text}{" "}
            {note.href && (
              <Link className={s.link} href={note.href}>
                {note.hrefText}
              </Link>
            )}
          </div>
        )}

        {p && d && !pending && (
          <div className={s.detailGrid}>
            <div className={s.stack}>
              <section className={s.card} aria-label="Score breakdown">
                <h2 className={s.h2}>Score breakdown: {p.score}/100</h2>
                {d.factors.map((f) => (
                  <div className={s.factor} key={f.key}>
                    <div className={s.factorName}>
                      {f.label}
                      <span className={s.factorWeight}>
                        {f.score}/10 · weight {f.weight}
                      </span>
                    </div>
                    <div className={s.bar} aria-hidden="true">
                      <div className={s.barFill} style={{ width: `${f.score * 10}%` }} />
                    </div>
                    <div className={s.factorPoints}>{f.points}</div>
                    {f.reason && <div className={s.factorReason}>{f.reason}</div>}
                  </div>
                ))}
                <p className={s.small} style={{ marginTop: "10px" }}>
                  <BasisTag basis="estimate" /> {d.scoreNote} For Competition and Saturation, higher means less crowded.
                </p>
              </section>

              {d.verdictText && (
                <section className={s.card} aria-label="Verdict">
                  <h2 className={s.h2}>Verdict</h2>
                  <p className={s.noteCard} style={{ marginTop: 0 }}>
                    <strong>{d.verdictText.summary}</strong>
                  </p>
                  <ul className={s.list}>
                    {d.verdictText.whyItCouldWin && <li>Why it could win: {d.verdictText.whyItCouldWin}</li>}
                    {d.verdictText.whoBuys && <li>Who buys: {d.verdictText.whoBuys}</li>}
                    {d.verdictText.mainRisk && <li>Main risk: {d.verdictText.mainRisk}</li>}
                  </ul>
                </section>
              )}

              <section className={s.card} aria-label="Marketing">
                {d.guardrail && (
                  <div className={s.warnBox} style={{ marginBottom: "12px", display: "flex", gap: "8px" }}>
                    <AlertTriangle size={16} aria-hidden="true" style={{ flex: "none", marginTop: "2px" }} />
                    <span>{d.guardrail}</span>
                  </div>
                )}
                <h2 className={s.h2}>Who it is for</h2>
                <ul className={s.list}>
                  {d.audience.map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
                <h2 className={s.h2} style={{ marginTop: "14px" }}>
                  3 marketing angles <BasisTag basis="estimate" />
                </h2>
                <ol className={s.list}>
                  {d.angles.map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ol>
                <h2 className={s.h2} style={{ marginTop: "14px" }}>
                  3 video hooks <BasisTag basis="estimate" />
                </h2>
                <ol className={s.list}>
                  {d.hooks.map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ol>
              </section>

              {(d.demandSignals.length > 0 || d.trend || d.saturationNote) && (
                <section className={s.card} aria-label="Demand">
                  <h2 className={s.h2}>Demand and competition</h2>
                  <ul className={s.list}>
                    {d.demandSignals.map((x) => (
                      <li key={x.text}>
                        {x.text} <BasisTag basis={x.basis} url={x.url} />
                      </li>
                    ))}
                    {d.trend && (
                      <li>
                        Trend: {d.trend.text} <BasisTag basis={d.trend.basis} />
                      </li>
                    )}
                    {d.saturationNote && (
                      <li>
                        Saturation: {d.saturationNote.text} <BasisTag basis={d.saturationNote.basis} />
                      </li>
                    )}
                  </ul>
                </section>
              )}
            </div>

            <div className={s.stack}>
              <section className={s.card} aria-label="Price and margin">
                <h2 className={s.h2}>Price and margin (SGD)</h2>
                <div className={s.kv}>
                  <span>Typical SG price</span>
                  <span style={{ display: "inline-flex", gap: "6px", alignItems: "center", justifyContent: "flex-end" }}>
                    <strong>{d.priceBand ? priceText(d.priceBand.low, d.priceBand.high) : "Not checked"}</strong>
                    <BasisTag basis={d.priceBand ? d.priceBand.basis : "not_checked"} />
                  </span>
                  {d.margin ? (
                    <>
                      <Money label="Selling price" line={d.margin.sellPrice} />
                      <Money label={`Supplier cost${d.margin.unitCost.source ? ` (${d.margin.unitCost.source})` : ""}`} line={d.margin.unitCost} />
                      <Money label="Inbound shipping" line={d.margin.shipping} />
                      <Money label="Packaging" line={d.margin.packaging} />
                      {d.margin.fees ? (
                        d.margin.fees.lines.map((l) => (
                          <FeeRow key={l.key} label={`${l.label} (${l.rate})`} amount={l.amount} url={l.url} />
                        ))
                      ) : (
                        <Money label="Shopee fees" line={d.margin.fee} />
                      )}
                      {d.margin.fees && <Money label={`Shopee fees in total${d.margin.feePct !== null ? ` (${d.margin.feePct}% of price)` : ""}`} line={d.margin.fee} />}
                      <Money label="Profit per unit" line={d.margin.profit} />
                      <Money label="Margin" line={d.margin.marginPct} pct />
                      {d.margin.newSeller && (
                        <>
                          <span>In your first 120 days (0% commission)</span>
                          <span style={{ display: "inline-flex", gap: "6px", alignItems: "center", justifyContent: "flex-end" }}>
                            <strong>
                              {sgd(d.margin.newSeller.profit)} ({d.margin.newSeller.marginPct}%)
                            </strong>
                            <BasisTag basis="estimate" />
                          </span>
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      <span>Margin</span>
                      <span style={{ textAlign: "right" }}>
                        <strong>Not checked</strong> <BasisTag basis="not_checked" />
                      </span>
                    </>
                  )}
                </div>
                {d.priceBand?.note && <p className={s.small}>{d.priceBand.note}</p>}
                {d.margin?.working && <p className={s.small}>{d.margin.working}</p>}
                {d.margin?.fees && <p className={s.small}>{d.margin.fees.note}</p>}
                {d.margin && d.margin.excludes.length > 0 && <p className={s.small}>Not included: {d.margin.excludes.join(", ")}.</p>}
                <h2 className={s.h2} style={{ marginTop: "14px" }}>
                  Shop prices
                </h2>
                {d.retail.map((r) => (
                  <div className={s.offer} key={r.platform}>
                    <div className={s.offerHead}>
                      <span>{r.platform}</span>
                      <BasisTag basis={r.status === "not_checked" ? "not_checked" : "observed"} url={r.url} />
                    </div>
                    {r.min !== null && r.max !== null ? (
                      <div>
                        {sgd(r.min)} to {sgd(r.max)}
                        {r.median !== null ? `, median ${sgd(r.median)}` : ""}
                        {r.sampleSize ? ` (${r.sampleSize} listings)` : ""}
                        {r.checkedOn ? `. Checked ${r.checkedOn}.` : ""}
                      </div>
                    ) : null}
                    {r.note && <div className={s.small}>{r.note}</div>}
                  </div>
                ))}
              </section>

              <section className={s.card} aria-label="Suppliers">
                <h2 className={s.h2}>Suppliers</h2>
                {d.suppliers.map((x, i) => (
                  <div className={s.offer} key={`${x.source}-${i}`}>
                    <div className={s.offerHead}>
                      <span>
                        {x.source}
                        {x.priceSgd !== null ? `: ${sgd(x.priceSgd)}${x.priceSgdHigh ? ` to ${sgd(x.priceSgdHigh)}` : ""}` : ""}
                      </span>
                      <BasisTag basis={x.status === "seen_on_page" ? "observed" : x.status === "search_snippet_only" ? "search_snippet_only" : "not_checked"} url={x.url} />
                    </div>
                    {x.title && <div>{x.title}</div>}
                    <div className={s.small}>
                      {[x.moq ? `MOQ ${x.moq}` : null, x.soldLabel, x.priceOriginal !== null && x.currency && x.currency !== "SGD" ? `${x.priceOriginal}${x.priceOriginalHigh ? `-${x.priceOriginalHigh}` : ""} ${x.currency}` : null, x.checkedOn ? `checked ${x.checkedOn}` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                    {x.note && <div className={s.small}>{x.note}</div>}
                  </div>
                ))}
                {d.supplierSearchUrl && (
                  <a className={s.link} href={d.supplierSearchUrl} target="_blank" rel="noreferrer noopener">
                    Search for more suppliers <ExternalLink size={12} aria-hidden="true" />
                  </a>
                )}
              </section>

              <section className={s.card} aria-label="Supplier message" id="supplier-message">
                <h2 className={s.h2}>Supplier message</h2>
                {!draft ? (
                  <p className={s.noteCard} style={{ margin: 0 }}>
                    Press Draft supplier message above. NEXUS writes it; you check it. It is sent from your Gmail only after you press Approve in Approvals.
                  </p>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void act<{ pendingActionId: string }>("send", { action: "sendSupplier", message: draft }, () => {
                        setDraft(null);
                        setNote({ kind: "ok", text: "Waiting in Approvals. Nothing is sent until you press Approve there.", href: `/app/w/${workspace.id}/approvals`, hrefText: "Open Approvals" });
                      });
                    }}
                  >
                    <label className={s.field}>
                      Supplier email
                      <input className={s.input} type="email" required maxLength={254} value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} placeholder="supplier@example.com" />
                    </label>
                    <label className={s.field} style={{ marginTop: "10px" }}>
                      Subject
                      <input className={s.input} required maxLength={150} value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} />
                    </label>
                    <label className={s.field} style={{ marginTop: "10px" }}>
                      Message
                      <textarea className={s.input} required maxLength={4000} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
                    </label>
                    {!p.gmailConnected && (
                      <p className={s.warnBox} style={{ marginTop: "10px" }}>
                        Gmail is not connected.{" "}
                        <Link className={s.link} href={`/app/w/${workspace.id}/connections`}>
                          Connect Gmail in Integrations
                        </Link>
                        , then come back.
                      </p>
                    )}
                    <div className={s.formButtons}>
                      <button type="submit" className={`${s.btn} ${s.btnDark}`} disabled={busy === "send" || !p.gmailConnected}>
                        <Mail size={14} aria-hidden="true" /> Send for approval
                      </button>
                      {autoSend && (
                        <button
                          type="button"
                          className={`${s.btn} ${s.btnPrimary}`}
                          disabled={busy === "auto" || !p.gmailConnected}
                          onClick={() =>
                            void act<{ sentToday: number }>("auto", { action: "sendEnquiryNow", message: draft }, (res) => {
                              setDraft(null);
                              setNote({ kind: "ok", text: `Enquiry sent from your Gmail (auto-send is on). ${res.sentToday} of 10 sent today. It is in your morning brief.` });
                            })
                          }
                        >
                          <Mail size={14} aria-hidden="true" /> Send now
                        </button>
                      )}
                      {autoSend && (
                        <button
                          type="button"
                          className={`${s.btn} ${s.btnLight}`}
                          disabled={busy === "saveEnq"}
                          onClick={() =>
                            void act("saveEnq", { action: "saveEnquiry", message: draft }, () => {
                              setDraft(null);
                              setNote({ kind: "ok", text: "Saved. The daily run will send this enquiry (questions only, max 10 a day)." });
                            })
                          }
                        >
                          Save for the daily run
                        </button>
                      )}
                      <button type="button" className={`${s.btn} ${s.btnLight}`} onClick={() => setDraft(null)}>
                        Cancel
                      </button>
                    </div>
                    {autoSend && (
                      <p className={s.small} style={{ margin: "8px 0 0" }}>
                        Send now works for questions only (max 10 a day). A message about an order or payment is stopped and must go for approval.
                      </p>
                    )}
                  </form>
                )}
                {p.supplierMessages.filter((m) => m.status !== "DRAFT").length > 0 && (
                  <ul className={s.list} style={{ marginTop: "10px" }}>
                    {p.supplierMessages
                      .filter((m) => m.status !== "DRAFT")
                      .map((m) => (
                        <li key={m.id} className={s.small}>
                          {m.status === "WAITING_APPROVAL"
                            ? `To ${m.toEmail}: waiting in Approvals since ${m.at.slice(0, 10)}.`
                            : m.status === "SENT"
                              ? `To ${m.toEmail}: sent ${m.at.slice(0, 10)}.`
                              : m.status === "BLOCKED"
                                ? `To ${m.toEmail}: not sent automatically (${m.at.slice(0, 10)}).`
                                : `To ${m.toEmail}: failed (${m.at.slice(0, 10)}).`}
                        </li>
                      ))}
                  </ul>
                )}
              </section>

              <section className={s.card} aria-label="Supplier order">
                <h2 className={s.h2}>Supplier order</h2>
                <p className={s.noteCard} style={{ marginTop: 0 }}>
                  NEXUS drafts the order with the amount. It goes to Approvals, and you pay the supplier yourself. NEXUS never pays.
                </p>
                {d.suppliers.some((x) => x.status === "seen_on_page" && x.priceSgd !== null) ? (
                  <div className={s.filters}>
                    <label className={`${s.field} ${s.wide}`}>
                      Supplier
                      <select className={s.input} value={offerIndex} onChange={(e) => setOrderPick({ ...orderPick, supplierIndex: Number(e.target.value) })}>
                        {d.suppliers.map((x, i) =>
                          x.status === "seen_on_page" && x.priceSgd !== null ? (
                            <option key={i} value={i}>
                              {x.source}: {sgd(x.priceSgd)} {x.title ? `(${x.title.slice(0, 40)})` : ""}
                            </option>
                          ) : null
                        )}
                      </select>
                    </label>
                    <label className={s.field}>
                      Quantity
                      <input className={s.input} type="number" min={1} max={100000} step={1} value={orderPick.quantity} onChange={(e) => setOrderPick({ ...orderPick, quantity: Number(e.target.value) })} />
                    </label>
                    <div className={s.field}>
                      <span>&nbsp;</span>
                      <button
                        type="button"
                        className={`${s.btn} ${s.btnLight}`}
                        disabled={busy === "order"}
                        onClick={() => void act<{ id: string; amountSgd: number; body: string; subject: string }>("order", { action: "draftOrder", supplierIndex: offerIndex, quantity: orderPick.quantity }, (res) => setOrder({ ...res, to: "" }))}
                      >
                        Draft order
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className={s.small}>No supplier price was seen on a page for this product, so NEXUS cannot work out an order amount.</p>
                )}
                {order && (
                  <form
                    style={{ marginTop: "12px" }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      void act("sendOrder", { action: "sendOrder", orderId: order.id, to: order.to }, () => {
                        setOrder(null);
                        setNote({ kind: "ok", text: "Order is waiting in Approvals. Nothing is sent until you press Approve, and you pay the supplier yourself.", href: `/app/w/${workspace.id}/approvals`, hrefText: "Open Approvals" });
                      });
                    }}
                  >
                    <p className={s.noteCard}>
                      <strong>Amount: {sgd(order.amountSgd)}</strong> before shipping. {order.subject}
                    </p>
                    <pre className={s.small} style={{ whiteSpace: "pre-wrap", fontFamily: "inherit" }}>
                      {order.body}
                    </pre>
                    <label className={s.field}>
                      Supplier email
                      <input className={s.input} type="email" required maxLength={254} value={order.to} onChange={(e) => setOrder({ ...order, to: e.target.value })} />
                    </label>
                    <div className={s.formButtons}>
                      <button type="submit" className={`${s.btn} ${s.btnDark}`} disabled={busy === "sendOrder" || !p.gmailConnected}>
                        <Mail size={14} aria-hidden="true" /> Send order for approval
                      </button>
                    </div>
                  </form>
                )}
              </section>

              {d.risks.length > 0 && (
                <section className={s.card} aria-label="Risks">
                  <h2 className={s.h2}>Risks</h2>
                  <ul className={s.list}>
                    {d.risks.map((r) => (
                      <li key={r.text}>
                        <strong>{r.severity}:</strong> {r.text} <BasisTag basis={r.basis as Basis} url={r.url} />
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {d.notChecked.length > 0 && (
                <section className={s.card} aria-label="Not checked">
                  <h2 className={s.h2}>Not checked</h2>
                  <ul className={s.list}>
                    {d.notChecked.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          </div>
        )}
        {p && pending && (
          <section className={`${s.card} ${s.empty}`}>
            <p className={s.noteCard} style={{ margin: 0 }}>
              Research pending. NEXUS shows no prices, costs or scores for this product until real research is loaded.
            </p>
          </section>
        )}
      </main>
    </div>
  );
}
