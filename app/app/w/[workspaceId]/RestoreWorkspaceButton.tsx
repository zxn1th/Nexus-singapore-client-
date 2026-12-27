"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw } from "lucide-react";
import {
  NexusButton,
  NexusConfirmDialog,
  useNexusToast,
} from "@/components/nexus/ui";

export default function RestoreWorkspaceButton({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();
  const { addToast } = useNexusToast();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRestore = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/workspaces/${workspaceId}/restore`, {
        method: "POST",
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        throw new Error(data.error || "Failed to restore workspace.");
      }
      addToast({
        type: "success",
        title: "Workspace Restored",
        description: "The workspace has been returned to the active neural scene.",
      });
      setConfirmOpen(false);
      router.refresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error restoring workspace.";
      setError(msg);
      addToast({ type: "error", title: "Restore Failed", description: msg });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      <NexusButton
        variant="primary"
        onClick={() => setConfirmOpen(true)}
        disabled={loading}
        icon={<RotateCcw size={14} />}
      >
        Restore Workspace
      </NexusButton>

      {error && <p style={{ color: "#fca5a5", fontSize: "11px", marginTop: "6px" }}>{error}</p>}

      {/* Centered Restore Confirmation Dialog (Section 23, 58) */}
      <NexusConfirmDialog
        isOpen={confirmOpen}
        onClose={() => !loading && setConfirmOpen(false)}
        onConfirm={handleRestore}
        title="Restore Workspace?"
        eyebrow="REACTIVATE TENANT"
        description="This will restore the workspace to your active 3D neural environment and re-enable operational access."
        confirmText="Confirm Restore"
        cancelText="Cancel"
        variant="primary"
        loading={loading}
      />
    </div>
  );
}
