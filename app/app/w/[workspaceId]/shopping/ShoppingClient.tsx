"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Check, ExternalLink, Plus, ShoppingCart, Trash2 } from "lucide-react";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import WorkspaceSubpageHeader from "@/components/nexus/WorkspaceSubpageHeader";
import { NexusButton } from "@/components/nexus/ui";
import { card, hint, input } from "@/components/nexus/safety/styles";

interface Item {
  id: string;
  name: string;
  quantity: string | null;
  done: boolean;
  fairPrice: string;
}

async function api(url: string, init?: RequestInit): Promise<{ items: Item[] }> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
  const data = (await res.json().catch(() => ({}))) as { items?: Item[]; error?: string };
  if (!res.ok) throw new Error(data.error || "NEXUS could not do that. Please try again.");
  return { items: data.items ?? [] };
}

/** A plain shopping list: add things, tick them off, open them on FairPrice. */
export default function ShoppingClient({ workspace }: { workspace: WorkspaceViewModel }) {
  const base = `/api/workspaces/${workspace.id}/shopping`;
  const [items, setItems] = useState<Item[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(
    async (init?: RequestInit) => {
      setError(null);
      try {
        const data = await api(base, init);
        setItems(data.items);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Something went wrong.");
      } finally {
        setLoaded(true);
      }
    },
    [base]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => void run(), 0);
    return () => window.clearTimeout(timer);
  }, [run]);

  const post = async (body: unknown) => {
    setBusy(true);
    await run({ method: "POST", body: JSON.stringify(body) });
    setBusy(false);
  };

  const add = async () => {
    const n = name.trim();
    if (!n) return;
    await post({ add: { name: n, quantity: quantity.trim() || undefined } });
    setName("");
    setQuantity("");
  };

  const toBuy = items.filter((i) => !i.done);
  const bought = items.filter((i) => i.done);

  const row = (i: Item) => (
    <li key={i.id} style={{ display: "flex", alignItems: "center", gap: "10px", padding: "10px 0", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
      <button
        type="button"
        onClick={() => void post({ tick: { id: i.id, done: !i.done } })}
        disabled={busy}
        aria-label={i.done ? `Put ${i.name} back on the list` : `Tick off ${i.name}`}
        style={{
          width: "22px",
          height: "22px",
          borderRadius: "6px",
          border: `1px solid ${i.done ? "#34d399" : "rgba(255,255,255,0.25)"}`,
          background: i.done ? "rgba(52,211,153,0.18)" : "transparent",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          color: "#34d399",
          flexShrink: 0,
          cursor: "pointer",
        }}
      >
        {i.done && <Check size={14} />}
      </button>
      <span style={{ flex: 1, minWidth: 0, color: i.done ? "#64748b" : "#f1f5f9", textDecoration: i.done ? "line-through" : "none", fontSize: "15px" }}>
        {i.name}
        {i.quantity && <span style={{ color: "#94a3b8", fontSize: "13px" }}> · {i.quantity}</span>}
      </span>
      {!i.done && (
        <a href={i.fairPrice} target="_blank" rel="noopener noreferrer" title={`Find ${i.name} on FairPrice`} style={{ color: "#4ecdc4", display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "12px" }}>
          FairPrice <ExternalLink size={12} />
        </a>
      )}
      <button type="button" onClick={() => void post({ remove: i.id })} disabled={busy} aria-label={`Remove ${i.name}`} title="Remove" style={{ color: "#94a3b8", cursor: "pointer" }}>
        <Trash2 size={15} />
      </button>
    </li>
  );

  return (
    <div className="workspace-subpage-layout">
      <WorkspaceSubpageHeader workspace={workspace} activeTab="today" />
      <main className="subpage-content" style={{ padding: "28px 36px", maxWidth: "760px", margin: "0 auto" }}>
        <h1 style={{ fontSize: "24px", fontWeight: 600, color: "#f8fafc", margin: "0 0 6px", display: "flex", alignItems: "center", gap: "10px" }}>
          <ShoppingCart size={22} color="#e879f9" /> Shopping list
        </h1>
        <p style={{ ...hint, fontSize: "14px", margin: "0 0 20px" }}>
          Type what you need to buy. You can also just tell NEXUS: &ldquo;add milk and eggs to my shopping list&rdquo;.
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
          style={{ ...card, display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center", marginBottom: "18px" }}
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="What do you need? e.g. Eggs"
            aria-label="Item to buy"
            maxLength={80}
            style={{ ...input, flex: "2 1 220px" }}
          />
          <input
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            placeholder="How many? (optional)"
            aria-label="How many"
            maxLength={30}
            style={{ ...input, flex: "1 1 140px" }}
          />
          <NexusButton type="submit" disabled={busy || !name.trim()}>
            <Plus size={14} /> Add
          </NexusButton>
        </form>

        {error && (
          <div role="alert" style={{ color: "#f87171", fontSize: "13px", marginBottom: "14px", display: "flex", gap: "8px", alignItems: "center" }}>
            <AlertCircle size={14} /> {error}
          </div>
        )}

        <section style={card} aria-label="Things to buy">
          <h2 style={{ fontSize: "15px", color: "#e2e8f0", margin: "0 0 4px" }}>To buy ({toBuy.length})</h2>
          {loaded && toBuy.length === 0 ? (
            <p style={{ ...hint, padding: "10px 0" }}>Nothing to buy right now.</p>
          ) : (
            <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>{toBuy.map(row)}</ul>
          )}
        </section>

        {bought.length > 0 && (
          <section style={{ ...card, marginTop: "14px" }} aria-label="Already bought">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 style={{ fontSize: "15px", color: "#e2e8f0", margin: 0 }}>Bought ({bought.length})</h2>
              <button type="button" onClick={() => void post({ clearDone: true })} disabled={busy} style={{ color: "#94a3b8", fontSize: "12px", cursor: "pointer" }}>
                Clear bought items
              </button>
            </div>
            <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>{bought.map(row)}</ul>
          </section>
        )}
      </main>
    </div>
  );
}
