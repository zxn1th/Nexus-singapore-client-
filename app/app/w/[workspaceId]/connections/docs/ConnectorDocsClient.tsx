"use client";
import { connectorAvailable } from "@/lib/nexus/product-profile";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Search,
  ExternalLink,
  Copy,
  Check,
  ShieldCheck,
  Key,
  BookOpen,
  Wrench,
  CheckCircle2,
  Plug,
} from "lucide-react";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import WorkspaceSubpageHeader from "@/components/nexus/WorkspaceSubpageHeader";
import { NexusButton, NexusInput } from "@/components/nexus/ui";
import { CONNECTOR_DOCS, ConnectorDocumentation } from "@/lib/nexus/connectors/docs/connector-docs";

export default function ConnectorDocsClient({
  workspace,
}: {
  workspace: WorkspaceViewModel;
}) {
  const docsList = Object.values(CONNECTOR_DOCS).filter((doc) => connectorAvailable(doc.key));
  const [selectedKey, setSelectedKey] = useState<string>("google_gmail");
  const [search, setSearch] = useState("");
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const filteredDocs = docsList.filter((doc) => {
    const q = search.toLowerCase();
    return (
      doc.name.toLowerCase().includes(q) ||
      doc.category.toLowerCase().includes(q) ||
      doc.overview.toLowerCase().includes(q) ||
      doc.key.toLowerCase().includes(q)
    );
  });

  const activeDoc: ConnectorDocumentation =
    CONNECTOR_DOCS[selectedKey] || docsList[0];

  const handleCopy = (text: string, fieldId: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(fieldId);
    setTimeout(() => setCopiedField(null), 2000);
  };

  return (
    <div style={{ minHeight: "100vh", background: "#060913", color: "#f8fafc" }}>
      <WorkspaceSubpageHeader workspace={workspace} activeTab="connections" />

      <main style={{ maxWidth: "1280px", margin: "0 auto", padding: "32px 24px" }}>
        {/* Top Breadcrumb & Title */}
        <div style={{ marginBottom: "28px" }}>
          <Link
            href={`/app/w/${workspace.id}/connections`}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              color: "#38bdf8",
              fontSize: "13px",
              textDecoration: "none",
              marginBottom: "12px",
            }}
          >
            <ArrowLeft size={14} /> Back to Verified Connections
          </Link>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "16px" }}>
            <div>
              <h1 style={{ fontSize: "28px", fontWeight: "700", margin: "0 0 6px", letterSpacing: "-0.02em" }}>
                Connector Setup & API Documentation
              </h1>
              <p style={{ color: "#94a3b8", fontSize: "14px", margin: 0, maxWidth: "700px" }}>
                Complete step-by-step developer guides for obtaining API credentials, configuring OAuth redirect URIs, setting permissions, and enabling tools for your AI workforce.
              </p>
            </div>
            <Link href={`/app/w/${workspace.id}/connections`}>
              <NexusButton variant="primary">
                <Plug size={14} style={{ marginRight: "6px" }} />
                Manage Active Connections
              </NexusButton>
            </Link>
          </div>
        </div>

        {/* Global Redirect URI Card */}
        <div
          style={{
            background: "rgba(30, 41, 59, 0.4)",
            border: "1px solid rgba(56, 189, 248, 0.2)",
            borderRadius: "12px",
            padding: "16px 20px",
            marginBottom: "32px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "16px",
          }}
        >
          <div>
            <div style={{ fontSize: "13px", fontWeight: "600", color: "#38bdf8", marginBottom: "4px" }}>
              NEXUS Universal OAuth 2.0 Redirect URI
            </div>
            <div style={{ fontSize: "12px", color: "#94a3b8" }}>
              Use this callback URL when creating OAuth Apps in Google, GitHub, Slack, Xero, or Microsoft:
            </div>
          </div>
          <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
            <code
              style={{
                background: "rgba(0, 0, 0, 0.4)",
                padding: "6px 12px",
                borderRadius: "6px",
                fontSize: "12px",
                color: "#f1f5f9",
                border: "1px solid rgba(255, 255, 255, 0.1)",
              }}
            >
              https://nexusaios.space/api/nexus/connectors/oauth/callback
            </code>
            <NexusButton
              variant="secondary"
              size="sm"
              onClick={() =>
                handleCopy(
                  "https://nexusaios.space/api/nexus/connectors/oauth/callback",
                  "global_prod_uri"
                )
              }
            >
              {copiedField === "global_prod_uri" ? (
                <Check size={13} color="#34d399" />
              ) : (
                <Copy size={13} />
              )}
            </NexusButton>
          </div>
        </div>

        {/* Two-Column Layout */}
        <div style={{ display: "grid", gridTemplateColumns: "300px 1fr", gap: "28px", alignItems: "flex-start" }}>
          {/* Left Navigation: Connector List */}
          <div
            style={{
              background: "rgba(15, 23, 42, 0.5)",
              border: "1px solid rgba(255, 255, 255, 0.08)",
              borderRadius: "14px",
              padding: "16px",
            }}
          >
            <div style={{ marginBottom: "14px" }}>
              <NexusInput
                placeholder="Search setup guides..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                leftIcon={<Search size={14} color="#64748b" />}
              />
            </div>

            <div style={{ fontSize: "11px", fontWeight: "600", color: "#64748b", textTransform: "uppercase", padding: "0 8px 8px" }}>
              All 16 Connectors ({filteredDocs.length})
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "4px", maxHeight: "650px", overflowY: "auto" }}>
              {filteredDocs.map((doc) => {
                const isSelected = doc.key === activeDoc.key;
                return (
                  <button
                    key={doc.key}
                    onClick={() => setSelectedKey(doc.key)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "10px 12px",
                      borderRadius: "8px",
                      background: isSelected ? "rgba(56, 189, 248, 0.12)" : "transparent",
                      border: isSelected ? "1px solid rgba(56, 189, 248, 0.3)" : "1px solid transparent",
                      color: isSelected ? "#38bdf8" : "#cbd5e1",
                      textAlign: "left",
                      cursor: "pointer",
                      transition: "all 0.15s ease",
                    }}
                  >
                    <div>
                      <div style={{ fontSize: "13px", fontWeight: isSelected ? "600" : "500" }}>{doc.name}</div>
                      <div style={{ fontSize: "11px", color: "#64748b" }}>{doc.authType}</div>
                    </div>
                    {isSelected && <CheckCircle2 size={14} color="#38bdf8" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Content: Comprehensive Guide */}
          <div
            style={{
              background: "rgba(15, 23, 42, 0.6)",
              border: "1px solid rgba(255, 255, 255, 0.08)",
              borderRadius: "14px",
              padding: "28px",
            }}
          >
            {/* Guide Header */}
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                paddingBottom: "20px",
                borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
                marginBottom: "24px",
                flexWrap: "wrap",
                gap: "16px",
              }}
            >
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "8px" }}>
                  <h2 style={{ fontSize: "22px", fontWeight: "700", margin: 0 }}>{activeDoc.name}</h2>
                  <span
                    style={{
                      background: "rgba(56, 189, 248, 0.15)",
                      color: "#38bdf8",
                      fontSize: "11px",
                      fontWeight: "600",
                      padding: "3px 8px",
                      borderRadius: "6px",
                      border: "1px solid rgba(56, 189, 248, 0.3)",
                    }}
                  >
                    {activeDoc.authType}
                  </span>
                  <span
                    style={{
                      background: "rgba(255, 255, 255, 0.05)",
                      color: "#94a3b8",
                      fontSize: "11px",
                      padding: "3px 8px",
                      borderRadius: "6px",
                    }}
                  >
                    {activeDoc.category}
                  </span>
                </div>
                <p style={{ color: "#94a3b8", fontSize: "14px", margin: 0, lineHeight: "1.6" }}>
                  {activeDoc.overview}
                </p>
              </div>

              {activeDoc.portalUrl && (
                <a
                  href={activeDoc.portalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ textDecoration: "none" }}
                >
                  <NexusButton variant="secondary" size="sm">
                    Open {activeDoc.portalName}
                    <ExternalLink size={13} style={{ marginLeft: "6px" }} />
                  </NexusButton>
                </a>
              )}
            </div>

            {/* Quick Setup Checklist */}
            <section style={{ marginBottom: "28px" }}>
              <h3 style={{ fontSize: "15px", fontWeight: "600", color: "#f1f5f9", marginBottom: "16px", display: "flex", alignItems: "center", gap: "8px" }}>
                <BookOpen size={16} color="#38bdf8" />
                Step-by-Step Setup Guide
              </h3>

              <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                {activeDoc.quickSteps.map((step, idx) => (
                  <div
                    key={idx}
                    style={{
                      background: "rgba(0, 0, 0, 0.25)",
                      border: "1px solid rgba(255, 255, 255, 0.05)",
                      borderRadius: "10px",
                      padding: "16px",
                    }}
                  >
                    <div style={{ fontSize: "14px", fontWeight: "600", color: "#e2e8f0", marginBottom: "6px" }}>
                      {step.title}
                    </div>
                    <div style={{ fontSize: "13px", color: "#94a3b8", lineHeight: "1.5" }}>
                      {step.description}
                    </div>
                    {step.codeSnippet && (
                      <div style={{ marginTop: "10px", position: "relative" }}>
                        <pre
                          style={{
                            background: "rgba(0, 0, 0, 0.6)",
                            border: "1px solid rgba(255, 255, 255, 0.1)",
                            borderRadius: "6px",
                            padding: "10px 12px",
                            fontSize: "12px",
                            color: "#34d399",
                            overflowX: "auto",
                            margin: 0,
                          }}
                        >
                          {step.codeSnippet}
                        </pre>
                        <button
                          onClick={() => handleCopy(step.codeSnippet!, `code_${idx}`)}
                          style={{
                            position: "absolute",
                            top: "6px",
                            right: "6px",
                            background: "rgba(255, 255, 255, 0.1)",
                            border: "none",
                            borderRadius: "4px",
                            color: "#cbd5e1",
                            padding: "4px 8px",
                            fontSize: "11px",
                            cursor: "pointer",
                            display: "flex",
                            alignItems: "center",
                            gap: "4px",
                          }}
                        >
                          {copiedField === `code_${idx}` ? <Check size={12} color="#34d399" /> : <Copy size={12} />}
                          Copy
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>

            {/* Required Scopes / Permissions */}
            {activeDoc.requiredScopes.length > 0 && (
              <section style={{ marginBottom: "28px" }}>
                <h3 style={{ fontSize: "15px", fontWeight: "600", color: "#f1f5f9", marginBottom: "12px", display: "flex", alignItems: "center", gap: "8px" }}>
                  <ShieldCheck size={16} color="#10b981" />
                  Required Permissions & Scopes
                </h3>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                  {activeDoc.requiredScopes.map((scope) => (
                    <span
                      key={scope}
                      style={{
                        background: "rgba(16, 185, 129, 0.1)",
                        border: "1px solid rgba(16, 185, 129, 0.25)",
                        color: "#34d399",
                        padding: "5px 10px",
                        borderRadius: "6px",
                        fontSize: "12px",
                        fontFamily: "monospace",
                      }}
                    >
                      {scope}
                    </span>
                  ))}
                </div>
              </section>
            )}

            {/* Credential Fields Required */}
            {activeDoc.credentialFields.length > 0 && (
              <section style={{ marginBottom: "28px" }}>
                <h3 style={{ fontSize: "15px", fontWeight: "600", color: "#f1f5f9", marginBottom: "12px", display: "flex", alignItems: "center", gap: "8px" }}>
                  <Key size={16} color="#fbbf24" />
                  Required Connection Fields
                </h3>
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  {activeDoc.credentialFields.map((field) => (
                    <div
                      key={field.fieldKey}
                      style={{
                        background: "rgba(0, 0, 0, 0.2)",
                        border: "1px solid rgba(255, 255, 255, 0.05)",
                        borderRadius: "8px",
                        padding: "12px 14px",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <div>
                        <div style={{ fontSize: "13px", fontWeight: "600", color: "#f8fafc" }}>
                          {field.label} {field.secret && <span style={{ color: "#f87171", fontSize: "11px" }}>(Encrypted)</span>}
                        </div>
                        <div style={{ fontSize: "12px", color: "#94a3b8" }}>{field.helpText}</div>
                      </div>
                      <code style={{ fontSize: "11px", color: "#64748b", background: "rgba(0, 0, 0, 0.3)", padding: "3px 6px", borderRadius: "4px" }}>
                        {field.placeholder}
                      </code>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Available Agent Tools */}
            <section style={{ marginBottom: "28px" }}>
              <h3 style={{ fontSize: "15px", fontWeight: "600", color: "#f1f5f9", marginBottom: "12px", display: "flex", alignItems: "center", gap: "8px" }}>
                <Wrench size={16} color="#a855f7" />
                Available AI Agent Tools ({activeDoc.supportedTools.length})
              </h3>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: "12px" }}>
                {activeDoc.supportedTools.map((tool) => (
                  <div
                    key={tool.key}
                    style={{
                      background: "rgba(0, 0, 0, 0.25)",
                      border: "1px solid rgba(255, 255, 255, 0.05)",
                      borderRadius: "8px",
                      padding: "12px",
                    }}
                  >
                    <div style={{ fontSize: "13px", fontWeight: "600", color: "#c084fc", marginBottom: "4px" }}>
                      {tool.name}
                    </div>
                    <code style={{ fontSize: "11px", color: "#64748b", display: "block", marginBottom: "6px" }}>
                      {tool.key}
                    </code>
                    <div style={{ fontSize: "12px", color: "#94a3b8", lineHeight: "1.4" }}>
                      {tool.description}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Verification Tip */}
            <div
              style={{
                background: "rgba(56, 189, 248, 0.08)",
                border: "1px solid rgba(56, 189, 248, 0.2)",
                borderRadius: "10px",
                padding: "14px 18px",
                fontSize: "13px",
                color: "#93c5fd",
                display: "flex",
                alignItems: "center",
                gap: "10px",
              }}
            >
              <CheckCircle2 size={16} color="#38bdf8" style={{ flexShrink: 0 }} />
              <div>
                <strong>Automatic Verification: </strong>
                {activeDoc.testingTip}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
