"use client";
import type { HTMLAttributes, ReactNode } from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, Sparkles } from "lucide-react";
import { NexusMark } from "../Primitives";
import { NexusButton } from "./NexusButton";

/* ----------------------------------------------------
 * NEXUS BADGE
 * ---------------------------------------------------- */
export type BadgeVariant =
  | "default"
  | "active"
  | "deployed"
  | "paused"
  | "archived"
  | "owner"
  | "admin"
  | "member"
  | "warning"
  | "danger"
  | "info";

export interface NexusBadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  children: ReactNode;
  dot?: boolean;
}

export function NexusBadge({
  variant = "default",
  children,
  dot = false,
  className = "",
  ...props
}: NexusBadgeProps) {
  return (
    <span className={`nexus-badge nexus-badge-${variant} ${className}`} {...props}>
      {dot && <span className="nexus-badge-dot" aria-hidden="true" />}
      <span className="nexus-badge-text">{children}</span>
    </span>
  );
}

/* ----------------------------------------------------
 * NEXUS LOADER
 * ---------------------------------------------------- */
export interface NexusLoaderProps {
  size?: "micro" | "inline" | "page";
  label?: string;
  className?: string;
}

export function NexusLoader({
  size = "inline",
  label = "Processing...",
  className = "",
}: NexusLoaderProps) {
  if (size === "micro") {
    return (
      <span className={`nexus-loader-micro ${className}`} role="status" aria-label={label}>
        <svg viewBox="0 0 20 20" fill="none" className="nexus-spin-svg">
          <circle
            cx="10"
            cy="10"
            r="7.5"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeDasharray="24 24"
            strokeLinecap="round"
          />
        </svg>
      </span>
    );
  }

  if (size === "page") {
    return (
      <div className={`nexus-loader-page ${className}`} role="status">
        <div className="nexus-loader-core-wrap">
          <NexusMark size={44} />
          <div className="nexus-loader-orbit" />
        </div>
        <p className="nexus-loader-page-label">{label}</p>
      </div>
    );
  }

  return (
    <div className={`nexus-loader-inline ${className}`} role="status">
      <span className="nexus-loader-pulse-dot" />
      <span className="nexus-loader-label">{label}</span>
    </div>
  );
}

/* ----------------------------------------------------
 * NEXUS SKELETON
 * ---------------------------------------------------- */
export interface NexusSkeletonProps extends HTMLAttributes<HTMLDivElement> {
  width?: string | number;
  height?: string | number;
  rounded?: "sm" | "md" | "lg" | "full";
}

export function NexusSkeleton({
  width,
  height,
  rounded = "md",
  className = "",
  style,
  ...props
}: NexusSkeletonProps) {
  return (
    <div
      className={`nexus-skeleton nexus-skeleton-rounded-${rounded} ${className}`}
      style={{ width, height, ...style }}
      aria-hidden="true"
      {...props}
    />
  );
}

/* ----------------------------------------------------
 * NEXUS EMPTY STATE
 * ---------------------------------------------------- */
export interface NexusEmptyStateProps {
  title: string;
  description: string;
  icon?: ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  actionHref?: string;
  className?: string;
}

export function NexusEmptyState({
  title,
  description,
  icon,
  actionLabel,
  onAction,
  actionHref,
  className = "",
}: NexusEmptyStateProps) {
  return (
    <div className={`nexus-empty-state-card ${className}`}>
      <div className="nexus-empty-icon-wrap">
        {icon || <NexusMark size={32} />}
      </div>
      <h3 className="nexus-empty-title">{title}</h3>
      <p className="nexus-empty-desc">{description}</p>
      {actionLabel && (
        <div className="nexus-empty-action-wrap">
          {actionHref ? (
            <a href={actionHref} className="nexus-btn nexus-btn-primary nexus-btn-md">
              <Sparkles size={14} />
              <span>{actionLabel}</span>
            </a>
          ) : (
            <NexusButton variant="primary" onClick={onAction} icon={<Sparkles size={14} />}>
              {actionLabel}
            </NexusButton>
          )}
        </div>
      )}
    </div>
  );
}

/* ----------------------------------------------------
 * NEXUS ERROR STATE
 * ---------------------------------------------------- */
export interface NexusErrorStateProps {
  title?: string;
  message: string;
  type?: "error" | "warning" | "403" | "404";
  onRetry?: () => void;
  className?: string;
}

export function NexusErrorState({
  title = "Operation Exception",
  message,
  type = "error",
  onRetry,
  className = "",
}: NexusErrorStateProps) {
  const getIcon = () => {
    switch (type) {
      case "warning":
        return <AlertTriangle size={20} className="text-warning" />;
      case "403":
        return <AlertCircle size={24} className="text-danger" />;
      case "404":
        return <Info size={24} className="text-info" />;
      default:
        return <AlertCircle size={20} className="text-danger" />;
    }
  };

  return (
    <div className={`nexus-error-banner nexus-error-type-${type} ${className}`} role="alert">
      <div className="nexus-error-icon-slot">{getIcon()}</div>
      <div className="nexus-error-body">
        <h4 className="nexus-error-title">{title}</h4>
        <p className="nexus-error-message">{message}</p>
      </div>
      {onRetry && (
        <div className="nexus-error-retry-action">
          <NexusButton variant="secondary" size="sm" onClick={onRetry}>
            Retry
          </NexusButton>
        </div>
      )}
    </div>
  );
}

/* ----------------------------------------------------
 * NEXUS SLIDER
 * ---------------------------------------------------- */
export interface NexusSliderProps {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (val: number) => void;
  disabled?: boolean;
  label?: string;
  className?: string;
}

export function NexusSlider({
  value,
  min = 0,
  max = 100,
  step = 1,
  onChange,
  disabled = false,
  label,
  className = "",
}: NexusSliderProps) {
  const percentage = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));

  return (
    <div className={`nexus-slider-wrap ${disabled ? "disabled" : ""} ${className}`}>
      {label && <span className="nexus-slider-label">{label}</span>}
      <div className="nexus-slider-track-shell">
        <div className="nexus-slider-fill" style={{ width: `${percentage}%` }} />
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          onChange={e => onChange(Number(e.target.value))}
          className="nexus-slider-input"
          aria-label={label || "Slider"}
        />
        <div className="nexus-slider-thumb-node" style={{ left: `${percentage}%` }} />
      </div>
    </div>
  );
}
