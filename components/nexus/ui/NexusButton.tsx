"use client";
import { forwardRef } from "react";
import type { ButtonHTMLAttributes, ReactNode } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "success" | "icon" | "text";
export type ButtonSize = "sm" | "md" | "lg";

export interface NexusButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
  iconRight?: ReactNode;
}

export const NexusButton = forwardRef<HTMLButtonElement, NexusButtonProps>(
  (
    {
      children,
      variant = "secondary",
      size = "md",
      loading = false,
      disabled = false,
      icon,
      iconRight,
      className = "",
      type = "button",
      ...props
    },
    ref
  ) => {
    const isIconOnly = variant === "icon";
    const isDisabled = disabled || loading;

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        className={`nexus-btn nexus-btn-${variant} nexus-btn-${size} ${isIconOnly ? "nexus-btn-icon-only" : ""} ${loading ? "nexus-btn-loading" : ""} ${className}`}
        aria-busy={loading}
        {...props}
      >
        {loading && (
          <span className="nexus-btn-spinner" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" className="nexus-spin-svg">
              <circle
                cx="12"
                cy="12"
                r="9"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeDasharray="28 28"
                strokeLinecap="round"
              />
            </svg>
          </span>
        )}
        <span className={`nexus-btn-content ${loading ? "nexus-btn-hidden-content" : ""}`}>
          {icon && <span className="nexus-btn-icon-slot nexus-btn-icon-left">{icon}</span>}
          {children}
          {iconRight && <span className="nexus-btn-icon-slot nexus-btn-icon-right">{iconRight}</span>}
        </span>
      </button>
    );
  }
);

NexusButton.displayName = "NexusButton";

export function NexusIconButton({
  label,
  children,
  size = "md",
  variant = "ghost",
  className = "",
  ...props
}: Omit<NexusButtonProps, "variant" | "icon" | "iconRight"> & {
  label: string;
  variant?: "ghost" | "secondary" | "primary" | "danger";
}) {
  return (
    <NexusButton
      variant="icon"
      size={size}
      aria-label={label}
      title={label}
      className={`nexus-icon-btn nexus-icon-btn-${variant} ${className}`}
      {...props}
    >
      {children}
    </NexusButton>
  );
}
