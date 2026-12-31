"use client";
import { forwardRef, useState } from "react";
import type { InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from "react";
import { Eye, EyeOff, Search, X } from "lucide-react";

export interface NexusInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
  label?: string;
  helperText?: string;
  error?: string | boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  clearable?: boolean;
  onClear?: () => void;
  inputSize?: "sm" | "md" | "lg";
}

export const NexusInput = forwardRef<HTMLInputElement, NexusInputProps>(
  (
    {
      label,
      helperText,
      error,
      leftIcon,
      rightIcon,
      type = "text",
      clearable = false,
      onClear,
      inputSize = "md",
      className = "",
      value,
      onChange,
      id,
      disabled,
      ...props
    },
    ref
  ) => {
    const [showPassword, setShowPassword] = useState(false);
    const inputId = id || (label ? `nexus-input-${label.toLowerCase().replace(/\s+/g, "-")}` : undefined);
    const isPassword = type === "password";
    const actualType = isPassword ? (showPassword ? "text" : "password") : type;
    const hasError = Boolean(error);
    const errorMessage = typeof error === "string" ? error : undefined;

    const hasValue = value !== undefined && value !== "";

    return (
      <div className={`nexus-field-group ${disabled ? "nexus-field-disabled" : ""} ${hasError ? "nexus-field-has-error" : ""}`}>
        {label && (
          <label htmlFor={inputId} className="nexus-field-label">
            {label}
            {props.required && <span className="nexus-field-required">*</span>}
          </label>
        )}

        <div className={`nexus-input-shell nexus-input-${inputSize} ${hasError ? "error" : ""}`}>
          {leftIcon && <span className="nexus-input-addon nexus-input-addon-left">{leftIcon}</span>}

          <input
            ref={ref}
            id={inputId}
            type={actualType}
            value={value}
            onChange={onChange}
            disabled={disabled}
            className={`nexus-input-control ${className}`}
            aria-invalid={hasError}
            aria-describedby={hasError && errorMessage ? `${inputId}-error` : undefined}
            {...props}
          />

          {clearable && hasValue && !disabled && (
            <button
              type="button"
              className="nexus-input-clear-btn"
              onClick={e => {
                e.preventDefault();
                onClear?.();
              }}
              tabIndex={-1}
              aria-label="Clear input"
            >
              <X size={14} />
            </button>
          )}

          {isPassword && !disabled && (
            <button
              type="button"
              className="nexus-input-action-btn"
              onClick={() => setShowPassword(p => !p)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-controls={inputId}
            >
              {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          )}

          {rightIcon && !isPassword && (
            <span className="nexus-input-addon nexus-input-addon-right">{rightIcon}</span>
          )}
        </div>

        {errorMessage ? (
          <p id={`${inputId}-error`} className="nexus-field-error-msg" role="alert">
            {errorMessage}
          </p>
        ) : helperText ? (
          <p className="nexus-field-helper-msg">{helperText}</p>
        ) : null}
      </div>
    );
  }
);

NexusInput.displayName = "NexusInput";

export function NexusSearchField({
  placeholder = "Search...",
  value,
  onChange,
  onClear,
  className = "",
  ...props
}: Omit<NexusInputProps, "type" | "leftIcon" | "clearable">) {
  return (
    <NexusInput
      type="search"
      leftIcon={<Search size={15} className="text-muted" />}
      placeholder={placeholder}
      value={value}
      onChange={onChange}
      clearable
      onClear={onClear}
      className={`nexus-search-input ${className}`}
      {...props}
    />
  );
}

export interface NexusTextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  helperText?: string;
  error?: string | boolean;
  resizable?: boolean;
}

export const NexusTextarea = forwardRef<HTMLTextAreaElement, NexusTextareaProps>(
  (
    {
      label,
      helperText,
      error,
      resizable = true,
      className = "",
      id,
      disabled,
      ...props
    },
    ref
  ) => {
    const inputId = id || (label ? `nexus-textarea-${label.toLowerCase().replace(/\s+/g, "-")}` : undefined);
    const hasError = Boolean(error);
    const errorMessage = typeof error === "string" ? error : undefined;

    return (
      <div className={`nexus-field-group ${disabled ? "nexus-field-disabled" : ""} ${hasError ? "nexus-field-has-error" : ""}`}>
        {label && (
          <label htmlFor={inputId} className="nexus-field-label">
            {label}
            {props.required && <span className="nexus-field-required">*</span>}
          </label>
        )}

        <div className={`nexus-textarea-shell ${hasError ? "error" : ""}`}>
          <textarea
            ref={ref}
            id={inputId}
            disabled={disabled}
            className={`nexus-textarea-control ${resizable ? "" : "no-resize"} ${className}`}
            aria-invalid={hasError}
            aria-describedby={hasError && errorMessage ? `${inputId}-error` : undefined}
            {...props}
          />
        </div>

        {errorMessage ? (
          <p id={`${inputId}-error`} className="nexus-field-error-msg" role="alert">
            {errorMessage}
          </p>
        ) : helperText ? (
          <p className="nexus-field-helper-msg">{helperText}</p>
        ) : null}
      </div>
    );
  }
);

NexusTextarea.displayName = "NexusTextarea";
