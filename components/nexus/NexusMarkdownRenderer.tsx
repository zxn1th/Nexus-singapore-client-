"use client";

import React, { useState } from "react";
import { Check, Copy, Play, Save, Globe, FileCode } from "lucide-react";

interface NexusMarkdownRendererProps {
  content: string;
  workspaceId: string;
  runId: string;
  onRunInTerminal?: (command: string) => void;
  onSaveToFile?: (filename: string, code: string) => void;
  onViewInPreview?: () => void;
}

interface ParsedBlock {
  type: "heading" | "code" | "table" | "list" | "quote" | "hr" | "paragraph";
  level?: number;
  lang?: string;
  filename?: string;
  code?: string;
  headers?: string[];
  rows?: string[][];
  items?: string[];
  ordered?: boolean;
  text?: string;
}

export default function NexusMarkdownRenderer({
  content,
  workspaceId,
  runId,
  onRunInTerminal,
  onSaveToFile,
  onViewInPreview,
}: NexusMarkdownRendererProps) {
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [savedIndex, setSavedIndex] = useState<number | null>(null);
  const [savingIndex, setSavingIndex] = useState<number | null>(null);
  const [saveError, setSaveError] = useState<{ index: number; message: string } | null>(null);

  const handleCopyCode = (code: string, index: number) => {
    navigator.clipboard.writeText(code);
    setCopiedIndex(index);
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  const handleSaveCode = async (filename: string, code: string, index: number) => {
    if (savingIndex !== null) return false;
    setSavingIndex(index);
    setSavedIndex(null);
    setSaveError(null);
    try {
      const response = await fetch(`/api/workspaces/${workspaceId}/execution-lab/files`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          runId,
          path: filename,
          content: code,
        }),
      });
      const body = await response.json().catch(() => null) as { success?: unknown; error?: unknown } | null;
      if (!response.ok || body?.success !== true) {
        setSaveError({ index, message: typeof body?.error === "string" && body.error ? body.error : "The file write was not confirmed. Try again." });
        return false;
      }
    } catch {
      setSaveError({ index, message: "The file write was not confirmed. Check your connection and try again." });
      return false;
    } finally {
      setSavingIndex(null);
    }
    setSavedIndex(index);
    setTimeout(() => setSavedIndex(current => current === index ? null : current), 2500);
    onSaveToFile?.(filename, code);
    return true;
  };

  // Helper to render inline markdown: **bold**, *italic*, `code`, [link](url)
  const renderInline = (raw: string): React.ReactNode[] => {
    const parts: React.ReactNode[] = [];
    let remaining = raw;
    let key = 0;

    while (remaining.length > 0) {
      // Inline code: `code`
      const codeMatch = remaining.match(/^`([^`]+)`/);
      if (codeMatch) {
        parts.push(
          <code key={key++} className="inline-code">
            {codeMatch[1]}
          </code>
        );
        remaining = remaining.slice(codeMatch[0].length);
        continue;
      }

      // Bold: **text** or __text__
      const boldMatch = remaining.match(/^(\*\*|__)(.*?)\1/);
      if (boldMatch) {
        parts.push(
          <strong key={key++}>
            {boldMatch[2]}
          </strong>
        );
        remaining = remaining.slice(boldMatch[0].length);
        continue;
      }

      // Italic: *text* or _text_
      const italicMatch = remaining.match(/^(\*|_)(.*?)\1/);
      if (italicMatch && !italicMatch[2].includes("\n")) {
        parts.push(
          <em key={key++}>
            {italicMatch[2]}
          </em>
        );
        remaining = remaining.slice(italicMatch[0].length);
        continue;
      }

      // Markdown links: [text](url)
      const linkMatch = remaining.match(/^\[([^\]]+)\]\(([^)]+)\)/);
      if (linkMatch) {
        parts.push(
          <a
            key={key++}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: "#00E5FF", textDecoration: "underline" }}
          >
            {linkMatch[1]}
          </a>
        );
        remaining = remaining.slice(linkMatch[0].length);
        continue;
      }

      // Plain text up to the next special char
      const nextSpecial = remaining.search(/[`*_[\]]/);
      if (nextSpecial === -1) {
        parts.push(remaining);
        break;
      } else if (nextSpecial === 0) {
        parts.push(remaining[0]);
        remaining = remaining.slice(1);
      } else {
        parts.push(remaining.slice(0, nextSpecial));
        remaining = remaining.slice(nextSpecial);
      }
    }

    return parts;
  };

  // Parse markdown content into structured blocks
  const parseBlocks = (text: string): ParsedBlock[] => {
    const blocks: ParsedBlock[] = [];
    const lines = text.replace(/\r\n/g, "\n").split("\n");
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      // 1. Fenced Code Block: ```lang
      if (line.trim().startsWith("```")) {
        const langMatch = line.trim().match(/^```([a-zA-Z0-9_-]*)/);
        const lang = langMatch ? langMatch[1].toLowerCase() : "";
        const codeLines: string[] = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith("```")) {
          codeLines.push(lines[i]);
          i++;
        }
        i++; // skip closing ```
        const code = codeLines.join("\n");

        // Infer filename
        let filename = "script.txt";
        if (lang === "python" || lang === "py") filename = "calculator.py";
        else if (lang === "html") filename = "index.html";
        else if (lang === "javascript" || lang === "js") filename = "index.js";
        else if (lang === "typescript" || lang === "ts") filename = "app.ts";
        else if (lang === "css") filename = "style.css";
        else if (lang === "json") filename = "data.json";

        // Check if previous lines mentioned "Save as `filename`"
        const prevText = blocks[blocks.length - 1]?.text || "";
        const saveAsMatch = prevText.match(/Save as `?([a-zA-Z0-9_.-]+)`?/i);
        if (saveAsMatch) {
          filename = saveAsMatch[1];
        }

        blocks.push({ type: "code", lang: lang || "code", filename, code });
        continue;
      }

      // 2. Markdown Table: line starting and ending with |
      if (line.trim().startsWith("|") && line.trim().endsWith("|")) {
        const tableLines: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith("|") && lines[i].trim().endsWith("|")) {
          tableLines.push(lines[i].trim());
          i++;
        }

        if (tableLines.length >= 2) {
          const parseRow = (r: string) =>
            r
              .slice(1, -1)
              .split("|")
              .map((cell) => cell.trim());

          const headers = parseRow(tableLines[0]);
          // Check if row 1 is a separator: |---|---|
          const isSeparator = /^\|?(\s*:?-+:?\s*\|?)+$/.test(tableLines[1]);
          const dataRows = (isSeparator ? tableLines.slice(2) : tableLines.slice(1)).map(parseRow);

          blocks.push({ type: "table", headers, rows: dataRows });
          continue;
        }
      }

      // 3. Headings: #, ##, ###, ####
      if (/^#{1,4}\s+/.test(line)) {
        const match = line.match(/^(#{1,4})\s+(.*)$/);
        if (match) {
          blocks.push({
            type: "heading",
            level: match[1].length,
            text: match[2].trim(),
          });
          i++;
          continue;
        }
      }

      // 4. Horizontal Rule: --- or ***
      if (/^(\*\*\*|---|___)\s*$/.test(line.trim())) {
        blocks.push({ type: "hr" });
        i++;
        continue;
      }

      // 5. Blockquote: > text
      if (line.trim().startsWith(">")) {
        const quoteLines: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith(">")) {
          quoteLines.push(lines[i].trim().replace(/^>\s*/, ""));
          i++;
        }
        blocks.push({ type: "quote", text: quoteLines.join("\n") });
        continue;
      }

      // 6. Unordered Lists: - item or * item
      if (/^[-*]\s+/.test(line.trim())) {
        const items: string[] = [];
        while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^[-*]\s+/, ""));
          i++;
        }
        blocks.push({ type: "list", items, ordered: false });
        continue;
      }

      // 7. Ordered Lists: 1. item
      if (/^\d+\.\s+/.test(line.trim())) {
        const items: string[] = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
          i++;
        }
        blocks.push({ type: "list", items, ordered: true });
        continue;
      }

      // 8. Regular Paragraphs
      if (line.trim().length > 0) {
        const pLines: string[] = [];
        while (
          i < lines.length &&
          lines[i].trim().length > 0 &&
          !lines[i].trim().startsWith("```") &&
          !lines[i].trim().startsWith("|") &&
          !/^#{1,4}\s+/.test(lines[i]) &&
          !/^[-*]\s+/.test(lines[i].trim()) &&
          !/^\d+\.\s+/.test(lines[i].trim()) &&
          !lines[i].trim().startsWith(">")
        ) {
          pLines.push(lines[i]);
          i++;
        }
        blocks.push({ type: "paragraph", text: pLines.join("\n") });
        continue;
      }

      i++;
    }

    return blocks;
  };

  const blocks = parseBlocks(content);

  return (
    <div className="markdown-prose">
      {blocks.map((block, idx) => {
        if (block.type === "heading") {
          const lvl = block.level || 2;
          if (lvl === 1) return <h1 key={idx}>{renderInline(block.text || "")}</h1>;
          if (lvl === 2) return <h2 key={idx}>{renderInline(block.text || "")}</h2>;
          if (lvl === 3) return <h3 key={idx}>{renderInline(block.text || "")}</h3>;
          return <h4 key={idx}>{renderInline(block.text || "")}</h4>;
        }

        if (block.type === "code") {
          const lang = block.lang || "code";
          const filename = block.filename || "file.txt";
          const code = block.code || "";
          const isCopied = copiedIndex === idx;
          const isSaved = savedIndex === idx;

          // Default run command based on file/lang
          let runCommand = "";
          if (lang === "python" || lang === "py" || filename.endsWith(".py")) {
            runCommand = `python ${filename}`;
          } else if (lang === "javascript" || lang === "js" || filename.endsWith(".js")) {
            runCommand = `node ${filename}`;
          } else if (lang === "html" || filename.endsWith(".html")) {
            runCommand = `static-http-server`;
          }

          return (
            <div key={idx} className="markdown-code-card">
              <div className="code-card-header">
                <div className="code-lang-tag">
                  <FileCode size={13} />
                  <span>{lang}</span>
                  <span style={{ color: "#64748b", fontWeight: 400 }}>· {filename}</span>
                </div>
                <div className="code-actions-group">
                  <button
                    className="code-action-btn"
                    onClick={() => handleCopyCode(code, idx)}
                    title="Copy code to clipboard"
                  >
                    {isCopied ? <Check size={12} style={{ color: "#69F0AE" }} /> : <Copy size={12} />}
                    <span>{isCopied ? "Copied" : "Copy"}</span>
                  </button>

                  <button
                    className="code-action-btn"
                    disabled={savingIndex !== null}
                    onClick={() => handleSaveCode(filename, code, idx)}
                    title={`Save code into workspace as ${filename}`}
                  >
                    {isSaved ? <Check size={12} style={{ color: "#69F0AE" }} /> : <Save size={12} />}
                    <span>{savingIndex === idx ? "Saving…" : isSaved ? "Saved" : "Save to Files"}</span>
                  </button>

                  {runCommand && onRunInTerminal && (
                    <button
                      className="code-action-btn primary"
                      disabled={savingIndex !== null}
                      onClick={async () => {
                        if (!(await handleSaveCode(filename, code, idx))) return;
                        onRunInTerminal(runCommand);
                      }}
                      title={`Save and run '${runCommand}' in Terminal`}
                    >
                      <Play size={12} />
                      <span>Run in Terminal</span>
                    </button>
                  )}

                  {(lang === "html" || filename.endsWith(".html")) && onViewInPreview && (
                    <button
                      className="code-action-btn primary"
                      disabled={savingIndex !== null}
                      onClick={async () => {
                        if (!(await handleSaveCode(filename, code, idx))) return;
                        onViewInPreview();
                      }}
                      title="Save and view in Live Preview"
                    >
                      <Globe size={12} />
                      <span>Live Preview</span>
                    </button>
                  )}
                </div>
              </div>
              {saveError?.index === idx && (
                <div role="alert" style={{ color: "#ff9aaf", padding: "8px 12px" }}>
                  Couldn’t save {filename}. {saveError.message}
                </div>
              )}
              <pre className="code-card-pre">
                <code>{code}</code>
              </pre>
            </div>
          );
        }

        if (block.type === "table") {
          return (
            <div key={idx} className="markdown-table-wrap">
              <table className="markdown-table">
                {block.headers && block.headers.length > 0 && (
                  <thead>
                    <tr>
                      {block.headers.map((h, i) => (
                        <th key={i}>{renderInline(h)}</th>
                      ))}
                    </tr>
                  </thead>
                )}
                <tbody>
                  {block.rows?.map((row, rIdx) => (
                    <tr key={rIdx}>
                      {row.map((cell, cIdx) => (
                        <td key={cIdx}>{renderInline(cell)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        if (block.type === "list") {
          if (block.ordered) {
            return (
              <ol key={idx}>
                {block.items?.map((item, iIdx) => (
                  <li key={iIdx}>{renderInline(item)}</li>
                ))}
              </ol>
            );
          }
          return (
            <ul key={idx}>
              {block.items?.map((item, iIdx) => (
                <li key={iIdx}>{renderInline(item)}</li>
              ))}
            </ul>
          );
        }

        if (block.type === "quote") {
          return <blockquote key={idx}>{renderInline(block.text || "")}</blockquote>;
        }

        if (block.type === "hr") {
          return <hr key={idx} />;
        }

        return (
          <p key={idx} style={{ whiteSpace: "pre-line" }}>
            {renderInline(block.text || "")}
          </p>
        );
      })}
    </div>
  );
}
