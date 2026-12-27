"use client";
import type { ReactNode } from "react";

export interface NexusTabItem {
  id: string;
  label: ReactNode;
  icon?: ReactNode;
  count?: number | string;
  disabled?: boolean;
}

export interface NexusTabsProps {
  items?: NexusTabItem[];
  tabs?: NexusTabItem[];
  activeId?: string;
  activeTab?: string;
  onChange: (id: string) => void;
  className?: string;
}

export function NexusTabs({
  items,
  tabs,
  activeId,
  activeTab,
  onChange,
  className = "",
}: NexusTabsProps) {
  const tabList = tabs || items || [];
  const currentActive = activeId || activeTab || (tabList[0]?.id ?? "");

  const handleKeyDown = (e: React.KeyboardEvent, index: number) => {
    if (["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      let nextIndex = index;
      if (e.key === "ArrowRight") nextIndex = (index + 1) % tabList.length;
      if (e.key === "ArrowLeft") nextIndex = (index - 1 + tabList.length) % tabList.length;
      if (e.key === "Home") nextIndex = 0;
      if (e.key === "End") nextIndex = tabList.length - 1;

      const nextItem = tabList[nextIndex];
      if (nextItem && !nextItem.disabled) {
        onChange(nextItem.id);
      }
    }
  };

  return (
    <div className={`nexus-tabs-container ${className}`} role="tablist">
      {tabList.map((item, index) => {
        const isActive = item.id === currentActive;
        return (
          <button
            key={item.id}
            role="tab"
            type="button"
            aria-selected={isActive}
            disabled={item.disabled}
            tabIndex={isActive ? 0 : -1}
            onClick={() => !item.disabled && onChange(item.id)}
            onKeyDown={e => handleKeyDown(e, index)}
            className={`nexus-tab-item ${isActive ? "active" : ""}`}
          >
            {item.icon && <span className="nexus-tab-icon">{item.icon}</span>}
            <span className="nexus-tab-label">{item.label}</span>
            {item.count !== undefined && (
              <span className="nexus-tab-badge">{item.count}</span>
            )}
            {isActive && <span className="nexus-tab-indicator" aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}
