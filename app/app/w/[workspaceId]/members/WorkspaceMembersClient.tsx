"use client";

import type { WorkspaceMemberViewModel, WorkspaceViewModel } from "@/lib/workspaces/types";
import WorkspaceSubpageHeader from "@/components/nexus/WorkspaceSubpageHeader";
import { NexusBadge } from "@/components/nexus/ui";

const roleLabels = { OWNER: "Owner", ADMIN: "Admin", MANAGER: "Manager", MEMBER: "Member" };

export default function WorkspaceMembersClient({
  workspace,
  members,
}: {
  workspace: WorkspaceViewModel;
  members: WorkspaceMemberViewModel[];
}) {
  const joinedDate = new Intl.DateTimeFormat("en-SG", {
    dateStyle: "medium",
    timeZone: workspace.timezone,
  });

  return (
    <div className="workspace-subpage-shell">
      <WorkspaceSubpageHeader workspace={workspace} activeTab="members" />
      <main className="workspace-subpage-container narrow">
        <header className="workspace-subpage-hero">
          <h1 className="hero-title">Members &amp; Access</h1>
          <p className="hero-subtitle">People who have access to {workspace.name} and their workspace roles.</p>
        </header>
        <section className="workspace-member-section" aria-labelledby="workspace-member-heading">
          <div className="workspace-member-heading">
            <h2 id="workspace-member-heading">Members</h2>
            <span>{members.length} {members.length === 1 ? "person" : "people"}</span>
          </div>
          <ul className="workspace-member-list">
            {members.map((member) => {
              const name = member.user.displayName || member.user.email.split("@")[0];
              const variant = member.role === "OWNER" ? "owner" : member.role === "ADMIN" ? "admin" : "member";
              return (
                <li className="workspace-member-row" key={member.id}>
                  <span className="workspace-member-avatar" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>
                  <div className="workspace-member-name">
                    <strong>{name}</strong>
                    <span>{member.user.email}</span>
                  </div>
                  <div className="workspace-member-role">
                    <NexusBadge variant={variant}>{roleLabels[member.role]}</NexusBadge>
                    <time dateTime={member.joinedAt}>Joined {joinedDate.format(new Date(member.joinedAt))}</time>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      </main>
    </div>
  );
}
