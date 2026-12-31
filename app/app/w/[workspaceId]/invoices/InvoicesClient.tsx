"use client";

import { startPageRequest } from "@/components/nexus/start-page-request";

import { errorMessage } from "@/lib/error-message";
import { invoiceTotal } from "@/lib/nexus/invoices/amounts";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, Download, FileText, Plus, QrCode, Receipt, Sparkles, Trash2 } from "lucide-react";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import WorkspaceSubpageHeader from "@/components/nexus/WorkspaceSubpageHeader";
import { NexusButton, useNexusToast } from "@/components/nexus/ui";
import { card, grid, hint, input, label, FLAG_COLOR } from "@/components/nexus/safety/styles";

interface Settings {
  businessName: string;
  proxyType: "MOBILE" | "UEN";
  proxyValue: string;
  address: string | null;
  prefix: string;
}

interface Item {
  description: string;
  quantity: number | string;
  unitPrice: number | string;
}

interface Invoice {
  id: string;
  number: string;
  customerName: string;
  customerContact: string | null;
  payee: Settings | null;
  items: Array<{ description: string; quantity: number; unitPrice: number }>;
  total: number;
  issuedOn: string;
  dueOn: string;
  status: "UNPAID" | "PAID" | "CANCELLED";
  paidOn: string | null;
  due: { level: "ok" | "soon" | "overdue"; text: string };
}

interface InvoicePage {
  settings: Settings | null;
  invoices: Invoice[];
  page: number;
  pages: number;
  summary: { unpaidCount: number; overdueCount: number; owed: number };
}

