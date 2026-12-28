"use client";
import { useEffect, useId, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { ReactNode } from "react";
import { X } from "lucide-react";
import { NexusIconButton } from "./NexusButton";

export interface NexusDialogProps {
  open?: boolean;
  isOpen?: boolean;
  onClose: () => void;
  title?: ReactNode;
  eyebrow?: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  showCloseButton?: boolean;
  preventBackdropClose?: boolean;
  preventEscapeClose?: boolean;
  className?: string;
}

const subscribeToHydration = () => () => {};

export function NexusDialog({
  open,
  isOpen,
  onClose,
  title,
  eyebrow,
  description,
  children,
  footer,
  size = "md",
  showCloseButton = true,
  preventBackdropClose = false,
  preventEscapeClose = false,
  className = "",
}: NexusDialogProps) {
  const isVisible = open ?? isOpen ?? false;
  const mounted = useSyncExternalStore(subscribeToHydration, () => true, () => false);
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  // Body scroll lock & focus management
  useEffect(() => {
    if (!isVisible) return;

    previouslyFocusedRef.current = document.activeElement as HTMLElement | null;

    const originalOverflow = document.body.style.overflow;
    const originalPaddingRight = document.body.style.paddingRight;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;

    document.body.style.overflow = "hidden";
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }

    // Focus first interactive element
    const timer = setTimeout(() => {
      if (dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length > 0) {
          focusables[0]?.focus();
        } else {
          dialogRef.current.focus();
        }
      }
    }, 50);

    return () => {
      clearTimeout(timer);
      document.body.style.overflow = originalOverflow;
      document.body.style.paddingRight = originalPaddingRight;
      previouslyFocusedRef.current?.focus();
    };
  }, [isVisible]);

  // Focus trap & Escape key
  useEffect(() => {
    if (!isVisible) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !preventEscapeClose) {
        e.preventDefault();
        onClose();
        return;
      }

      if (e.key === "Tab" && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter(el => el.offsetParent !== null);

        if (focusables.length === 0) return;

        const first = focusables[0];
        const last = focusables[focusables.length - 1];

        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isVisible, onClose, preventEscapeClose]);

  if (!mounted || !isVisible) return null;

  const content = (
    <div
      className="nexus-dialog-portal-root"
      role="presentation"
      onClick={e => {
        if (!preventBackdropClose && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      {/* Background Dimming Backdrop */}
      <div className="nexus-dialog-backdrop" aria-hidden="true" />

      {/* Centered Dialog Shell */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={`nexus-dialog-shell nexus-dialog-${size} ${className}`}
        onClick={e => e.stopPropagation()}
      >
        {/* Subtle Decorative Luminous Corner Accents */}
        <span className="nexus-dialog-corner nexus-dialog-corner-tl" aria-hidden="true" />
        <span className="nexus-dialog-corner nexus-dialog-corner-tr" aria-hidden="true" />
        <span className="nexus-dialog-corner nexus-dialog-corner-bl" aria-hidden="true" />
        <span className="nexus-dialog-corner nexus-dialog-corner-br" aria-hidden="true" />

        {/* Dialog Header */}
        {(title || eyebrow || showCloseButton) && (
          <div className="nexus-dialog-header">
            <div className="nexus-dialog-header-text">
              {eyebrow && <span className="nexus-dialog-eyebrow">{eyebrow}</span>}
              {title && (
                <h2 id={titleId} className="nexus-dialog-title">
                  {title}
                </h2>
              )}
              {description && (
                <div id={descriptionId} className="nexus-dialog-description">
                  {description}
                </div>
              )}
            </div>

            {showCloseButton && (
              <NexusIconButton
                label="Close dialog"
                size="sm"
                variant="ghost"
                onClick={onClose}
                className="nexus-dialog-close-btn"
              >
                <X size={16} />
              </NexusIconButton>
            )}
          </div>
        )}

        {/* Dialog Body with internal custom scrollbar */}
        <div className="nexus-dialog-body nexus-scroll-styled">
          {children}
        </div>

        {/* Dialog Footer Actions */}
        {footer && <div className="nexus-dialog-footer">{footer}</div>}
      </div>
    </div>
  );

  return createPortal(content, document.body);
}

/* ----------------------------------------------------
 * NEXUS CONFIRM DIALOG
 * ---------------------------------------------------- */
import { NexusButton } from "./NexusButton";
import { AlertTriangle, Info } from "lucide-react";

export interface NexusConfirmDialogProps {
  open?: boolean;
  isOpen?: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: ReactNode;
  eyebrow?: string;
  description: ReactNode;
  confirmLabel?: string;
  confirmText?: string;
  cancelLabel?: string;
  cancelText?: string;
  variant?: "danger" | "primary";
  loading?: boolean;
  icon?: ReactNode;
}

export function NexusConfirmDialog({
  open,
  isOpen,
  onClose,
  onConfirm,
  title,
  eyebrow,
  description,
  confirmLabel,
  confirmText,
  cancelLabel,
  cancelText,
  variant = "primary",
  loading = false,
  icon,
}: NexusConfirmDialogProps) {
  const isVisible = open ?? isOpen ?? false;
  const isDanger = variant === "danger";
  const cText = confirmText || confirmLabel || (isDanger ? "Confirm" : "Continue");
  const cancel = cancelText || cancelLabel || "Cancel";

  return (
    <NexusDialog
      open={isVisible}
      onClose={onClose}
      eyebrow={eyebrow}
      size="sm"
      preventBackdropClose={loading}
      preventEscapeClose={loading}
      footer={
        <div className="nexus-dialog-confirm-actions">
          <NexusButton variant="secondary" onClick={onClose} disabled={loading}>
            {cancel}
          </NexusButton>
          <NexusButton
            variant={isDanger ? "danger" : "primary"}
            onClick={onConfirm}
            loading={loading}
          >
            {cText}
          </NexusButton>
        </div>
      }
    >
      <div className="nexus-confirm-dialog-content">
        <div className={`nexus-confirm-icon-wrap ${isDanger ? "danger" : "primary"}`}>
          {icon || (isDanger ? <AlertTriangle size={22} /> : <Info size={22} />)}
        </div>
        <div className="nexus-confirm-text-wrap">
          <h3 className="nexus-confirm-title">{title}</h3>
          <div className="nexus-confirm-desc">{description}</div>
        </div>
      </div>
    </NexusDialog>
  );
}
