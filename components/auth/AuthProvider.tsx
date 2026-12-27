"use client";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { signOut } from "firebase/auth";
import { clientAuth } from "@/lib/auth/client";
import type { NexusUser } from "@/lib/auth/types";
import { useNexus } from "@/lib/nexus/store";
import { workforceService } from "@/lib/nexus/service";
const Context = createContext<{ user: NexusUser; updateUser: (user: NexusUser) => void; logout: () => Promise<void>; request: (path: string, init?: RequestInit) => Promise<Record<string, unknown>> } | null>(null);
export function AuthProvider({ initialUser, children }: { initialUser: NexusUser; children: ReactNode }) {
  const [user, setUser] = useState<NexusUser | null>(initialUser);
  const expire = useCallback(() => {
    workforceService.cancel(); useNexus.getState().resetDemo();
    window.location.replace(`/login?expired=1&next=${encodeURIComponent(window.location.pathname)}`);
  }, []);
  const request = useCallback(async (path: string, init?: RequestInit) => {
    const response = await fetch(path, { ...init, headers: { "Content-Type": "application/json", ...init?.headers }, cache: "no-store" });
    if (response.status === 401) { expire(); throw new Error("Your session has expired. Sign in again."); }
    const body = await response.json() as Record<string, unknown>;
    if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : "Unable to save changes. Try again.");
    return body;
  }, [expire]);
  const logout = useCallback(async () => {
    const response = await request("/api/auth/session", { method: "DELETE" });
    if (!response.localOnly) {
      try { await signOut(clientAuth()); } catch { /* Server cookie is already removed. */ }
    }
    workforceService.cancel(); useNexus.getState().resetDemo(); setUser(null); window.location.replace("/login");
  }, [request]);
  useEffect(() => {
    const check = () => { if (document.visibilityState === "visible") void request("/api/me").then(body => setUser(body.user as NexusUser)).catch(() => {}); };
    check(); // on open too: in the desktop app this request is what keeps the person signed in
    const timer = setInterval(check, 60000); window.addEventListener("focus", check);
    return () => { clearInterval(timer); window.removeEventListener("focus", check); };
  }, [request]);
  useEffect(() => { if (user) useNexus.setState({ reducedMotion: user.settings.reduceMotion, quality: user.settings.neuralAnimationLevel === "FULL" ? "high" : user.settings.neuralAnimationLevel === "BALANCED" ? "balanced" : "performance" }); }, [user]);
  if (!user) return null;
  return <Context.Provider value={{ user, updateUser: setUser, logout, request }}>{children}</Context.Provider>;
}
export function useAuth() { const context = useContext(Context); if (!context) throw new Error("Authenticated user context is missing."); return context; }
