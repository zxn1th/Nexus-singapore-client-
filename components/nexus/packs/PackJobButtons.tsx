"use client";

import Link from "next/link";
import { AlertCircle, Sparkles } from "lucide-react";
import type { PackJobView } from "@/lib/nexus/packs/packs";
import { hint } from "@/components/nexus/safety/styles";

/** Opens the NEXUS chat with the job's starter sentence typed in; the user fills the [gaps] and presses Enter. */
export function askHref(workspaceId: string, starter: string): string {
  return `/app/w/${workspaceId}?ask=${encodeURIComponent(starter)}`;
}

const jobCard = { border: "1px solid rgba(255,255,255,0.08)", borderRadius: "12px", padding: "12px", display: "grid", gap: "8px", alignContent: "start" } as const;

export default function PackJobButtons({ workspaceId, jobs }: { workspaceId: string; jobs: PackJobView[] }) {
  return (
    <div style={{ display: "grid", gap: "10px", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
      {jobs.map((job) => (
        <div key={job.id} style={jobCard}>
          <Link href={askHref(workspaceId, job.starter)} className="nexus-btn nexus-btn-primary nexus-btn-sm" style={{ textDecoration: "none", justifyContent: "center" }} title={job.starter}>
            <span className="nexus-btn-content">
              <span className="nexus-btn-icon-slot nexus-btn-icon-left">
                <Sparkles size={13} />
              </span>
              {job.title}
            </span>
          </Link>
          <p style={hint}>{job.what}</p>
          {job.extra && (
            <Link href={askHref(workspaceId, job.extra.starter)} className="nexus-btn nexus-btn-secondary nexus-btn-sm" style={{ textDecoration: "none", justifyContent: "center" }} title={job.extra.starter}>
              <span className="nexus-btn-content">{job.extra.label}</span>
            </Link>
          )}
          {!job.agentReady && (
            <p style={{ ...hint, color: "#fbbf24", display: "flex", gap: "6px" }}>
              <AlertCircle size={13} style={{ flexShrink: 0, marginTop: "2px" }} />
              <span>
                The helper for this job is paused or not in your team. Turn it on in{" "}
                <Link href={`/app/w/${workspaceId}/workforce`} style={{ color: "#4ecdc4" }}>
                  AI Workforce
                </Link>
                .
              </span>
            </p>
          )}
        </div>
      ))}
    </div>
  );
}
