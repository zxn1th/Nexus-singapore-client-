"use client";

import { startPageRequest } from "../start-page-request";

import { useCallback, useEffect, useState } from "react";
import { Lock } from "lucide-react";
import type { ListingView, ReaSettingsView } from "@/lib/nexus/real-estate/service";
import type { BrainListingSuggestion } from "@/lib/nexus/real-estate/brain";
import { DEFAULT_SCORING, PROPERTY_TYPES, PROPERTY_TYPE_LABEL, sgd, type PropertyType } from "@/lib/nexus/real-estate/rules";
import { card, grid, hint, input, label } from "@/components/nexus/safety/styles";
import { useNexusToast } from "@/components/nexus/ui";
import { DemoTag, Notice, Tag, dangerBtn, disabled, errorText, ghostBtn, h2, primaryBtn, reaGet, reaPost, row } from "./shared";

interface SettingsResponse {
  settings: ReaSettingsView;
  agents: Array<{ userId: string | null; name: string }>;
  gmailConnected: boolean;
  canManage: boolean;
}
interface ListingDraft {
  title: string;
  propertyType: PropertyType;
  area: string;
  price: string;
  bedrooms: string;
  notes: string;
  brainKey?: string;
}
const EMPTY_LISTING: ListingDraft = { title: "", propertyType: "CONDO", area: "", price: "", bedrooms: "", notes: "" };
const whole = (text: string) => (text.trim() === "" ? null : Number(text.replace(/[,\s]/g, "")));

