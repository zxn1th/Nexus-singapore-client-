"use client";
import React, { createContext, useContext, useState, useCallback } from "react";
import type { ReactNode } from "react";
import { CheckCircle2, AlertTriangle, AlertCircle, Info, X } from "lucide-react";

export type ToastType = "success" | "error" | "warning" | "info";

export interface ToastItem {
  id: string;
  type: ToastType;
  title?: string;
  message?: string;
  description?: string;
  duration?: number;
}

export type ToastInput = Omit<ToastItem, "id">;

interface ToastContextValue {
  toast: (item: ToastInput) => void;
  addToast: (item: ToastInput) => void;
  success: (message: string, title?: string) => void;
  error: (message: string, title?: string) => void;
  warning: (message: string, title?: string) => void;
  info: (message: string, title?: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function NexusToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const addToast = useCallback((item: ToastInput) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;
    const duration = item.duration ?? 4500;

    setToasts(prev => {
      // Keep max 3 toasts visible (Section 113)
      const updated = [...prev, { ...item, id }];
      if (updated.length > 3) {
        return updated.slice(updated.length - 3);
      }
      return updated;
    });

    if (duration > 0) {
      setTimeout(() => {
        removeToast(id);
      }, duration);
    }
  }, [removeToast]);

  const success = useCallback((message: string, title?: string) => addToast({ type: "success", message, title }), [addToast]);
  const error = useCallback((message: string, title?: string) => addToast({ type: "error", message, title }), [addToast]);
  const warning = useCallback((message: string, title?: string) => addToast({ type: "warning", message, title }), [addToast]);
  const info = useCallback((message: string, title?: string) => addToast({ type: "info", message, title }), [addToast]);

  const getIcon = (type: ToastType) => {
    switch (type) {
      case "success":
        return <CheckCircle2 size={16} className="text-emerald" />;
      case "warning":
        return <AlertTriangle size={16} className="text-amber" />;
      case "error":
        return <AlertCircle size={16} className="text-danger" />;
      case "info":
      default:
        return <Info size={16} className="text-energy" />;
    }
  };

  return (
    <ToastContext.Provider value={{ toast: addToast, addToast, success, error, warning, info }}>
      {children}
      <div
        className="nexus-toast-container"
        aria-live="polite"
        aria-atomic="false"
      >
        {toasts.map(t => (
          <div
            key={t.id}
            role="status"
            className={`nexus-toast-pill nexus-toast-${t.type}`}
          >
            <span className="nexus-toast-icon">{getIcon(t.type)}</span>
            <div className="nexus-toast-content">
              {t.title && <strong className="nexus-toast-title">{t.title}</strong>}
              <span className="nexus-toast-message">{t.message || t.description}</span>
            </div>
            <button
              type="button"
              className="nexus-toast-close"
              onClick={() => removeToast(t.id)}
              aria-label="Dismiss notification"
            >
              <X size={13} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useNexusToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    // Fallback if provider not wrapped
    const dummy = (item: ToastInput) => console.log("[NEXUS TOAST]", item);
    return {
      toast: dummy,
      addToast: dummy,
      success: (msg) => console.log("[NEXUS TOAST SUCCESS]", msg),
      error: (msg) => console.error("[NEXUS TOAST ERROR]", msg),
      warning: (msg) => console.warn("[NEXUS TOAST WARN]", msg),
      info: (msg) => console.info("[NEXUS TOAST INFO]", msg),
    };
  }
  return ctx;
}
