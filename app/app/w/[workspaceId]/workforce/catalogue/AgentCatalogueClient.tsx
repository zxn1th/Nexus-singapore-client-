"use client";

import { errorMessage } from "@/lib/error-message";
import { useState } from "react";
import { productProfile, isCoreEssentialAgent } from "@/lib/nexus/product-profile";
import Link from "next/link";
import {
  Bot,
  Check,
  ChevronRight,
  LockKeyhole,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { AgentCatalogueItemViewModel } from "@/lib/workspaces/agent-types";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import { NexusMark } from "@/components/nexus/Primitives";
import WorkspaceSubpageHeader from "@/components/nexus/WorkspaceSubpageHeader";
import { useNexus } from "@/lib/nexus/store";
import {
  NexusButton,
  NexusInput,
  NexusTextarea,
  NexusDialog,
} from "@/components/nexus/ui";

export default function AgentCatalogueClient({
  workspace,
  initialCatalogue,
}: {
  workspace: WorkspaceViewModel;
  initialCatalogue: AgentCatalogueItemViewModel[];
  currentUserId: string;
}) {
  const canManage = workspace.role === "OWNER" || workspace.role === "ADMIN";
  const [query, setQuery] = useState("");
  const [catalogue, setCatalogue] = useState(initialCatalogue);
  const [categoryFilter, setCategoryFilter] = useState<"ESSENTIALS" | "ALL" | "BUSINESS" | "PERSONAL">(productProfile() === "core" && initialCatalogue.some(a => isCoreEssentialAgent(a.key)) ? "ESSENTIALS" : "ALL");
  const [selectedAgentForQuote, setSelectedAgentForQuote] = useState<AgentCatalogueItemViewModel | null>(null);
  const [selectedAgentForDeploy, setSelectedAgentForDeploy] = useState<AgentCatalogueItemViewModel | null>(null);
  const [quoteMessage, setQuoteMessage] = useState("");
  const [deployDisplayName, setDeployDisplayName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [deploySuccess, setDeploySuccess] = useState<string | null>(null);

  const loadWorkforce = useNexus(s => s.loadWorkforce);

  const refreshCatalogue = async () => {
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/catalogue`);
      if (res.ok) {
        const data = (await res.json()) as { catalogue?: AgentCatalogueItemViewModel[] };
        setCatalogue(data.catalogue || []);
      }
    } catch {}
  };

  const filteredCatalogue = catalogue.filter(item => {
    if (query.trim()) {
      return [item.name, item.shortDescription, item.longDescription, item.key]
        .some(value => value?.toLowerCase().includes(query.trim().toLowerCase()));
    }
    if (categoryFilter === "ESSENTIALS") return isCoreEssentialAgent(item.key);
    if (categoryFilter === "ALL") return true;
    return item.category === categoryFilter;
  });

  const handleRequestQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || !selectedAgentForQuote) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(
        `/api/workspaces/${workspace.id}/agents/${selectedAgentForQuote.id}/request-access`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: quoteMessage }),
        }
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || "Failed to submit quote request");
      }
      setSelectedAgentForQuote(null);
      setQuoteMessage("");
      await refreshCatalogue();
    } catch (e) {
      setError(errorMessage(e, "Failed to submit quote request"));
    } finally {
      setLoading(false);
    }
  };

  const handleDeployAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || !selectedAgentForDeploy) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(
        `/api/workspaces/${workspace.id}/agents/${selectedAgentForDeploy.id}/deploy`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ displayName: deployDisplayName.trim() || undefined }),
        }
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || "Failed to deploy agent");
      }
      const deployedName = selectedAgentForDeploy.name;
      setSelectedAgentForDeploy(null);
      setDeployDisplayName("");
      setDeploySuccess(deployedName);
      await refreshCatalogue();
      await loadWorkforce(workspace.id);
      setTimeout(() => setDeploySuccess(null), 4000);
    } catch (e) {
      setError(errorMessage(e, "Failed to deploy agent"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="workspace-subpage-shell">
      {/* Sticky Top Header Navigation */}
      <WorkspaceSubpageHeader workspace={workspace} activeTab="catalogue" />

      {/* Main Content Container */}
      <div className="workspace-subpage-container">
        {/* Hero Section */}
        <div className="workspace-subpage-hero">
          <div className="hero-eyebrow">
            <span className="hero-eyebrow-dot" />
            <span>AI Workforce</span>
          </div>
          <h1 className="hero-title">Agent Catalogue</h1>
          <p className="hero-subtitle">
            Find an agent by name or task, then add it to <strong>{workspace.name}</strong>.
          </p>
        </div>

        {deploySuccess && (
          <div
            style={{
              padding: "16px 20px",
              borderRadius: "10px",
              background: "rgba(78, 205, 196, 0.12)",
              border: "1px solid rgba(78, 205, 196, 0.4)",
              color: "#4ecdc4",
              display: "flex",
              alignItems: "center",
              gap: "12px",
              marginBottom: "24px",
              fontSize: "14px",
              backdropFilter: "blur(12px)",
            }}
          >
            <Check size={18} />
            <span>
              <strong>{deploySuccess}</strong> is now available in {workspace.name}.
            </span>
          </div>
        )}

        {error && (
          <div
            style={{
              padding: "14px 18px",
              borderRadius: "10px",
              background: "rgba(239, 68, 68, 0.12)",
              border: "1px solid rgba(239, 68, 68, 0.35)",
              color: "#fca5a5",
              display: "flex",
              alignItems: "center",
              gap: "10px",
              marginBottom: "24px",
              fontSize: "13px",
            }}
            role="alert"
          >
            <ShieldAlert size={16} />
            <span>{error}</span>
          </div>
        )}

        {/* Filter Controls Bar */}
        <div className="subpage-filter-bar">
          <div className="filter-pill-group">
              {productProfile() === "core" && <button className={`filter-pill-btn ${!query.trim() && categoryFilter === "ESSENTIALS" ? "active" : ""}`} onClick={() => { setQuery(""); setCategoryFilter("ESSENTIALS"); }}>Essentials ({catalogue.filter(a => isCoreEssentialAgent(a.key)).length})</button>}
            <button
              className={`filter-pill-btn ${!query.trim() && categoryFilter === "ALL" ? "active" : ""}`}
              onClick={() => { setQuery(""); setCategoryFilter("ALL"); }}
            >
              All Agents ({catalogue.length})
            </button>
            <button
              className={`filter-pill-btn ${!query.trim() && categoryFilter === "BUSINESS" ? "active" : ""}`}
              onClick={() => { setQuery(""); setCategoryFilter("BUSINESS"); }}
            >
              Business Collection ({catalogue.filter(a => a.category === "BUSINESS").length})
            </button>
            <button
              className={`filter-pill-btn ${!query.trim() && categoryFilter === "PERSONAL" ? "active" : ""}`}
              onClick={() => { setQuery(""); setCategoryFilter("PERSONAL"); }}
            >
              Personal Collection ({catalogue.filter(a => a.category === "PERSONAL").length})
            </button>
          </div>

          <input className="catalogue-search" type="search" aria-label="Search all agents"
            placeholder="Search all agents…" value={query}
            onChange={event => setQuery(event.target.value)} />
        </div>
        {query.trim() && <p role="status" className="body-copy" style={{ marginBottom: 16 }}>
          {filteredCatalogue.length} matching agents across all categories
        </p>}

        {/* Catalogue Responsive Grid */}
        <div className="subpage-cards-grid">
          {filteredCatalogue.map(agent => {
            const workforceUrl = `/app/w/${workspace.id}/workforce?deploymentId=${encodeURIComponent(agent.access.deploymentId ?? "")}`;
            const isDeployed = agent.access.deploymentStatus === "DEPLOYED";
            const isPaused = agent.access.deploymentStatus === "PAUSED";
            const isEntitled = agent.access.entitlementStatus === "ACTIVE";
            const isRequested = agent.access.requestStatus === "REQUESTED" || agent.access.requestStatus === "UNDER_REVIEW";
            const isCompatible = agent.isCompatible;
            const accentColor = agent.visualSignature || "#76b7ce";

            return (
              <div
                key={agent.id}
                className={`nexus-agent-card ${!isCompatible ? "incompatible" : ""}`}
                style={{ "--agent-accent": accentColor } as React.CSSProperties}
              >
                <div>
                  <div className="agent-card-header">
                    <div className="agent-card-identity">
                      <div
                        className="agent-card-emblem"
                        style={{
                          color: accentColor,
                          borderColor: `${accentColor}33`,
                          background: `${accentColor}12`,
                        }}
                      >
                        <NexusMark size={22} />
                      </div>
                      <div>
                        <h3 className="agent-card-name">{agent.name}</h3>
                        <span className="agent-card-role">{agent.shortDescription}</span>
                      </div>
                    </div>

                    <span className={`agent-card-category-tag ${agent.category.toLowerCase()}`}>
                      {agent.category}
                    </span>
                  </div>

                  <p className="agent-card-desc">{agent.longDescription}</p>

                  <div className="agent-card-capabilities">
                    <div className="agent-card-cap-title">Capabilities</div>
                    <div className="agent-card-cap-list">
                      {agent.capabilities.map(cap => (
                        <span key={cap} className="agent-card-cap-pill">
                          {cap}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Card Action Footer */}
                <div className="agent-card-footer">
                  {!isCompatible ? (
                    <div className="agent-incompatible-notice">
                      <ShieldAlert size={14} />
                      <span>Incompatible with {workspace.type.toLowerCase()} workspace</span>
                    </div>
                  ) : isDeployed ? (
                    <>
                      <span className="agent-status-badge deployed">
                        <span className="agent-status-beacon" />
                        <span>Deployed</span>
                      </span>
                      <Link
                        href={workforceUrl}
                        className="subpage-3d-button"
                        style={{ fontSize: "12px", padding: "4px 12px" }}
                      >
                        <span>{canManage ? "Manage" : "View"}</span>
                        <ChevronRight size={12} />
                      </Link>
                    </>
                  ) : isPaused ? (
                    <>
                      <span className="agent-status-badge paused">
                        <span className="agent-status-beacon" />
                        <span>Paused</span>
                      </span>
                      <Link
                        href={workforceUrl}
                        className="subpage-3d-button"
                        style={{ fontSize: "12px", padding: "4px 12px" }}
                      >
                        <span>{canManage ? "Resume" : "View"}</span>
                        <ChevronRight size={12} />
                      </Link>
                    </>
                  ) : !canManage && !isRequested ? (
                    <span className="body-copy">Ask an owner or admin to {isEntitled ? "deploy this agent" : "request a quote"}.</span>
                  ) : canManage && isEntitled ? (
                    <>
                      <span style={{ fontSize: "12px", color: "#b4a2f5", display: "inline-flex", alignItems: "center", gap: "6px" }}>
                        <Sparkles size={14} />
                        <span>Access Granted</span>
                      </span>
                      <NexusButton
                        size="sm"
                        variant="primary"
                        onClick={() => setSelectedAgentForDeploy(agent)}
                        icon={<Bot size={13} />}
                      >
                        Deploy Agent
                      </NexusButton>
                    </>
                  ) : isRequested ? (
                    <span style={{ fontSize: "12px", color: "#dfb271", display: "inline-flex", alignItems: "center", gap: "6px" }}>
                      <LockKeyhole size={13} />
                      <span>Quote Under Review</span>
                    </span>
                  ) : (
                    <>
                      <span style={{ fontSize: "12px", color: "rgba(255, 255, 255, 0.45)" }}>
                        Custom Quote
                      </span>
                      <NexusButton
                        size="sm"
                        variant="secondary"
                        onClick={() => setSelectedAgentForQuote(agent)}
                      >
                        Request Quote
                      </NexusButton>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Security & Entitlement Note */}
        <div className="security-feature-card" style={{ marginTop: "28px" }}>
          <div className="security-card-header">
            <ShieldCheck size={18} />
            <span>Workspace access</span>
          </div>
          <p className="security-card-desc">
            Some agents require approval before deployment. Manage deployed agents and their settings in AI Workforce.
          </p>
        </div>
      </div>

      {/* Quote Request Modal — Centered NexusDialog (Section 23, 24) */}
      <NexusDialog
        isOpen={!!selectedAgentForQuote}
        onClose={() => !loading && setSelectedAgentForQuote(null)}
        title={selectedAgentForQuote ? `Request Quote for ${selectedAgentForQuote.name}` : ""}
        eyebrow="ENTERPRISE ENTITLEMENT"
        description={
          selectedAgentForQuote
            ? `Submit a custom enterprise quotation request to deploy ${selectedAgentForQuote.name} to ${workspace.name}.`
            : undefined
        }
        size="md"
        footer={
          <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end", width: "100%" }}>
            <NexusButton
              type="button"
              variant="secondary"
              onClick={() => setSelectedAgentForQuote(null)}
              disabled={loading}
            >
              Cancel
            </NexusButton>
            <NexusButton
              type="submit"
              form="quote-request-form"
              variant="primary"
              loading={loading}
              icon={<Send size={13} />}
            >
              Submit Quote Request
            </NexusButton>
          </div>
        }
      >
        <form id="quote-request-form" onSubmit={handleRequestQuote}>
          <div style={{ marginTop: "4px" }}>
            <NexusTextarea
              id="quote-message"
              label="Business Requirements (Optional)"
              rows={4}
              placeholder="Describe your intended use cases, volume, or team requirements..."
              value={quoteMessage}
              onChange={e => setQuoteMessage(e.target.value)}
              disabled={loading}
            />
          </div>
        </form>
      </NexusDialog>

      {/* Deploy Confirmation Modal — Centered NexusDialog (Section 23, 24) */}
      <NexusDialog
        isOpen={!!selectedAgentForDeploy}
        onClose={() => !loading && setSelectedAgentForDeploy(null)}
        title={selectedAgentForDeploy ? `Deploy ${selectedAgentForDeploy.name}` : ""}
        eyebrow="AUTONOMOUS AGENT DEPLOYMENT"
        description={
          selectedAgentForDeploy
            ? `Deploying will create an active autonomous agent attached to ${workspace.name}. It will form an active neural cluster in your 3D workspace.`
            : undefined
        }
        size="md"
        footer={
          <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end", width: "100%" }}>
            <NexusButton
              type="button"
              variant="secondary"
              onClick={() => setSelectedAgentForDeploy(null)}
              disabled={loading}
            >
              Cancel
            </NexusButton>
            <NexusButton
              type="submit"
              form="deploy-agent-form"
              variant="primary"
              loading={loading}
              icon={<Bot size={14} />}
            >
              Confirm Deployment
            </NexusButton>
          </div>
        }
      >
        <form id="deploy-agent-form" onSubmit={handleDeployAgent}>
          <div style={{ marginTop: "4px" }}>
            <NexusInput
              id="deploy-display-name"
              label="Custom Agent Display Name (Optional)"
              type="text"
              placeholder={selectedAgentForDeploy?.name}
              value={deployDisplayName}
              onChange={e => setDeployDisplayName(e.target.value)}
              maxLength={50}
              disabled={loading}
            />
          </div>
        </form>
      </NexusDialog>
    </div>
  );
}
