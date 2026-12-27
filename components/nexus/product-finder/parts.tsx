"use client";

import Link from "next/link";
import { Bookmark, BookmarkCheck, ExternalLink } from "lucide-react";
import { BASIS_LABEL, sgd, type Basis, type Verdict } from "@/lib/nexus/product-finder/rules";
import type { ProductCardView } from "@/lib/nexus/product-finder/service";
import s from "./finder.module.css";

const BADGE: Record<Verdict, string> = { GO: s.badgeGO, TEST: s.badgeTEST, HOLD: s.badgeHOLD, SKIP: s.badgeSKIP };
const PILL: Record<Verdict, string> = { GO: s.pillGO, TEST: s.pillTEST, HOLD: s.pillHOLD, SKIP: s.pillSKIP };
const TAG: Record<Basis, string> = { observed: s.tagObserved, search_snippet_only: s.tagSnippet, estimate: s.tagEstimate, not_checked: s.tagNotChecked };

export function ScoreBadge({ score, verdict, large }: { score: number | null; verdict: Verdict | null; large?: boolean }) {
  if (score === null || !verdict) {
    return (
      <div className={`${s.badge} ${s.badgePending} ${large ? s.badgeLg : ""}`} role="img" aria-label="Score: research pending">
        ?
      </div>
    );
  }
  return (
    <div className={`${s.badge} ${BADGE[verdict]} ${large ? s.badgeLg : ""}`} role="img" aria-label={`Score ${score} out of 100`}>
      {score}
      <span>/100</span>
    </div>
  );
}

export function VerdictPill({ label, verdict }: { label: string | null; verdict: Verdict | null }) {
  return <span className={`${s.verdictPill} ${verdict ? PILL[verdict] : s.pillPending}`}>{label || "Research pending"}</span>;
}

/** Every number says where it came from: Source (with its link), Search result only, Estimate or Not checked. */
export function BasisTag({ basis, url }: { basis: Basis | null | undefined; url?: string | null }) {
  const b: Basis = basis || "not_checked";
  if (url && b !== "not_checked") {
    return (
      <a className={`${s.tag} ${TAG[b]}`} href={url} target="_blank" rel="noreferrer noopener" title="Open the source page">
        {BASIS_LABEL[b]}
        <ExternalLink size={10} aria-hidden="true" />
      </a>
    );
  }
  return <span className={`${s.tag} ${TAG[b]}`}>{BASIS_LABEL[b]}</span>;
}

export function priceText(low: number | null, high: number | null): string {
  if (low === null || high === null) return "Not checked";
  return low === high ? sgd(low) : `${sgd(low)} to ${sgd(high)}`;
}

export function ProductCard({
  p,
  rank,
  workspaceId,
  onSave,
}: {
  p: ProductCardView;
  rank?: number;
  workspaceId: string;
  onSave: (id: string, saved: boolean) => void;
}) {
  const pending = p.status !== "READY";
  return (
    <article className={`${s.card} ${s.productCard}`}>
      <Link href={`/app/w/${workspaceId}/product-finder/${p.id}`} className={s.cardLink}>
        <div className={s.cardTop}>
          <ScoreBadge score={p.score} verdict={p.verdict} />
          <div style={{ minWidth: 0 }}>
            {rank !== undefined && <div className={s.rank}>#{rank}</div>}
            <h3 className={s.name}>{p.name}</h3>
            <p className={s.niche}>{p.niche}</p>
          </div>
        </div>
        <div className={s.row}>
          <VerdictPill label={p.verdictLabel} verdict={p.verdict} />
          {p.saturation && <span className={s.small}>Saturation: {p.saturation}</span>}
        </div>
        {pending ? (
          <p className={s.noteCard} style={{ margin: 0 }}>
            Research pending. No numbers are shown until real research is loaded.
          </p>
        ) : (
          <>
            <div className={s.row}>
              <span>
                SG price: <strong>{priceText(p.priceLow, p.priceHigh)}</strong>
              </span>
              <BasisTag basis={p.priceLow === null ? "not_checked" : (p.priceBasis as Basis)} />
            </div>
            <div className={s.row}>
              <span>
                Margin: <strong>{p.marginPct === null ? "Not checked" : `${p.marginPct}%`}</strong>
              </span>
              <BasisTag basis={p.marginPct === null ? "not_checked" : (p.marginBasis as Basis)} />
            </div>
            {p.topAngle && <p className={s.angle}>&ldquo;{p.topAngle}&rdquo;</p>}
          </>
        )}
      </Link>
      <div className={s.cardFoot}>
        <span>{p.checkedOn ? `Checked ${p.checkedOn}` : p.origin === "AI" ? "Found by your AI" : "Not checked yet"}</span>
        <button
          type="button"
          className={`${s.saveBtn} ${p.saved ? s.saveBtnOn : ""}`}
          aria-pressed={p.saved}
          onClick={() => onSave(p.id, !p.saved)}
        >
          {p.saved ? <BookmarkCheck size={14} aria-hidden="true" /> : <Bookmark size={14} aria-hidden="true" />}
          {p.saved ? "Saved" : "Save"}
        </button>
      </div>
    </article>
  );
}
