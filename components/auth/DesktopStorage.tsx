"use client";

import { useState } from "react";
import { HardDrive } from "lucide-react";
import { NexusConfirmDialog } from "@/components/nexus/ui";
import type { DesktopStorageUsage } from "@/lib/storage/desktop";
import { useAuth } from "./AuthProvider";
import s from "./auth.module.css";

const units = ["B", "KiB", "MiB", "GiB", "TiB"];
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

function formatBytes(bytes: number) {
  const unit = bytes === 0 ? 0 : Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${number.format(bytes / 1024 ** unit)} ${units[unit]}`;
}

export default function DesktopStorage() {
  const { request } = useAuth();
  const [usage, setUsage] = useState<DesktopStorageUsage>();
  const [pending, setPending] = useState<"measure" | "clear">();
  const [confirm, setConfirm] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; error?: boolean }>();

  async function update(action: "measure" | "clear") {
    setConfirm(false);
    setPending(action);
    setFeedback(undefined);
    try {
      const result = await request("/api/me/desktop-storage", { method: action === "measure" ? "GET" : "POST" }) as {
        usage: DesktopStorageUsage;
        skipped?: number;
      };
      setUsage(result.usage);
      if (action === "clear") {
        setFeedback(result.skipped
          ? { message: "Some temporary files were in use. Try again later.", error: true }
          : { message: "Temporary files cleared." });
      }
    } catch (error) {
      setFeedback({ message: error instanceof Error ? error.message : "Device storage is unavailable.", error: true });
    } finally {
      setPending(undefined);
    }
  }

  const rows: ReadonlyArray<readonly [string, number | null]> = usage ? [
    ["Workspace data", usage.workspaceBytes],
    ["App runtime", usage.runtimeBytes],
    ["Temporary cache", usage.cacheBytes],
    ["Diagnostic logs", usage.diagnosticsBytes],
    ...(usage.recoverableBytes ? [["Recovered files", usage.recoverableBytes] as const] : []),
    ["Free space on this device", usage.freeBytes],
  ] : [];

  return (
    <section className={s.panel} aria-labelledby="device-storage-heading" aria-busy={Boolean(pending)}>
      <h2 id="device-storage-heading"><HardDrive size={21} aria-hidden="true" /> Device storage</h2>
      {usage ? (
        <dl className={s.storageBreakdown}>
          {rows.map(([label, bytes]) => bytes !== null && (
            <div key={label}><dt>{label}</dt><dd>{formatBytes(bytes)}</dd></div>
          ))}
        </dl>
      ) : (
        <p className={s.muted}>See how much space Nexus uses on this device.</p>
      )}
      {usage && <p className={s.hint}>{formatBytes(usage.reclaimableBytes)} available to clear from the temporary cache and archived logs.</p>}
      {feedback && <p className={feedback.error ? s.error : s.notice} role={feedback.error ? "alert" : "status"}>{feedback.message}</p>}
      <div className={s.row}>
        <button type="button" className={s.secondary} disabled={Boolean(pending)} onClick={() => void update("measure")}>
          {pending === "measure" ? "Checking…" : usage ? "Refresh usage" : "Check usage"}
        </button>
        {usage && (
          <button type="button" className={s.secondary} disabled={Boolean(pending) || usage.reclaimableBytes === 0} onClick={() => setConfirm(true)}>
            {pending === "clear" ? "Clearing…" : "Clear temporary files"}
          </button>
        )}
      </div>
      <NexusConfirmDialog
        isOpen={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() => void update("clear")}
        title="Clear temporary files?"
        description="Nexus will remove generated caches and archived diagnostic logs."
        confirmText="Clear temporary files"
        cancelText="Cancel"
      />
    </section>
  );
}
