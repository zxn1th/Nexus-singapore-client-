"use client";
import { useEffect, useRef, useState, useId } from "react";
import { ChevronDown, Check, Search } from "lucide-react";

export interface NexusSelectOption {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
}

export interface NexusSelectProps {
  options: NexusSelectOption[];
  value: string;
  onChange: (value: string) => void;
  label?: string;
  placeholder?: string;
  searchable?: boolean;
  disabled?: boolean;
  error?: string | boolean;
  className?: string;
  name?: string;
  id?: string;
}

export function NexusSelect({
  options,
  value,
  onChange,
  label,
  placeholder = "Select an option...",
  searchable = false,
  disabled = false,
  error = false,
  className = "",
  name,
  id,
}: NexusSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const [openUpward, setOpenUpward] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const generatedId = useId();
  const selectId = id || `nexus-select-${generatedId}`;

  const selectedOption = options.find(o => o.value === value);

  const filteredOptions = searchable && search.trim()
    ? options.filter(
        o =>
          o.label.toLowerCase().includes(search.toLowerCase()) ||
          o.value.toLowerCase().includes(search.toLowerCase()) ||
          (o.description && o.description.toLowerCase().includes(search.toLowerCase()))
      )
    : options;

  // Detect collision with viewport bottom and decide whether to open upward
  useEffect(() => {
    if (isOpen && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      if (spaceBelow < 260 && spaceAbove > spaceBelow) {
        setOpenUpward(true);
      } else {
        setOpenUpward(false);
      }
      if (searchable) {
        setTimeout(() => searchInputRef.current?.focus(), 50);
      }
    } else {
      setSearch("");
      setActiveIndex(-1);
    }
  }, [isOpen, searchable]);

  // Click outside to close
  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;

    if (!isOpen) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        setIsOpen(true);
      }
      return;
    }

    if (e.key === "Escape") {
      e.preventDefault();
      setIsOpen(false);
      triggerRef.current?.focus();
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex(prev => {
        const next = prev + 1;
        return next >= filteredOptions.length ? 0 : next;
      });
      return;
    }

    if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex(prev => {
        const next = prev - 1;
        return next < 0 ? filteredOptions.length - 1 : next;
      });
      return;
    }

    if (e.key === "Enter" && activeIndex >= 0 && activeIndex < filteredOptions.length) {
      e.preventDefault();
      const opt = filteredOptions[activeIndex];
      if (!opt.disabled) {
        onChange(opt.value);
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    }
  };

  return (
    <div
      ref={containerRef}
      className={`nexus-select-wrapper ${disabled ? "disabled" : ""} ${error ? "has-error" : ""} ${className}`}
      onKeyDown={handleKeyDown}
    >
      {label && (
        <label htmlFor={selectId} className="nexus-field-label">
          {label}
        </label>
      )}

      {/* Accessible native select kept hidden for form managers */}
      {name && (
        <select
          name={name}
          value={value}
          onChange={e => onChange(e.target.value)}
          tabIndex={-1}
          aria-hidden="true"
          className="nexus-sr-input"
        >
          {options.map(o => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
      )}

      {/* Custom styled trigger */}
      <button
        ref={triggerRef}
        id={selectId}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={selectId + "-options"}
        aria-disabled={disabled}
        disabled={disabled}
        onClick={() => !disabled && setIsOpen(o => !o)}
        className={`nexus-select-trigger ${isOpen ? "open" : ""} ${error ? "error" : ""}`}
      >
        <span className={`nexus-select-value ${!selectedOption ? "placeholder" : ""}`}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <span className={`nexus-select-chevron ${isOpen ? "rotate" : ""}`} aria-hidden="true">
          <ChevronDown size={15} />
        </span>
      </button>

      {/* Dropdown surface */}
      {isOpen && (
        <div
          ref={dropdownRef}
          role="listbox"
          id={selectId + "-options"}
          aria-labelledby={selectId}
          className={`nexus-select-dropdown ${openUpward ? "open-upward" : "open-downward"}`}
        >
          {searchable && (
            <div className="nexus-select-search-wrap">
              <Search size={14} className="nexus-select-search-icon" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search..."
                className="nexus-select-search-input"
                aria-label="Filter options"
                onClick={e => e.stopPropagation()}
              />
            </div>
          )}

          <div className="nexus-select-options-scroll">
            {filteredOptions.length === 0 ? (
              <div className="nexus-select-no-results">No matching options</div>
            ) : (
              filteredOptions.map((opt, i) => {
                const isSelected = opt.value === value;
                const isFocused = i === activeIndex;

                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    className={`nexus-select-option ${isSelected ? "selected" : ""} ${isFocused ? "focused" : ""}`}
                    onClick={() => {
                      if (!opt.disabled) {
                        onChange(opt.value);
                        setIsOpen(false);
                        triggerRef.current?.focus();
                      }
                    }}
                    onMouseEnter={() => setActiveIndex(i)}
                  >
                    <span className="nexus-select-option-text">
                      <span className="nexus-select-option-label">{opt.label}</span>
                      {opt.description && (
                        <small className="nexus-select-option-desc">{opt.description}</small>
                      )}
                    </span>
                    {isSelected && (
                      <span className="nexus-select-check" aria-hidden="true">
                        <Check size={14} />
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {typeof error === "string" && (
        <p className="nexus-field-error-msg" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