const money = (n: number) => `$${n.toLocaleString("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || "NEXUS could not do that. Please try again.");
  return data;
}

async function download(url: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || "The file could not be made.");
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") || "")?.[1] || "invoice";
  const href = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

function SettingsForm({ initial, busy, onSave }: { initial: Settings | null; busy: boolean; onSave: (s: Record<string, unknown>) => void }) {
  const [d, setD] = useState({
    businessName: initial?.businessName ?? "",
    proxyType: initial?.proxyType ?? "MOBILE",
    proxyValue: initial?.proxyValue ?? "",
    address: initial?.address ?? "",
    prefix: initial?.prefix ?? "INV-",
  });
  const set = (p: Partial<typeof d>) => setD((o) => ({ ...o, ...p }));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(d);
      }}
    >
      <div style={grid}>
        <label style={label}>
          Your name or business name (shown in the payer&apos;s bank app)
          <input style={input} required maxLength={80} value={d.businessName} onChange={(e) => set({ businessName: e.target.value })} />
        </label>
        <label style={label}>
          PayNow to
          <select style={input} value={d.proxyType} onChange={(e) => set({ proxyType: e.target.value as Settings["proxyType"] })}>
            <option value="MOBILE">My mobile number</option>
            <option value="UEN">My business UEN</option>
          </select>
        </label>
        <label style={label}>
          {d.proxyType === "MOBILE" ? "Mobile number (registered for PayNow)" : "UEN (registered for PayNow)"}
          <input style={input} required maxLength={20} value={d.proxyValue} onChange={(e) => set({ proxyValue: e.target.value })} placeholder={d.proxyType === "MOBILE" ? "9123 4567" : "201234567A"} />
        </label>
        <label style={label}>
          Invoice number starts with
          <input style={input} maxLength={10} value={d.prefix} onChange={(e) => set({ prefix: e.target.value })} />
        </label>
        <label style={{ ...label, gridColumn: "1 / -1" }}>
          Address on the invoice (optional)
          <input style={input} maxLength={200} value={d.address} onChange={(e) => set({ address: e.target.value })} />
        </label>
      </div>
      <p style={{ ...hint, marginTop: "10px" }}>
        Customers pay straight into this PayNow from their bank app. NEXUS never touches the money. Make sure this number or UEN is registered for PayNow with your bank. Changes apply only to new invoices. To change a payment destination, cancel the unpaid invoice and issue a replacement.
      </p>
      <div style={{ marginTop: "12px" }}>
        <NexusButton type="submit" variant="primary" size="sm" loading={busy}>
          Save PayNow details
        </NexusButton>
      </div>
    </form>
  );
}

function InvoiceForm({ busy, onSave, onCancel }: { busy: boolean; onSave: (inv: Record<string, unknown>) => void; onCancel: () => void }) {
  const [customerName, setCustomerName] = useState("");
  const [customerContact, setCustomerContact] = useState("");
  const [dueInDays, setDueInDays] = useState("14");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<Item[]>([{ description: "", quantity: 1, unitPrice: "" }]);
  const setItem = (i: number, p: Partial<Item>) => setItems((all) => all.map((it, n) => (n === i ? { ...it, ...p } : it)));
  const total = invoiceTotal(items.map((it) => ({ quantity: Number(it.quantity), unitPrice: Number(it.unitPrice) })));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ customerName, customerContact: customerContact || undefined, dueInDays: Number(dueInDays) || 0, notes: notes || undefined, items });
      }}
    >
      <div style={grid}>
        <label style={label}>
          Customer
          <input style={input} required maxLength={120} value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
        </label>
        <label style={label}>
          Customer email or phone (optional)
          <input style={input} maxLength={120} value={customerContact} onChange={(e) => setCustomerContact(e.target.value)} />
        </label>
        <label style={label}>
          Due in (days)
          <input style={input} type="number" required min={0} max={365} value={dueInDays} onChange={(e) => setDueInDays(e.target.value)} />
        </label>
      </div>
      <div style={{ display: "grid", gap: "8px", marginTop: "12px" }}>
        {items.map((it, i) => (
          <div key={i} style={{ display: "grid", gap: "8px", gridTemplateColumns: "minmax(0,4fr) minmax(60px,1fr) minmax(90px,1.4fr) 32px", alignItems: "end" }}>
            <label style={label}>
              {i === 0 ? "What you charge for" : ""}
              <input style={input} required maxLength={200} value={it.description} onChange={(e) => setItem(i, { description: e.target.value })} aria-label={`Item ${i + 1}`} />
            </label>
            <label style={label}>
              {i === 0 ? "Qty" : ""}
              <input style={input} type="number" min={0.01} max={100000} step="any" required value={it.quantity} onChange={(e) => setItem(i, { quantity: e.target.value })} aria-label={`Quantity ${i + 1}`} />
            </label>
            <label style={label}>
              {i === 0 ? "Price each ($)" : ""}
              <input style={input} type="number" min={0} max={999999.99} step="0.01" required value={it.unitPrice} onChange={(e) => setItem(i, { unitPrice: e.target.value })} aria-label={`Price ${i + 1}`} />
            </label>
            <button type="button" aria-label={`Remove item ${i + 1}`} disabled={items.length === 1} onClick={() => setItems((all) => all.filter((_, n) => n !== i))} style={{ background: "none", border: 0, color: "#94a3b8", cursor: "pointer", paddingBottom: "8px" }}>
              <Trash2 size={14} />
            </button>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "10px", flexWrap: "wrap", gap: "8px" }}>
        <NexusButton type="button" variant="ghost" size="sm" disabled={items.length >= 50 || busy} icon={<Plus size={13} />} onClick={() => setItems((all) => [...all, { description: "", quantity: 1, unitPrice: "" }])}>
          Add a line
        </NexusButton>
        <strong style={{ color: "#f8fafc", fontSize: "14px" }}>Total {money(total)}</strong>
      </div>
      <label style={{ ...label, marginTop: "10px" }}>
        Note on the invoice (optional)
        <input style={input} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <div style={{ display: "flex", gap: "8px", marginTop: "14px" }}>
        <NexusButton type="submit" variant="primary" size="sm" loading={busy}>
          Make invoice
        </NexusButton>
        <NexusButton type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </NexusButton>
      </div>
    </form>
  );
}

export default function InvoicesClient({ workspace }: { workspace: WorkspaceViewModel }) {
  const { addToast } = useNexusToast();
  const base = `/api/workspaces/${workspace.id}/invoices`;
  const canEditSettings = ["OWNER", "ADMIN", "MANAGER"].includes(workspace.role);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<(InvoicePage & { filter: string }) | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editingSettings, setEditingSettings] = useState(false);
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState<"UNPAID" | "ALL">("UNPAID");

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const data = await api<InvoicePage>(`${base}?filter=${filter}&page=${page}`, { signal });
      if (signal?.aborted) return;
      setResult({ ...data, filter });
      setPage(data.page);
      setLoadError(null);
    } catch (err) {
      if (!signal?.aborted) setLoadError(errorMessage(err));
    }
  }, [base, filter, page]);

  useEffect(() => {
    return startPageRequest(signal => void load(signal));
  }, [load]);

  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await work();
      await load();
      addToast({ type: "success", title: done });
      return true;
    } catch (err) {
      addToast({ type: "error", title: "Not saved", description: errorMessage(err) });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const get = async (url: string) => {
    try {
      await download(url);
    } catch (err) {
      addToast({ type: "error", title: "Not downloaded", description: errorMessage(err) });
    }
  };

  const settings = result?.settings;
  const needsSettings = result !== null && !settings;
  const loading = result?.page !== page || result.filter !== filter;
  const { owed, unpaidCount, overdueCount } = result?.summary ?? { owed: 0, unpaidCount: 0, overdueCount: 0 };
  const shown = loading ? [] : result.invoices;

  return (
    <div className="workspace-subpage-layout">
      <WorkspaceSubpageHeader workspace={workspace} activeTab="invoices" />
      <main className="subpage-content" style={{ maxWidth: "1000px" }}>
        <h1 style={{ fontSize: "24px", fontWeight: 600, color: "#f8fafc", margin: "0 0 6px", display: "flex", alignItems: "center", gap: "10px" }}>
          <Receipt size={22} color="#a78bfa" /> Invoices with PayNow QR
        </h1>
        <p style={{ color: "#94a3b8", fontSize: "14px", margin: "0 0 20px", maxWidth: "680px" }}>
          Make an invoice, send it to your customer yourself, and they pay by scanning the PayNow QR. NEXUS reminds you who hasn&apos;t paid.
        </p>

        {loadError && (
          <div role="alert" style={{ color: "#f87171", fontSize: "13px", marginBottom: "16px", display: "flex", gap: "8px", alignItems: "center" }}>
            <AlertCircle size={14} /> {loadError}
            <NexusButton size="sm" variant="ghost" onClick={() => void load()}>Retry</NexusButton>
          </div>
        )}

        {needsSettings && !canEditSettings && <p style={hint}>Ask a workspace owner, administrator or manager to add PayNow details before issuing invoices.</p>}
        {canEditSettings && (needsSettings || editingSettings) && (
          <section style={{ ...card, marginBottom: "18px", borderColor: "rgba(167,139,250,0.4)" }} aria-label="PayNow details">
            <h2 style={{ fontSize: "15px", color: "#f8fafc", margin: "0 0 12px" }}>{needsSettings ? "First, your PayNow details" : "Your PayNow details"}</h2>
            <SettingsForm
              initial={settings ?? null}
              busy={busy}
              onSave={(s) =>
                void run(() => api(base, { method: "POST", body: JSON.stringify({ settings: s }) }), "PayNow details saved").then((ok) => ok && setEditingSettings(false))
              }
            />
          </section>
        )}

        {settings && !editingSettings && (
          <>
            <div style={{ display: "grid", gap: "18px", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))", marginBottom: "18px" }}>
              <section style={card} aria-label="Still owed">
                <div style={{ fontSize: "12px", color: "#94a3b8" }}>Still owed to you</div>
                <div style={{ fontSize: "26px", color: "#f8fafc", fontWeight: 600, margin: "4px 0" }}>{money(owed)}</div>
                <div style={{ fontSize: "12px", color: overdueCount > 0 ? FLAG_COLOR.overdue : "#94a3b8" }}>
                  {unpaidCount} unpaid{overdueCount ? `, ${overdueCount} overdue` : ""}
                </div>
              </section>
              <section style={card} aria-label="Pays to">
                <div style={{ fontSize: "12px", color: "#94a3b8" }}>New invoices pay to</div>
                <div style={{ fontSize: "14px", color: "#f8fafc", margin: "6px 0" }}>
                  {settings.businessName}, PayNow {settings.proxyType === "UEN" ? `UEN ${settings.proxyValue}` : settings.proxyValue}
                </div>
                {canEditSettings && <button type="button" onClick={() => setEditingSettings(true)} style={{ background: "none", border: 0, padding: 0, color: "#4ecdc4", cursor: "pointer", fontSize: "12px", textDecoration: "underline" }}>
                  Change PayNow details
                </button>}
              </section>
            </div>

            <section style={card} aria-label="Invoices">
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "14px", alignItems: "center" }}>
                <NexusButton variant="primary" size="sm" icon={<Plus size={13} />} onClick={() => setAdding(true)}>
                  New invoice
                </NexusButton>
                <Link href={`/app/w/${workspace.id}?ask=${encodeURIComponent("Make an invoice for Tan Bakery: 2 cakes at $45 each, due in 7 days")}`} className="nexus-btn nexus-btn-secondary nexus-btn-sm" style={{ textDecoration: "none" }}>
                  <span className="nexus-btn-content">
                    <span className="nexus-btn-icon-slot nexus-btn-icon-left">
                      <Sparkles size={13} />
                    </span>
                    Ask NEXUS to make one
                  </span>
                </Link>
                <span style={{ flex: 1 }} />
                <select aria-label="Show" style={{ ...input, width: "auto" }} value={filter} disabled={busy} onChange={(e) => { setPage(1); setFilter(e.target.value as "UNPAID" | "ALL"); }}>
                  <option value="UNPAID">Unpaid</option>
                  <option value="ALL">All invoices</option>
                </select>
              </div>

              {adding && (
                <div style={{ border: "1px solid rgba(78,205,196,0.35)", borderRadius: "12px", padding: "14px", marginBottom: "14px" }}>
                  <InvoiceForm
                    busy={busy}
                    onCancel={() => setAdding(false)}
                    onSave={(inv) => void run(() => api(base, { method: "POST", body: JSON.stringify({ invoice: inv }) }), "Invoice made").then((ok) => { if (ok) { setAdding(false); setPage(1); } })}
                  />
                </div>
              )}

              {result && result.pages > 1 && !loading && (
                <nav aria-label="Invoice pages" style={{ display: "flex", gap: "12px", alignItems: "center", marginBottom: "12px" }}>
                  <NexusButton size="sm" variant="ghost" disabled={busy || page <= 1} onClick={() => setPage(page - 1)}>Previous</NexusButton>
                  <span style={hint}>Page {page} of {result.pages}</span>
                  <NexusButton size="sm" variant="ghost" disabled={busy || page >= result.pages} onClick={() => setPage(page + 1)}>Next</NexusButton>
                </nav>
              )}
              {loading && !loadError && <p style={hint}>Loading invoices…</p>}
              {!loading && !loadError && shown.length === 0 && !adding && <p style={hint}>{filter === "UNPAID" ? "Nobody owes you anything right now." : "No invoices yet."}</p>}

              <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                {shown.map((inv) => (
                  <li key={inv.id} style={{ borderTop: "1px solid rgba(255,255,255,0.06)", padding: "12px 0", display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", alignItems: "center" }}>
                    <div style={{ flex: "1 1 240px" }}>
                      <div style={{ color: "#f8fafc", fontSize: "14px" }}>
                        {inv.number} · {inv.customerName} · {money(inv.total)}
                      </div>
                      <div style={{ fontSize: "12px", color: FLAG_COLOR[inv.due.level] }}>{inv.due.text}</div>
                      {!inv.payee && <div style={hint}>No original PayNow details. Verify the issued copy before replacing this invoice.</div>}
                      {inv.payee && (inv.payee.proxyValue !== settings.proxyValue || inv.payee.businessName !== settings.businessName) && (
                        <div style={hint}>Issued to pay {inv.payee.businessName} · {inv.payee.proxyValue}</div>
                      )}
                    </div>
                    <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                      {inv.status === "UNPAID" && (
                        <>
                          <NexusButton variant="ghost" size="sm" disabled={busy} onClick={() => void run(() => api(`${base}/${inv.id}`, { method: "PATCH", body: JSON.stringify({ status: "PAID" }) }), `${inv.number} marked paid`)}>
                            Mark paid
                          </NexusButton>
                          <NexusButton variant="ghost" size="sm" disabled={!inv.payee} icon={<QrCode size={13} />} onClick={() => void get(`${base}/${inv.id}?format=png`)}>
                            QR only
                          </NexusButton>
                        </>
                      )}
                      <NexusButton variant="ghost" size="sm" disabled={!inv.payee} icon={<FileText size={13} />} onClick={() => void get(`${base}/${inv.id}?format=docx`)}>
                        Word
                      </NexusButton>
                      {inv.status === "UNPAID" && (
                        <NexusButton variant="ghost" size="sm" disabled={busy} onClick={() => void run(() => api(`${base}/${inv.id}`, { method: "PATCH", body: JSON.stringify({ status: "CANCELLED" }) }), `${inv.number} cancelled`)}>
                          Cancel
                        </NexusButton>
                      )}
                      {inv.status !== "UNPAID" && (
                        <NexusButton
                          variant="ghost"
                          size="sm"
                          icon={<Trash2 size={13} />}
                          disabled={busy}
                          onClick={() => {
                            if (window.confirm(`Delete ${inv.number}? This cannot be undone.`)) void run(() => api(`${base}/${inv.id}`, { method: "DELETE" }), "Deleted");
                          }}
                        >
                          Delete
                        </NexusButton>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
            <p style={{ ...hint, marginTop: "14px", display: "flex", gap: "6px", alignItems: "center" }}>
              <Download size={12} /> NEXUS doesn&apos;t send invoices for you. Download the Word file or the QR and send it on email or WhatsApp. Unpaid invoices show in your morning brief and on Telegram.
            </p>
          </>
        )}
      </main>
    </div>
  );
}
