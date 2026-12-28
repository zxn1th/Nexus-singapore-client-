"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Copy, ExternalLink, Search } from "lucide-react";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import WorkspaceSubpageHeader from "@/components/nexus/WorkspaceSubpageHeader";
import { NexusButton, NexusInput } from "@/components/nexus/ui";
import { CONNECTOR_DOCS } from "@/lib/nexus/connectors/docs/connector-docs";
import { connectorAvailable } from "@/lib/nexus/product-profile";
import styles from "./connector-docs.module.css";
import shared from "../connections.module.css";

const docs = Object.values(CONNECTOR_DOCS).filter((doc) => connectorAvailable(doc.key));

export default function ConnectorDocsClient({ workspace, initialKey }: {
  workspace: WorkspaceViewModel;
  initialKey?: string;
}) {
  const [selectedKey, setSelectedKey] = useState(initialKey ?? "google_gmail");
  const [search, setSearch] = useState("");
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [copyError, setCopyError] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout>>(null);

  const query = search.trim().toLowerCase();
  const matching = docs.filter((doc) => `${doc.name} ${doc.key} ${doc.category}`.toLowerCase().includes(query));
  const activeDoc = matching.find((doc) => doc.key === selectedKey) ?? matching[0];

  useEffect(() => () => {
    if (copyTimer.current !== null) clearTimeout(copyTimer.current);
  }, []);

  async function copyText(text: string, field: string) {
    setCopyError(false);
    try {
      await navigator.clipboard.writeText(text);
      if (copyTimer.current !== null) clearTimeout(copyTimer.current);
      setCopiedField(field);
      copyTimer.current = setTimeout(() => setCopiedField(null), 2000);
    } catch {
      setCopyError(true);
    }
  }

  return (
    <div className="workspace-subpage-layout">
      <WorkspaceSubpageHeader workspace={workspace} activeTab="connections" />
      <main className={shared.content}>
        <Link className={styles.back} href={`/app/w/${workspace.id}/connections`}>
          <ArrowLeft size={16} /> Integrations
        </Link>
        <header className={shared.header}>
          <div>
            <h1>Integration setup guides</h1>
            <p>Find credentials, review permissions, and verify provider connections.</p>
          </div>
        </header>
        <div className={styles.layout}>
          <aside className={styles.picker} aria-label="Find a setup guide">
            <NexusInput
              type="search"
              label="Search setup guides"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              leftIcon={<Search size={16} aria-hidden="true" />}
            />
            <label className={styles.choice}>
              <span>Integration</span>
              <select className={shared.select} value={activeDoc?.key ?? ""} disabled={!activeDoc}
                onChange={(event) => {
                  setSelectedKey(event.target.value);
                  setCopiedField(null);
                  setCopyError(false);
                }}>
                {!activeDoc && <option value="">No matching guides</option>}
                {matching.map((doc) => <option key={doc.key} value={doc.key}>{doc.name}</option>)}
              </select>
            </label>
          </aside>
          {activeDoc ? (
            <article className={styles.guide} aria-labelledby="setup-guide-title">
              <header>
                <h2 id="setup-guide-title">{activeDoc.name}</h2>
                <p>{activeDoc.overview}</p>
                {activeDoc.portalUrl && (
                  <a className="nexus-btn nexus-btn-secondary nexus-btn-sm" href={activeDoc.portalUrl}
                    target="_blank" rel="noopener noreferrer">
                    <span className="nexus-btn-content">{activeDoc.portalName} <ExternalLink size={14} /></span>
                  </a>
                )}
              </header>
              {copyError && <p className={shared.feedback} role="alert">Could not copy. Select and copy the text directly.</p>}
              {activeDoc.redirectUriProd && (
                <section aria-label="OAuth callback">
                  <h3>OAuth callback URL</h3>
                  <div className={styles.codeRow}>
                    <code>{activeDoc.redirectUriProd}</code>
                    <NexusButton size="sm" variant="ghost" onClick={() => void copyText(activeDoc.redirectUriProd!, "callback")}>
                      {copiedField === "callback" ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy</>}
                    </NexusButton>
                  </div>
                </section>
              )}
              {activeDoc.quickSteps.length > 0 && <section>
                <h3>Setup steps</h3>
                <ol className={styles.steps}>
                  {activeDoc.quickSteps.map((step, index) => (
                    <li key={step.title}>
                      <h4>{step.title}</h4>
                      <p>{step.description}</p>
                      {step.codeSnippet && <div className={styles.codeRow}>
                        <pre>{step.codeSnippet}</pre>
                        <NexusButton size="sm" variant="ghost" onClick={() => void copyText(step.codeSnippet!, `step-${index}`)}>
                          {copiedField === `step-${index}` ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy</>}
                        </NexusButton>
                      </div>}
                    </li>
                  ))}
                </ol>
              </section>}
              {activeDoc.requiredScopes.length > 0 && <section>
                <h3>Provider permissions</h3>
                <ul className={styles.scopes}>
                  {activeDoc.requiredScopes.map((scope) => <li key={scope}><code>{scope}</code></li>)}
                </ul>
              </section>}
              {activeDoc.credentialFields.length > 0 && <section>
                <h3>Provider credentials</h3>
                <dl className={styles.details}>
                  {activeDoc.credentialFields.map((field) => <div key={field.fieldKey}>
                    <dt>{field.label}</dt>
                    <dd>{field.helpText} {field.placeholder && <code>{field.placeholder}</code>}</dd>
                  </div>)}
                </dl>
              </section>}
              {activeDoc.supportedTools.length > 0 && <section>
                <h3>Available agent tools</h3>
                <dl className={styles.details}>
                  {activeDoc.supportedTools.map((tool) => <div key={tool.key}>
                    <dt>{tool.name}</dt><dd>{tool.description}</dd>
                  </div>)}
                </dl>
              </section>}
              <p className={shared.notice}>{activeDoc.testingTip}</p>
            </article>
          ) : <div className={shared.empty}><p>No setup guides match your search.</p></div>}
        </div>
      </main>
    </div>
  );
}
