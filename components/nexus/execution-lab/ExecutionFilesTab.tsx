"use client";

import { startPageRequest } from "@/components/nexus/start-page-request";

import { errorMessage } from "@/lib/error-message";
import React, { useState, useEffect, useEffectEvent } from "react";
import {
  File,
  FileCode,
  FileText,
  FileSpreadsheet,
  Download,
  Trash2,
  RefreshCw,
  Plus,
  Check,
  Copy,
  FolderOpen,
  X,
} from "lucide-react";
import type { WorkspaceFileInfo } from "@/lib/nexus/execution-lab/types";

interface ExecutionFilesTabProps {
  workspaceId: string;
  runId: string;
  onSelectFileToRun?: (filePath: string) => void;
}

export default function ExecutionFilesTab({
  workspaceId,
  runId,
  onSelectFileToRun,
}: ExecutionFilesTabProps) {
  const [files, setFiles] = useState<WorkspaceFileInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState<string>("");
  const [contentLoading, setContentLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newFilePath, setNewFilePath] = useState("");
  const [newFileContent, setNewFileContent] = useState("");
  const [statusMessage, setStatusMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [copied, setCopied] = useState(false);

  const fetchFiles = async (signal?: AbortSignal) => {
    if (!signal) setLoading(true);
    try {
      const res = await fetch(`/api/workspaces/${workspaceId}/execution-lab/files?runId=${runId}`, { signal });
      if (!res.ok) throw new Error("Failed to load workspace files");
      const data: { files?: WorkspaceFileInfo[] } = await res.json();
      if (signal?.aborted) return;
      const loadedFiles: WorkspaceFileInfo[] = data.files || [];
      setFiles(loadedFiles);
      if (loadedFiles.length > 0) {
        if (!selectedFile || !loadedFiles.some((f) => f.path === selectedFile)) {
          loadFileContent(loadedFiles[0].path);
        }
      } else {
        setSelectedFile(null);
        setFileContent("");
      }
    } catch (e) {
      if (!signal?.aborted) setStatusMessage({ text: errorMessage(e, "Failed to list files"), error: true });
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  };

  const loadFileContent = async (path: string) => {
    setSelectedFile(path);
    setContentLoading(true);
    try {
      const res = await fetch(
        `/api/workspaces/${workspaceId}/execution-lab/files/content?runId=${runId}&path=${encodeURIComponent(
          path
        )}`
      );
      if (!res.ok) throw new Error("Failed to fetch file content");
      const data: { content?: string } = await res.json();
      setFileContent(data.content || "");
    } catch (e) {
      setFileContent(`[Error reading file: ${errorMessage(e)}]`);
    } finally {
      setContentLoading(false);
    }
  };

  const fetchInitialFiles = useEffectEvent(fetchFiles);
  useEffect(() => {
    return startPageRequest(signal => void fetchInitialFiles(signal));
  }, [workspaceId, runId]);

  const handleExportZip = async () => {
    setIsExporting(true);
    try {
      const url = `/api/workspaces/${workspaceId}/execution-lab/export?runId=${runId}`;
      const a = document.createElement("a");
      a.href = url;
      a.download = `nexus_project_${runId.slice(0, 8)}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setStatusMessage({ text: "ZIP archive exported successfully!" });
    } catch (e) {
      setStatusMessage({ text: "Export failed: " + errorMessage(e), error: true });
    } finally {
      setIsExporting(false);
      setTimeout(() => setStatusMessage(null), 3000);
    }
  };

  const handleDeleteFile = async (path: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm(`Delete ${path}? This action is permanent.`)) return;

    try {
      const res = await fetch(
        `/api/workspaces/${workspaceId}/execution-lab/files?runId=${runId}&path=${encodeURIComponent(path)}`,
        { method: "DELETE" }
      );
      if (!res.ok) throw new Error("Failed to delete file");
      setStatusMessage({ text: `Deleted ${path}` });
      if (selectedFile === path) {
        setSelectedFile(null);
        setFileContent("");
      }
      fetchFiles();
    } catch (e) {
      setStatusMessage({ text: errorMessage(e), error: true });
    }
  };

  const handleCreateFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFilePath.trim()) return;

    try {
      const res = await fetch(`/api/workspaces/${workspaceId}/execution-lab/files`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          runId,
          path: newFilePath.trim(),
          content: newFileContent,
        }),
      });
      if (!res.ok) {
        const d: { error?: string } = await res.json();
        throw new Error(d.error || "Failed to create file");
      }
      setShowCreateModal(false);
      const createdPath = newFilePath.trim();
      setNewFilePath("");
      setNewFileContent("");
      setStatusMessage({ text: `Created ${createdPath}` });
      await fetchFiles();
      loadFileContent(createdPath);
    } catch (e) {
      setStatusMessage({ text: errorMessage(e), error: true });
    }
  };

  const handleCopyContent = () => {
    if (!fileContent) return;
    navigator.clipboard.writeText(fileContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadSingleFile = () => {
    if (!selectedFile || !fileContent) return;
    const blob = new Blob([fileContent], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = selectedFile.split("/").pop() || "file.txt";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const getFileIcon = (name: string) => {
    if (
      name.endsWith(".js") ||
      name.endsWith(".ts") ||
      name.endsWith(".py") ||
      name.endsWith(".html") ||
      name.endsWith(".json")
    ) {
      return <FileCode size={13} style={{ color: "#00E5FF" }} />;
    }
    if (name.endsWith(".md") || name.endsWith(".txt")) {
      return <FileText size={13} style={{ color: "#a594fd" }} />;
    }
    if (name.endsWith(".csv")) {
      return <FileSpreadsheet size={13} style={{ color: "#69F0AE" }} />;
    }
    return <File size={13} style={{ color: "#94a3b8" }} />;
  };

  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(1)} KB`;
  };

  return (
    <div className="lab-files-container">
      {/* File Tree Sidebar */}
      <div className="lab-files-sidebar">
        {statusMessage && <p role={statusMessage.error ? "alert" : "status"}>{statusMessage.text}</p>}
        <div className="lab-files-sidebar-head">
          <div className="lab-files-sidebar-title">
            <FolderOpen size={14} style={{ color: "#00E5FF" }} />
            <span>Workspace Files</span>
            <span style={{ fontSize: "10px", color: "#64748b" }}>({files.length})</span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <button
              onClick={() => setShowCreateModal(true)}
              className="lab-terminal-btn"
              style={{ padding: "3px 6px" }}
              title="Create new file"
            >
              <Plus size={12} />
            </button>
            <button
              onClick={() => void fetchFiles()}
              className="lab-terminal-btn"
              style={{ padding: "3px 6px" }}
              title="Refresh workspace files"
            >
              <RefreshCw size={11} className={loading ? "animate-spin" : ""} />
            </button>
          </div>
        </div>

        {/* Files List */}
        <div className="lab-files-list">
          {files.length === 0 && !loading && (
            <div style={{ padding: "20px 14px", textAlign: "center", color: "#64748b", fontSize: "11.5px" }}>
              <p style={{ margin: "0 0 10px" }}>Workspace is empty.</p>
              <button
                onClick={() => {
                  setNewFilePath("calculator.py");
                  setNewFileContent("# Python Calculator Script\nprint('Calculator loaded')\n");
                  setShowCreateModal(true);
                }}
                className="lab-chip-btn"
                style={{ width: "100%", justifyContent: "center" }}
              >
                <Plus size={11} />
                <span>Create calculator.py</span>
              </button>
            </div>
          )}

          {files.map((file) => {
            const isSelected = selectedFile === file.path;
            return (
              <div
                key={file.path}
                onClick={() => loadFileContent(file.path)}
                className={`lab-file-row ${isSelected ? "is-active" : ""}`}
                title={file.path}
              >
                <div className="lab-file-main">
                  {getFileIcon(file.name)}
                  <span className="lab-file-label">{file.name}</span>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ fontSize: "10px", color: "#64748b" }}>
                    {formatBytes(file.sizeBytes)}
                  </span>
                  <button
                    onClick={(e) => handleDeleteFile(file.path, e)}
                    className="lab-file-del-btn"
                    title={`Delete ${file.name}`}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Export ZIP Action Bar */}
        <div
          style={{
            padding: "8px 12px",
            borderTop: "1px solid rgba(255, 255, 255, 0.06)",
            background: "rgba(0, 0, 0, 0.2)",
          }}
        >
          <button
            onClick={handleExportZip}
            disabled={isExporting || files.length === 0}
            className="lab-terminal-btn"
            style={{ width: "100%", justifyContent: "center", fontSize: "11px" }}
            title="Download entire workspace as a verified ZIP package"
          >
            {isExporting ? (
              <RefreshCw size={11} style={{ animation: "spin 1s linear infinite" }} />
            ) : (
              <Download size={11} style={{ color: "#69F0AE" }} />
            )}
            <span>Export Project ZIP</span>
          </button>
        </div>
      </div>

      {/* File Content Preview / Inspector */}
      <div className="lab-files-viewer">
        {selectedFile ? (
          <>
            <div className="lab-files-viewer-head">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                {getFileIcon(selectedFile)}
                <strong style={{ fontSize: "12px", color: "#ffffff", fontFamily: "monospace" }}>
                  {selectedFile}
                </strong>
                <span style={{ fontSize: "10px", color: "#64748b" }}>
                  {fileContent.split("\n").length} lines
                </span>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                {onSelectFileToRun && (selectedFile.endsWith(".py") || selectedFile.endsWith(".js")) && (
                  <button
                    onClick={() => onSelectFileToRun(selectedFile)}
                    className="lab-terminal-btn"
                    style={{ color: "#00E5FF", borderColor: "rgba(0, 229, 255, 0.3)" }}
                    title={`Run ${selectedFile} in sandbox terminal`}
                  >
                    <span>Run in Terminal</span>
                  </button>
                )}

                <button
                  onClick={handleCopyContent}
                  className="lab-terminal-btn"
                  title="Copy file content to clipboard"
                >
                  {copied ? <Check size={11} style={{ color: "#69F0AE" }} /> : <Copy size={11} />}
                  <span>{copied ? "Copied" : "Copy"}</span>
                </button>

                <button
                  onClick={handleDownloadSingleFile}
                  className="lab-terminal-btn"
                  title="Download this file"
                >
                  <Download size={11} />
                  <span>Download</span>
                </button>
              </div>
            </div>

            <pre className="lab-files-code-scroll">
              <code>{contentLoading ? "Loading file content..." : fileContent}</code>
            </pre>
          </>
        ) : (
          <div className="lab-files-empty-viewer">
            <FolderOpen size={36} style={{ color: "#334155", marginBottom: "14px" }} />
            <h3 style={{ fontSize: "15px", color: "#94a3b8", fontWeight: 500, margin: "0 0 6px" }}>
              Select a workspace file
            </h3>
            <p style={{ fontSize: "12px", maxWidth: "340px", lineHeight: 1.6, margin: 0 }}>
              Click any file on the left sidebar to inspect, review, or copy its code.
            </p>
          </div>
        )}
      </div>

      {/* Create File Modal */}
      {showCreateModal && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.75)",
            backdropFilter: "blur(6px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
          }}
        >
          <div
            style={{
              background: "#0d0e17",
              border: "1px solid rgba(0, 229, 255, 0.3)",
              borderRadius: "10px",
              width: "480px",
              padding: "20px 22px",
              boxShadow: "0 20px 60px rgba(0, 0, 0, 0.8)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "16px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 7, color: "#fff", fontWeight: 600 }}>
                <Plus size={15} style={{ color: "#00E5FF" }} />
                <span>Create New Workspace File</span>
              </div>
              <button
                onClick={() => setShowCreateModal(false)}
                style={{ color: "#94a3b8", background: "none", border: "none", cursor: "pointer" }}
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleCreateFile} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div>
                <label style={{ display: "block", fontSize: "11px", color: "#94a3b8", marginBottom: "4px" }}>
                  File Path / Name (e.g. calculator.py, index.html)
                </label>
                <input
                  type="text"
                  value={newFilePath}
                  onChange={(e) => setNewFilePath(e.target.value)}
                  placeholder="calculator.py"
                  required
                  autoFocus
                  style={{
                    width: "100%",
                    padding: "8px 10px",
                    background: "rgba(0, 0, 0, 0.4)",
                    border: "1px solid rgba(255, 255, 255, 0.12)",
                    borderRadius: "6px",
                    color: "#fff",
                    fontFamily: "monospace",
                    fontSize: "12px",
                    boxSizing: "border-box",
                  }}
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: "11px", color: "#94a3b8", marginBottom: "4px" }}>
                  Initial Content (Optional)
                </label>
                <textarea
                  value={newFileContent}
                  onChange={(e) => setNewFileContent(e.target.value)}
                  placeholder="Paste or write initial code here..."
                  rows={8}
                  style={{
                    width: "100%",
                    padding: "8px 10px",
                    background: "rgba(0, 0, 0, 0.4)",
                    border: "1px solid rgba(255, 255, 255, 0.12)",
                    borderRadius: "6px",
                    color: "#fff",
                    fontFamily: "monospace",
                    fontSize: "11.5px",
                    boxSizing: "border-box",
                    resize: "vertical",
                  }}
                />
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "8px" }}>
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="lab-terminal-btn"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!newFilePath.trim()}
                  className="lab-terminal-run-submit"
                  style={{ padding: "6px 16px" }}
                >
                  <span>Create File</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