export default function SettingsTab({ workspaceId, onChanged }: { workspaceId: string; onChanged: () => void }) {
  const { addToast } = useNexusToast();
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [listings, setListings] = useState<ListingView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [scoring, setScoring] = useState(DEFAULT_SCORING);
  const [rate, setRate] = useState("");
  const [profile, setProfile] = useState({ agentName: "", agency: "", areas: "", tone: "" });
  const [extra, setExtra] = useState("");
  const [listing, setListing] = useState<ListingDraft>(EMPTY_LISTING);
  const [suggestions, setSuggestions] = useState<BrainListingSuggestion[] | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const [s, l] = await Promise.all([reaGet<SettingsResponse>(workspaceId, "settings", {}, signal), reaGet<{ listings: ListingView[] }>(workspaceId, "listings", {}, signal)]);
      if (signal?.aborted) return;
      setData(s);
      setListings(l.listings);
      setScoring(s.settings.scoring);
      setRate(s.settings.commissionRate === null ? "" : String(s.settings.commissionRate));
      setProfile(s.settings.profile);
      setExtra(s.settings.extraAgents.join(", "));
      setError(null);
    } catch (err) {
      if (signal?.aborted) return;
      setError(errorText(err));
    }
  }, [workspaceId]);
  useEffect(() => {
    return startPageRequest(signal => void load(signal));
  }, [load]);

  const run = async <T,>(body: Record<string, unknown>, done: string, after?: (res: T) => void) => {
    setBusy(true);
    try {
      const res = await reaPost<T>(workspaceId, body);
      after?.(res);
      if (done) addToast({ type: "success", title: done });
      await load();
      onChanged();
    } catch (err) {
      addToast({ type: "error", title: "Not saved", description: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const canManage = data?.canManage === true;
  const total = scoring.budget + scoring.readiness + scoring.payment;
  const num = (v: string) => (v === "" ? 0 : Math.round(Number(v)));
  const locked = !canManage || busy;

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      {error && <Notice tone="error">{error}</Notice>}
      {data && !canManage && (
        <Notice>
          <Lock size={12} style={{ verticalAlign: "-1px" }} /> Only the owner or an admin can change the scoring rules, the commission rate and the agent profile. You can add and remove listings.
        </Notice>
      )}

      <section style={card} aria-label="My listings">
        <h2 style={h2}>My listings ({listings.length})</h2>
        <p style={{ ...hint, marginBottom: "10px" }}>Buyers are matched only to these. Messages may only quote a price from this list. You type every price yourself: NEXUS never sets or suggests one.</p>
        <ul style={{ listStyle: "none", margin: "0 0 12px", padding: 0 }}>
          {listings.map((l) => (
            <li key={l.id} style={{ ...row, justifyContent: "space-between", borderTop: "1px solid rgba(255,255,255,0.06)", padding: "8px 0" }}>
              <span style={{ fontSize: "13px", color: "#e2e8f0" }}>
                {l.title} {l.isDemo && <DemoTag />} {l.source === "BRAIN" && <Tag>From NEXUS Brain</Tag>}
                <span style={{ ...hint, display: "block" }}>
                  {PROPERTY_TYPE_LABEL[l.propertyType]} · {l.area} · {sgd(l.priceSgd)}
                  {l.bedrooms ? ` · ${l.bedrooms} bedrooms` : ""}
                </span>
              </span>
              {!l.isDemo && (
                <button type="button" style={disabled(dangerBtn, busy)} disabled={busy} onClick={() => window.confirm(`Remove "${l.title}" from your listings?`) && void run({ action: "removeListing", id: l.id }, "Listing removed")}>
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
        <form
          style={{ display: "grid", gap: "12px" }}
          onSubmit={(e) => {
            e.preventDefault();
            void run({ action: "addListing", fromBrain: Boolean(listing.brainKey), listing: { title: listing.title, propertyType: listing.propertyType, area: listing.area, priceSgd: whole(listing.price) ?? 0, bedrooms: whole(listing.bedrooms), notes: listing.notes } }, "Listing added", () => {
              if (listing.brainKey) setSuggestions((s) => (s || []).filter((x) => x.key !== listing.brainKey));
              setListing(EMPTY_LISTING);
            });
          }}
        >
          <div style={grid}>
            <label style={label}>
              Short name
              <input style={input} required maxLength={80} value={listing.title} onChange={(e) => setListing({ ...listing, title: e.target.value })} />
            </label>
            <label style={label}>
              Property type
              <select style={input} value={listing.propertyType} onChange={(e) => setListing({ ...listing, propertyType: e.target.value as PropertyType })}>
                {PROPERTY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {PROPERTY_TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
            </label>
            <label style={label}>
              Area
              <input style={input} required maxLength={80} value={listing.area} onChange={(e) => setListing({ ...listing, area: e.target.value })} />
            </label>
            <label style={label}>
              Your asking price (SGD)
              <input style={input} required inputMode="numeric" pattern="[0-9, ]+" value={listing.price} onChange={(e) => setListing({ ...listing, price: e.target.value })} />
            </label>
            <label style={label}>
              Bedrooms (optional)
              <input style={input} inputMode="numeric" pattern="[0-9]*" value={listing.bedrooms} onChange={(e) => setListing({ ...listing, bedrooms: e.target.value })} />
            </label>
          </div>
          <div style={row}>
            <button type="submit" style={disabled(primaryBtn, busy)} disabled={busy}>
              {listing.brainKey ? "Save this listing" : "Add listing"}
            </button>
            <button
              type="button"
              style={disabled(ghostBtn, busy)}
              disabled={busy}
              onClick={() =>
                void run<{ suggestions: BrainListingSuggestion[] }>({ action: "brainListings" }, "", (res) => {
                  setSuggestions(res.suggestions);
                  if (res.suggestions.length === 0) addToast({ type: "info", title: "Nothing found", description: "NEXUS Brain has no file that reads like a property listing." });
                })
              }
            >
              Import from NEXUS Brain
            </button>
          </div>
        </form>
        {suggestions && suggestions.length > 0 && (
          <div style={{ marginTop: "12px" }}>
            <h3 style={h2}>Found in NEXUS Brain</h3>
            <p style={{ ...hint, marginBottom: "8px" }}>Press Use this to fill the form above, correct it, then save. Nothing is added until you save it.</p>
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "8px" }}>
              {suggestions.map((s) => (
                <li key={s.key} style={{ borderTop: "1px solid rgba(255,255,255,0.06)", paddingTop: "8px" }}>
                  <p style={{ color: "#e2e8f0", fontSize: "13px", margin: 0 }}>{s.documentTitle}</p>
                  <p style={hint}>{s.excerpt}</p>
                  <button type="button" style={{ ...ghostBtn, marginTop: "6px" }} onClick={() => setListing({ title: s.suggested.title, propertyType: s.suggested.propertyType || "CONDO", area: s.suggested.area, price: s.suggested.priceSgd ? String(s.suggested.priceSgd) : "", bedrooms: "", notes: "", brainKey: s.key })}>
                    Use this
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section style={card} aria-label="Scoring rules">
        <h2 style={h2}>Buyer scoring rules</h2>
        <p style={{ ...hint, marginBottom: "10px" }}>Example rules to test. They are not advice on which buyer to serve. The three parts must add up to 100. Saving re-scores every lead.</p>
        <div style={grid}>
          {(["budget", "readiness", "payment"] as const).map((k) => (
            <label key={k} style={label}>
              {k === "budget" ? "Budget match (points)" : k === "readiness" ? "Readiness: timeline and purpose (points)" : "Payment readiness (points)"}
              <input style={input} type="number" min={0} max={100} disabled={locked} value={scoring[k]} onChange={(e) => setScoring({ ...scoring, [k]: num(e.target.value) })} />
            </label>
          ))}
          <label style={label}>
            HOT from (score)
            <input style={input} type="number" min={1} max={100} disabled={locked} value={scoring.hot} onChange={(e) => setScoring({ ...scoring, hot: num(e.target.value) })} />
          </label>
          <label style={label}>
            WARM from (score)
            <input style={input} type="number" min={0} max={99} disabled={locked} value={scoring.warm} onChange={(e) => setScoring({ ...scoring, warm: num(e.target.value) })} />
          </label>
        </div>
        <p style={{ ...hint, marginTop: "8px", color: total === 100 && scoring.warm < scoring.hot ? "#94a3b8" : "#f87171" }}>
          The three parts add up to {total}. {total !== 100 ? "They must add up to 100. " : ""}
          {scoring.warm >= scoring.hot ? "The WARM score must be lower than the HOT score." : `COLD is any score under ${scoring.warm}.`}
        </p>
        {canManage && (
          <div style={{ ...row, marginTop: "10px" }}>
            <button type="button" style={disabled(primaryBtn, busy || total !== 100 || scoring.warm >= scoring.hot)} disabled={busy || total !== 100 || scoring.warm >= scoring.hot} onClick={() => void run({ action: "saveSettings", settings: { scoring } }, "Scoring rules saved")}>
              Save scoring rules
            </button>
            <button type="button" style={ghostBtn} onClick={() => setScoring(DEFAULT_SCORING)}>
              Back to the example (40 / 35 / 25)
            </button>
          </div>
        )}
      </section>

      <section style={card} aria-label="Commission estimate">
        <h2 style={h2}>Commission estimate</h2>
        <p style={{ ...hint, marginBottom: "10px" }}>Type your own rate to see an estimate on the Dashboard. It adds up the budgets of your HOT and WARM leads and applies your rate. It is a rough guide, not a forecast. Leave it empty to show no estimate.</p>
        <div style={row}>
          <label style={{ ...label, maxWidth: "220px" }}>
            Your commission rate (%)
            <input style={input} inputMode="decimal" disabled={locked} value={rate} onChange={(e) => setRate(e.target.value)} placeholder="Not set" />
          </label>
          {canManage && (
            <button type="button" style={{ ...disabled(primaryBtn, busy), alignSelf: "flex-end" }} disabled={busy} onClick={() => {
              const typed = rate.trim();
              const value = typed === "" ? null : Number(typed);
              if (value !== null && (!Number.isFinite(value) || value < 0.01 || value > 20)) {
                addToast({ type: "error", title: "Rate not saved", description: "Type a number between 0.01 and 20, without the % sign." });
                return;
              }
              void run({ action: "saveSettings", settings: { commissionRate: value } }, value === null ? "Commission rate cleared" : "Commission rate saved");
            }}>
              Save rate
            </button>
          )}
        </div>
      </section>

      <section style={card} aria-label="Agent profile">
        <h2 style={h2}>Agent profile</h2>
        <p style={{ ...hint, marginBottom: "10px" }}>Used to word your messages. If an AI is set up in AI Setup, this profile and the lead&apos;s chat are sent to that AI service to write each draft.</p>
        <div style={grid}>
          <label style={label}>
            Your name
            <input style={input} maxLength={80} disabled={locked} value={profile.agentName} onChange={(e) => setProfile({ ...profile, agentName: e.target.value })} />
          </label>
          <label style={label}>
            Agency
            <input style={input} maxLength={80} disabled={locked} value={profile.agency} onChange={(e) => setProfile({ ...profile, agency: e.target.value })} />
          </label>
          <label style={label}>
            Areas you cover
            <input style={input} maxLength={200} disabled={locked} value={profile.areas} onChange={(e) => setProfile({ ...profile, areas: e.target.value })} />
          </label>
          <label style={label}>
            Tone of voice
            <input style={input} maxLength={200} disabled={locked} value={profile.tone} onChange={(e) => setProfile({ ...profile, tone: e.target.value })} placeholder="For example: warm and to the point" />
          </label>
        </div>
        <label style={{ ...label, marginTop: "12px" }}>
          Other agents who take visits (names, separated by commas)
          <input style={input} disabled={locked} value={extra} onChange={(e) => setExtra(e.target.value)} />
        </label>
        <p style={{ ...hint, marginTop: "6px" }}>Workspace members are already on the agent list: {data?.agents.filter((a) => a.userId).map((a) => a.name).join(", ") || "none"}.</p>
        {canManage && (
          <button
            type="button"
            style={{ ...disabled(primaryBtn, busy), marginTop: "10px" }}
            disabled={busy}
            onClick={() =>
              void run(
                {
                  action: "saveSettings",
                  settings: {
                    profile,
                    extraAgents: extra
                      .split(",")
                      .map((s) => s.trim())
                      .filter(Boolean),
                  },
                },
                "Profile saved"
              )
            }
          >
            Save profile
          </button>
        )}
      </section>
    </div>
  );
}
