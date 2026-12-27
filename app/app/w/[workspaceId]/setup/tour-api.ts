"use client";

import { SETUP_PROGRESS_EVENT, normaliseProgress, type ProgressPatch, type SetupProgress } from "@/lib/ai/setup-tour";

export interface ApiReply<T> {
  ok: boolean;
  status: number;
  data: T;
}

async function readReply<T>(res: Response): Promise<ApiReply<T>> {
  const data = (await res.json().catch(() => ({}))) as T;
  return { ok: res.ok, status: res.status, data };
}

export async function getJson<T>(url: string): Promise<ApiReply<T>> {
  return readReply<T>(await fetch(url));
}

export async function postJson<T>(url: string, body: unknown): Promise<ApiReply<T>> {
  return readReply<T>(
    await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  );
}

export async function postForm<T>(url: string, form: FormData): Promise<ApiReply<T>> {
  return readReply<T>(await fetch(url, { method: "POST", body: form }));
}

/** True when an API reply says no AI is connected (the tour then sends the user to the setup guide). */
export function isNoAiReply(reply: ApiReply<{ code?: string }>): boolean {
  return reply.status === 409 && reply.data?.code === "AI_NOT_CONFIGURED";
}

/** Saves tour progress and tells the menu indicator. Returns the saved progress, or null if it couldn't be saved. */
export async function saveTourProgress(workspaceId: string, patch: ProgressPatch): Promise<SetupProgress | null> {
  const reply = await postJson<{ progress?: unknown }>(`/api/workspaces/${workspaceId}/setup/progress`, patch);
  if (!reply.ok || !reply.data.progress) return null;
  const progress = normaliseProgress(reply.data.progress);
  window.dispatchEvent(new CustomEvent(SETUP_PROGRESS_EVENT, { detail: { workspaceId, progress } }));
  return progress;
}
