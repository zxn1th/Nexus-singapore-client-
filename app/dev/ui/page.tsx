"use client";

import { useState } from "react";
import { notFound } from "next/navigation";
import {
  Activity,
  Bot,
  Building2,
  Check,
  Globe,
  Plus,
  Search,
  Settings,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  NexusButton,
  NexusIconButton,
  NexusInput,
  NexusSearchField,
  NexusTextarea,
  NexusCheckbox,
  NexusRadioGroup,
  NexusSwitch,
  NexusSelect,
  NexusDialog,
  NexusConfirmDialog,
  NexusScrollArea,
  NexusTabs,
  NexusSlider,
  NexusTooltip,
  NexusBadge,
  NexusLoader,
  NexusSkeleton,
  NexusEmptyState,
  NexusErrorState,
  useNexusToast,
} from "@/components/nexus/ui";
import {
  CURRENCY_OPTIONS,
  TIMEZONE_OPTIONS,
} from "@/lib/config/regions";

export default function DevUiShowcasePage() {
  // Gated in production (Section 92 & 93)
  if (process.env.NODE_ENV === "production") {
    notFound();
  }

  const { addToast } = useNexusToast();

  // State controls for interactive showcase
  const [btnLoading, setBtnLoading] = useState(false);
  const [inputText, setInputText] = useState("Karthik");
  const [inputSearch, setInputSearch] = useState("");
  const [textareaText, setTextareaText] = useState("Enterprise operations in Singapore.");
  const [checkbox1, setCheckbox1] = useState(true);
  const [checkbox2, setCheckbox2] = useState(false);
  const [checkboxIndet, setCheckboxIndet] = useState(false);
  const [radioVal, setRadioVal] = useState("sg");
  const [switch1, setSwitch1] = useState(true);
  const [switch2, setSwitch2] = useState(false);
  const [selectVal, setSelectVal] = useState("SGD");
  const [searchableSelectVal, setSearchableSelectVal] = useState("Asia/Singapore");
  const [sliderVal, setSliderVal] = useState(75);
  const [activeTab, setActiveTab] = useState("buttons");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const currencyOptions = CURRENCY_OPTIONS;
  const tzOptions = TIMEZONE_OPTIONS;

  const showcaseTabs = [
    { id: "buttons", label: "Buttons & Actions" },
    { id: "inputs", label: "Inputs & Controls" },
    { id: "overlays", label: "Popups & Dialogs" },
    { id: "feedback", label: "Feedback & Status" },
  ];

  return (
    <div style={{ minHeight: "100vh", background: "var(--surface-base)", color: "var(--text-primary)", padding: "40px 24px" }}>
      <div style={{ maxWidth: "1080px", margin: "0 auto" }}>
        {/* Header */}
        <div style={{ marginBottom: "32px", borderBottom: "1px solid var(--border-subtle)", paddingBottom: "24px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "6px" }}>
            <NexusBadge variant="active">NEXUS SYSTEM 3.1</NexusBadge>
            <NexusBadge variant="owner">DEV PLAYGROUND</NexusBadge>
          </div>
          <h1 style={{ fontSize: "32px", fontWeight: 500, margin: "6px 0 8px", letterSpacing: "-0.03em" }}>
            Global Nexus UI System Audit
          </h1>
          <p style={{ color: "var(--text-secondary)", fontSize: "14px", margin: 0 }}>
            Standardized custom obsidian primitives with zero default browser UI. Singapore locale (en-SG) / Asia/Singapore timezone.
          </p>
        </div>

        {/* Tab switcher */}
        <div style={{ marginBottom: "32px" }}>
          <NexusTabs
            tabs={showcaseTabs}
            activeTab={activeTab}
            onChange={setActiveTab}
          />
        </div>

        {/* Section 1: Buttons & Actions */}
        {activeTab === "buttons" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "32px" }}>
            <div className="auth-surface glass" style={{ padding: "24px", borderRadius: "var(--radius-lg)" }}>
              <h2 style={{ fontSize: "18px", margin: "0 0 16px" }}>Button Variants</h2>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", alignItems: "center" }}>
                <NexusButton variant="primary">Primary Action</NexusButton>
                <NexusButton variant="secondary">Secondary Action</NexusButton>
                <NexusButton variant="ghost">Ghost Button</NexusButton>
                <NexusButton variant="danger" icon={<Trash2 size={14} />}>Danger Action</NexusButton>
                <NexusButton variant="success" icon={<Check size={14} />}>Success Action</NexusButton>
                <NexusButton
                  variant="primary"
                  loading={btnLoading}
                  onClick={() => {
                    setBtnLoading(true);
                    setTimeout(() => setBtnLoading(false), 2000);
                  }}
                >
                  {btnLoading ? "Processing" : "Click for Loading State"}
                </NexusButton>
                <NexusButton disabled variant="primary">Disabled</NexusButton>
              </div>
            </div>

            <div className="auth-surface glass" style={{ padding: "24px", borderRadius: "var(--radius-lg)" }}>
              <h2 style={{ fontSize: "18px", margin: "0 0 16px" }}>Button Sizes & Icon Controls</h2>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "16px", alignItems: "center" }}>
                <NexusButton size="sm" variant="primary">Small (32px)</NexusButton>
                <NexusButton size="md" variant="primary">Medium (40px)</NexusButton>
                <NexusButton size="lg" variant="primary">Large (46px)</NexusButton>

                <div style={{ display: "flex", gap: "8px", alignItems: "center", marginLeft: "16px" }}>
                  <NexusTooltip content="Settings Configuration">
                    <NexusIconButton label="Settings"><Settings size={15} /></NexusIconButton>
                  </NexusTooltip>
                  <NexusTooltip content="Create New Workspace">
                    <NexusIconButton label="Add" variant="secondary"><Plus size={15} /></NexusIconButton>
                  </NexusTooltip>
                  <NexusTooltip content="Autonomous Agent">
                    <NexusIconButton label="Bot" variant="primary"><Bot size={15} /></NexusIconButton>
                  </NexusTooltip>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Section 2: Inputs & Controls */}
        {activeTab === "inputs" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "32px" }}>
            <div className="auth-surface glass" style={{ padding: "24px", borderRadius: "var(--radius-lg)" }}>
              <h2 style={{ fontSize: "18px", margin: "0 0 16px" }}>Text Inputs & Search</h2>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
                <NexusInput
                  id="dev-name"
                  label="Display Name"
                  value={inputText}
                  onChange={e => setInputText(e.target.value)}
                  leftIcon={<Building2 size={15} />}
                  helperText="Public tenant operator identification."
                />
                <NexusInput
                  id="dev-password"
                  label="Password Field"
                  type="password"
                  defaultValue="NeuralPassphrase2026!"
                  helperText="Custom eye toggle with zero browser decoration."
                />
                <NexusInput
                  id="dev-error"
                  label="Input with Error"
                  value="invalid_entry"
                  error="Format must conform to NEXUS regional boundary rules."
                />
                <NexusSearchField
                  value={inputSearch}
                  onChange={e => setInputSearch(e.target.value)}
                  placeholder="Filter workspaces, neural nodes, agents..."
                  onClear={() => setInputSearch("")}
                />
              </div>

              <div style={{ marginTop: "20px" }}>
                <NexusTextarea
                  id="dev-textarea"
                  label="Operational Context & Description"
                  value={textareaText}
                  onChange={e => setTextareaText(e.target.value)}
                  rows={3}
                  maxLength={300}
                />
              </div>
            </div>

            <div className="auth-surface glass" style={{ padding: "24px", borderRadius: "var(--radius-lg)" }}>
              <h2 style={{ fontSize: "18px", margin: "0 0 16px" }}>Custom Dropdowns & Selects (No Native UI)</h2>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
                <NexusSelect
                  label="Currency (Standard Select)"
                  value={selectVal}
                  onChange={setSelectVal}
                  options={currencyOptions}
                />
                <NexusSelect
                  label="Timezone (Searchable Select)"
                  value={searchableSelectVal}
                  onChange={setSearchableSelectVal}
                  options={tzOptions}
                  searchable
                />
              </div>
            </div>

            <div className="auth-surface glass" style={{ padding: "24px", borderRadius: "var(--radius-lg)" }}>
              <h2 style={{ fontSize: "18px", margin: "0 0 16px" }}>Custom Toggles, Radios & Checkboxes</h2>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "24px" }}>
                <div>
                  <h3 style={{ fontSize: "13px", color: "var(--text-secondary)", marginBottom: "12px" }}>CHECKBOXES</h3>
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                    <NexusCheckbox
                      checked={checkbox1}
                      onChange={e => setCheckbox1(e.target.checked)}
                      label="Strict Tenant Isolation"
                    />
                    <NexusCheckbox
                      checked={checkbox2}
                      onChange={e => setCheckbox2(e.target.checked)}
                      label="Audit Log Replication"
                    />
                    <NexusCheckbox
                      checked={checkboxIndet}
                      indeterminate
                      onChange={e => setCheckboxIndet(e.target.checked)}
                      label="Partial Deployment"
                    />
                    <NexusCheckbox
                      checked={false}
                      disabled
                      onChange={() => {}}
                      label="Read-Only Root Parameter"
                    />
                  </div>
                </div>

                <div>
                  <h3 style={{ fontSize: "13px", color: "var(--text-secondary)", marginBottom: "12px" }}>RADIO BUTTONS</h3>
                  <NexusRadioGroup
                    value={radioVal}
                    onChange={setRadioVal}
                    options={[
                      { value: "sg", label: "Singapore (Primary Region)" },
                      { value: "us", label: "US East (Secondary Node)" },
                      { value: "eu", label: "Europe (Cold Storage)" },
                    ]}
                  />
                </div>

                <div>
                  <h3 style={{ fontSize: "13px", color: "var(--text-secondary)", marginBottom: "12px" }}>SWITCHES</h3>
                  <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                    <NexusSwitch
                      checked={switch1}
                      onChange={setSwitch1}
                      label="Reduced Neural Motion"
                    />
                    <NexusSwitch
                      checked={switch2}
                      onChange={setSwitch2}
                      label="Sound Telemetry Effects"
                    />
                  </div>
                </div>
              </div>

              <div style={{ marginTop: "24px", paddingTop: "20px", borderTop: "1px solid var(--border-subtle)" }}>
                <h3 style={{ fontSize: "13px", color: "var(--text-secondary)", marginBottom: "12px" }}>
                  SLIDER (Value: {sliderVal}%)
                </h3>
                <div style={{ maxWidth: "360px" }}>
                  <NexusSlider
                    min={0}
                    max={100}
                    value={sliderVal}
                    onChange={setSliderVal}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Section 3: Popups & Dialogs (Mandatory Centered Rule) */}
        {activeTab === "overlays" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "32px" }}>
            <div className="auth-surface glass" style={{ padding: "24px", borderRadius: "var(--radius-lg)" }}>
              <h2 style={{ fontSize: "18px", margin: "0 0 8px" }}>Centered Viewport Dialogs (Section 23 Rule)</h2>
              <p style={{ color: "var(--text-secondary)", fontSize: "13px", marginBottom: "20px" }}>
                All blocking modals open in the exact visual center of the viewport via fixed portal overlays with background scroll lock.
              </p>

              <div style={{ display: "flex", gap: "14px" }}>
                <NexusButton
                  variant="primary"
                  onClick={() => setDialogOpen(true)}
                  icon={<Sparkles size={14} />}
                >
                  Open Centered NexusDialog
                </NexusButton>

                <NexusButton
                  variant="danger"
                  onClick={() => setConfirmOpen(true)}
                  icon={<Trash2 size={14} />}
                >
                  Open Centered NexusConfirmDialog
                </NexusButton>
              </div>
            </div>

            <div className="auth-surface glass" style={{ padding: "24px", borderRadius: "var(--radius-lg)" }}>
              <h2 style={{ fontSize: "18px", margin: "0 0 16px" }}>NexusScrollArea with Filament Scrollbar</h2>
              <NexusScrollArea maxHeight={200} style={{ padding: "12px", border: "1px solid var(--border-subtle)", borderRadius: "var(--radius-md)" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: "10px", fontSize: "13px", color: "var(--text-secondary)" }}>
                  <p>1. Custom scrollbar filament replaces thick default browser scrollbar.</p>
                  <p>2. Transparent track ensures seamless integration into obsidian glass themes.</p>
                  <p>3. Dynamic hover illumination activates when hovering the scroll area.</p>
                  <p>4. Tested across WebKit, Chrome, Edge, and Firefox (scrollbar-color & scrollbar-width).</p>
                  <p>5. Zero ugly white browser background on elastic bounce/overscroll.</p>
                  <p>6. Keyboard arrow navigation and mouse wheel scrolling work smoothly.</p>
                  <p>7. Fits inside compact context panels and large configuration lists.</p>
                  <p>8. Full support for horizontal tables and data grids.</p>
                </div>
              </NexusScrollArea>
            </div>

            {/* Centered Showcase Dialog */}
            <NexusDialog
              isOpen={dialogOpen}
              onClose={() => setDialogOpen(false)}
              eyebrow="NEURAL SYSTEM DEMO"
              title="Centered Modal Dialog"
              description="Demonstrating perfect viewport centering, focus trapping, luminous corners, and internal scroll."
              footer={
                <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end", width: "100%" }}>
                  <NexusButton variant="secondary" onClick={() => setDialogOpen(false)}>
                    Close
                  </NexusButton>
                  <NexusButton
                    variant="primary"
                    onClick={() => {
                      addToast({
                        type: "success",
                        title: "Dialog Action Confirmed",
                        description: "Modal state committed to local runtime.",
                      });
                      setDialogOpen(false);
                    }}
                  >
                    Confirm Action
                  </NexusButton>
                </div>
              }
            >
              <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                <NexusInput
                  id="dialog-sample-input"
                  label="Sample Dialog Field"
                  placeholder="Focus is automatically trapped here"
                  defaultValue="Singapore Regional Hub"
                />
                <NexusSelect
                  label="Sample Dialog Select"
                  value={selectVal}
                  onChange={setSelectVal}
                  options={currencyOptions}
                />
                <p style={{ fontSize: "12px", color: "var(--text-muted)", margin: 0 }}>
                  Press <kbd style={{ padding: "1px 5px", background: "rgba(255,255,255,0.08)", borderRadius: "3px" }}>Esc</kbd> to test keyboard closing, or click outside on the backdrop.
                </p>
              </div>
            </NexusDialog>

            {/* Centered Confirm Dialog */}
            <NexusConfirmDialog
              isOpen={confirmOpen}
              onClose={() => setConfirmOpen(false)}
              onConfirm={() => {
                addToast({
                  type: "warning",
                  title: "Action Approved",
                  description: "Destructive confirmation executed.",
                });
                setConfirmOpen(false);
              }}
              title="Deactivate Intelligence Cluster?"
              eyebrow="HIGH-IMPACT CONFIRMATION"
              description="This action will pause all autonomous agents in this cluster. Operational records will remain preserved in SQLite."
              confirmText="Deactivate Cluster"
              cancelText="Keep Active"
              variant="danger"
            />
          </div>
        )}

        {/* Section 4: Feedback & Status */}
        {activeTab === "feedback" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "32px" }}>
            <div className="auth-surface glass" style={{ padding: "24px", borderRadius: "var(--radius-lg)" }}>
              <h2 style={{ fontSize: "18px", margin: "0 0 16px" }}>Toasts System (Queue limit: 3, Live Region)</h2>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "12px" }}>
                <NexusButton
                  variant="success"
                  onClick={() =>
                    addToast({
                      type: "success",
                      title: "Workspace Created",
                      description: "Cluster formed in 3D neural universe.",
                    })
                  }
                >
                  Success Toast
                </NexusButton>
                <NexusButton
                  variant="secondary"
                  onClick={() =>
                    addToast({
                      type: "info",
                      title: "Agent Standby",
                      description: "Autonomous worker awaiting instructions.",
                    })
                  }
                >
                  Info Toast
                </NexusButton>
                <NexusButton
                  variant="secondary"
                  onClick={() =>
                    addToast({
                      type: "warning",
                      title: "Tenancy Boundary Notice",
                      description: "Approaching operational quota for Singapore region.",
                    })
                  }
                >
                  Warning Toast
                </NexusButton>
                <NexusButton
                  variant="danger"
                  onClick={() =>
                    addToast({
                      type: "error",
                      title: "Connection Interrupted",
                      description: "Unable to reach database gateway.",
                    })
                  }
                >
                  Error Toast
                </NexusButton>
              </div>
            </div>

            <div className="auth-surface glass" style={{ padding: "24px", borderRadius: "var(--radius-lg)" }}>
              <h2 style={{ fontSize: "18px", margin: "0 0 16px" }}>Badges & Status Elements</h2>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center" }}>
                <NexusBadge variant="default">DEFAULT</NexusBadge>
                <NexusBadge variant="active">ACTIVE</NexusBadge>
                <NexusBadge variant="warning">PAUSED</NexusBadge>
                <NexusBadge variant="danger">RETIRED</NexusBadge>
                <NexusBadge variant="info">NEURAL ACCESS</NexusBadge>
                <NexusBadge variant="owner">OWNER</NexusBadge>
              </div>
            </div>

            <div className="auth-surface glass" style={{ padding: "24px", borderRadius: "var(--radius-lg)" }}>
              <h2 style={{ fontSize: "18px", margin: "0 0 16px" }}>Loaders & Dark Skeletons (No Generic Spinners)</h2>
              <div style={{ display: "flex", alignItems: "center", gap: "24px", marginBottom: "20px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <NexusLoader size="micro" />
                  <span style={{ fontSize: "12px", color: "var(--text-secondary)" }}>Micro Pulse</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <NexusLoader size="inline" />
                  <span style={{ fontSize: "12px", color: "var(--text-secondary)" }}>Inline Activity</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <NexusLoader size="page" />
                  <span style={{ fontSize: "12px", color: "var(--text-secondary)" }}>Page Core Loader</span>
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <NexusSkeleton height={20} width="60%" />
                <NexusSkeleton height={14} width="100%" />
                <NexusSkeleton height={14} width="85%" />
              </div>
            </div>

            <div className="auth-surface glass" style={{ padding: "24px", borderRadius: "var(--radius-lg)" }}>
              <h2 style={{ fontSize: "18px", margin: "0 0 16px" }}>Empty & Error States</h2>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "20px" }}>
                <div style={{ padding: "20px", border: "1px solid var(--border-subtle)", borderRadius: "var(--radius-md)" }}>
                  <NexusEmptyState
                    title="No Deployments"
                    description="This workspace does not currently have active autonomous workers deployed."
                    actionLabel="Deploy Specialist"
                    onAction={() => {}}
                  />
                </div>
                <div style={{ padding: "20px", border: "1px solid var(--border-subtle)", borderRadius: "var(--radius-md)" }}>
                  <NexusErrorState
                    title="Access Restricted"
                    message="You do not possess operator permissions for this business domain."
                    type="403"
                    onRetry={() => {}}
                  />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
