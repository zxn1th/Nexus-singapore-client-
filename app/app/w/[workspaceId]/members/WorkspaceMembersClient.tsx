"use client";

import Link from "next/link";
import { Crown, Shield, ShieldCheck, Users } from "lucide-react";
import type { WorkspaceMemberViewModel, WorkspaceViewModel } from "@/lib/workspaces/types";
import WorkspaceSubpageHeader from "@/components/nexus/WorkspaceSubpageHeader";
import { NexusBadge } from "@/components/nexus/ui";

export default function WorkspaceMembersClient({
  workspace,
  members,
}: {
  workspace: WorkspaceViewModel;
  members: WorkspaceMemberViewModel[];
}) {
  const isPersonal = workspace.type === "PERSONAL";

  return (
    <div className="workspace-subpage-shell">
      {/* Sticky Top Header Navigation */}
      <WorkspaceSubpageHeader workspace={workspace} activeTab="members" />

      {/* Main Content Container */}
      <div className="workspace-subpage-container narrow">
        {/* Hero Section */}
        <div className="workspace-subpage-hero">
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "16px", flexWrap: "wrap" }}>
            <div>
              <div className="hero-eyebrow">
                <span className="hero-eyebrow-dot" />
                <span>ACCESS & TENANCY ROSTER</span>
              </div>
              <h1 className="hero-title">Members & Access</h1>
              <p className="hero-subtitle">
                {isPersonal
                  ? `Your Personal workspace (${workspace.name}) is restricted exclusively to your own account.`
                  : `Authorized operators and cryptographically verified roles for ${workspace.name}.`}
              </p>
            </div>

            <div className="filter-meta-tag" style={{ background: "rgba(255, 255, 255, 0.04)", padding: "6px 14px", borderRadius: "8px", border: "1px solid rgba(255, 255, 255, 0.08)" }}>
              <span>Active Operators:</span>
              <strong>{members.length}</strong>
            </div>
          </div>
        </div>

        {/* Members Surface */}
        <div className="auth-surface glass" style={{ width: "100%", padding: "26px", borderRadius: "14px", border: "1px solid rgba(255, 255, 255, 0.08)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "18px" }}>
            <h2 style={{ fontSize: "17px", margin: 0, color: "#ffffff", fontWeight: 600 }}>Domain Operators</h2>
            <span style={{ fontSize: "12px", color: "rgba(255, 255, 255, 0.5)" }}>
              {members.length} {members.length === 1 ? "operator" : "operators"} enrolled
            </span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {members.map(member => {
              const displayName = member.user.displayName || member.user.email.split("@")[0];
              const isOwner = member.role === "OWNER";

              return (
                <div
                  key={member.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    background: "rgba(13, 14, 22, 0.65)",
                    border: "1px solid rgba(255, 255, 255, 0.07)",
                    borderRadius: "10px",
                    padding: "14px 18px",
                    transition: "border-color 0.2s ease",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
                    <div
                      style={{
                        width: "38px",
                        height: "38px",
                        borderRadius: "50%",
                        background: "linear-gradient(135deg, rgba(149, 133, 240, 0.25), rgba(78, 205, 196, 0.25))",
                        border: "1px solid rgba(255, 255, 255, 0.15)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontWeight: 600,
                        color: "#ffffff",
                        fontSize: "14px",
                      }}
                    >
                      {displayName.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <strong style={{ color: "#ffffff", fontSize: "14px", fontWeight: 600 }}>{displayName}</strong>
                        {isOwner && (
                          <NexusBadge variant="owner">
                            <Crown size={10} style={{ marginRight: "3px" }} /> Owner
                          </NexusBadge>
                        )}
                      </div>
                      <span style={{ color: "rgba(255, 255, 255, 0.5)", fontSize: "12px" }}>{member.user.email}</span>
                    </div>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
                    <div style={{ textAlign: "right" }}>
                      <NexusBadge
                        variant={isOwner ? "owner" : member.role === "ADMIN" ? "admin" : "member"}
                      >
                        {member.role}
                      </NexusBadge>
                      <span style={{ display: "block", color: "rgba(255, 255, 255, 0.4)", fontSize: "11px", marginTop: "3px" }}>
                        Joined {new Date(member.joinedAt).toLocaleDateString()}
                      </span>
                    </div>
                    <div
                      style={{
                        width: "8px",
                        height: "8px",
                        borderRadius: "50%",
                        background: member.status === "ACTIVE" ? "#4ecdc4" : "#8b74a6",
                        boxShadow: member.status === "ACTIVE" ? "0 0 8px #4ecdc4" : "none",
                      }}
                      title={member.status}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="auth-security-strip" style={{ marginTop: "24px", marginBottom: 0, padding: "12px 16px", borderRadius: "8px", background: "rgba(255, 255, 255, 0.02)", border: "1px solid rgba(255, 255, 255, 0.05)" }}>
            <span className="security-item" style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", color: "rgba(255, 255, 255, 0.6)" }}>
              <ShieldCheck size={14} style={{ color: "#4ecdc4" }} /> Role-Based Access Control
            </span>
            <span className="security-item" style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", color: "rgba(255, 255, 255, 0.6)" }}>
              <Shield size={14} style={{ color: "#b4a2f5" }} /> Strict Tenant Boundary
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
