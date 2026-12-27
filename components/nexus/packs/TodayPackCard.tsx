"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Briefcase } from "lucide-react";
import type { PackView } from "@/lib/nexus/packs/packs";
import PackJobButtons from "./PackJobButtons";
import { card, link } from "@/components/nexus/safety/styles";

/** On the Today page: the jobs of each trade pack that is switched on. Shows nothing when none is on. */
export default function TodayPackCard({ workspaceId }: { workspaceId: string }) {
  const [packs, setPacks] = useState<PackView[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/workspaces/${workspaceId}/packs`)
      .then((res) => (res.ok ? (res.json() as Promise<{ packs?: PackView[] }>) : null))
      .then((data) => {
        if (!cancelled && Array.isArray(data?.packs)) setPacks(data.packs.filter((p) => p.enabled));
      })
      .catch(() => {
        // Optional card: the Today page works without it.
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  if (packs.length === 0) return null;
  return (
    <>
      {packs.map((pack) => (
        <section key={pack.key} style={card} aria-label={pack.name}>
          <h2 style={{ fontSize: "15px", fontWeight: 600, color: "#f8fafc", margin: "0 0 10px", display: "flex", alignItems: "center", gap: "8px" }}>
            <Briefcase size={16} color="#4ecdc4" /> {pack.name}
          </h2>
          <PackJobButtons workspaceId={workspaceId} jobs={pack.jobs} />
          <p style={{ fontSize: "12px", color: "#94a3b8", margin: "10px 0 0" }}>
            Layouts and checklists are on the{" "}
            <Link href={`/app/w/${workspaceId}/packs`} style={link}>
              Trade packs
            </Link>{" "}
            page.
          </p>
        </section>
      ))}
    </>
  );
}
