"use client";
import { forwardRef } from "react";
import type { InputHTMLAttributes, ReactNode } from "react";

/* ----------------------------------------------------
 * NEXUS CHECKBOX
 * ---------------------------------------------------- */
export interface NexusCheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  label?: ReactNode;
  indeterminate?: boolean;
  error?: boolean;
}

export const NexusCheckbox = forwardRef<HTMLInputElement, NexusCheckboxProps>(
  ({ label, checked = false, indeterminate = false, error = false, disabled = false, className = "", onChange, id, ...props }, ref) => {
    const inputId = id || (typeof label === "string" ? `nexus-chk-${label.toLowerCase().replace(/\s+/g, "-")}` : undefined);

    return (
      <label
        htmlFor={inputId}
        className={`nexus-checkbox-wrap ${disabled ? "disabled" : ""} ${error ? "error" : ""} ${className}`}
      >
        <span className="nexus-checkbox-control">
          <input
            ref={ref}
            id={inputId}
            type="checkbox"
            checked={checked}
            disabled={disabled}
            onChange={onChange}
            className="nexus-sr-input"
            aria-checked={indeterminate ? "mixed" : checked}
            {...props}
          />
          <span
            className={`nexus-checkbox-box ${checked ? "checked" : ""} ${indeterminate ? "indeterminate" : ""} ${error ? "has-error" : ""}`}
            aria-hidden="true"
          >
            {checked && !indeterminate && (
              <svg viewBox="0 0 16 16" fill="none" className="nexus-check-icon">
                <path
                  d="M3.5 8.2L6.4 11.2L12.5 4.8"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
            {indeterminate && <span className="nexus-indeterminate-mark" />}
          </span>
        </span>
        {label && <span className="nexus-checkbox-label">{label}</span>}
      </label>
    );
  }
);
NexusCheckbox.displayName = "NexusCheckbox";

/* ----------------------------------------------------
 * NEXUS RADIO
 * ---------------------------------------------------- */
export interface NexusRadioProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  label?: ReactNode;
  value: string;
}

export const NexusRadio = forwardRef<HTMLInputElement, NexusRadioProps>(
  ({ label, checked = false, disabled = false, className = "", id, ...props }, ref) => {
    const inputId = id || (typeof label === "string" ? `nexus-radio-${label.toLowerCase().replace(/\s+/g, "-")}` : undefined);

    return (
      <label
        htmlFor={inputId}
        className={`nexus-radio-wrap ${disabled ? "disabled" : ""} ${className}`}
      >
        <span className="nexus-radio-control">
          <input
            ref={ref}
            id={inputId}
            type="radio"
            checked={checked}
            disabled={disabled}
            className="nexus-sr-input"
            {...props}
          />
          <span className={`nexus-radio-ring ${checked ? "checked" : ""}`} aria-hidden="true">
            <span className="nexus-radio-nucleus" />
          </span>
        </span>
        {label && <span className="nexus-radio-label">{label}</span>}
      </label>
    );
  }
);
NexusRadio.displayName = "NexusRadio";

export interface NexusRadioOption {
  value: string;
  label: ReactNode;
  disabled?: boolean;
}

export interface NexusRadioGroupProps {
  value: string;
  onChange: (value: string) => void;
  options: NexusRadioOption[];
  name?: string;
  disabled?: boolean;
  className?: string;
}

export function NexusRadioGroup({
  value,
  onChange,
  options,
  name,
  disabled = false,
  className = "",
}: NexusRadioGroupProps) {
  const groupName = name || `nexus-rg-${Math.random().toString(36).substring(2, 7)}`;

  return (
    <div role="radiogroup" className={`nexus-radio-group ${className}`} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      {options.map(opt => (
        <NexusRadio
          key={opt.value}
          name={groupName}
          value={opt.value}
          label={opt.label}
          checked={value === opt.value}
          disabled={disabled || opt.disabled}
          onChange={() => onChange(opt.value)}
        />
      ))}
    </div>
  );
}

/* ----------------------------------------------------
 * NEXUS SWITCH
 * ---------------------------------------------------- */
export interface NexusSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  disabled?: boolean;
  id?: string;
  className?: string;
}

export function NexusSwitch({
  checked,
  onChange,
  label,
  disabled = false,
  id,
  className = "",
}: NexusSwitchProps) {
  const switchId = id || (typeof label === "string" ? `nexus-switch-${label.toLowerCase().replace(/\s+/g, "-")}` : undefined);

  return (
    <label
      htmlFor={switchId}
      className={`nexus-switch-wrap ${disabled ? "disabled" : ""} ${className}`}
    >
      <button
        id={switchId}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => !disabled && onChange(!checked)}
        className={`nexus-switch-track ${checked ? "active" : ""}`}
      >
        <span className="nexus-switch-thumb" />
      </button>
      {label && <span className="nexus-switch-label">{label}</span>}
    </label>
  );
}
