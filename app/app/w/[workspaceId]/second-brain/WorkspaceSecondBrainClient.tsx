"use client";

import Link from "next/link";
import { errorMessage } from "@/lib/error-message";
import { useState, useMemo, useRef } from "react";
import {
  Brain,
  Database,
  Film,
  FileCode,
  FileSpreadsheet,
  FileText,
  Globe,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  UploadCloud,
} from "lucide-react";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import type { KnowledgeDocument, KnowledgeChunk, SecondBrainSearchResult, SupportedFileFormat } from "@/lib/nexus/second-brain/types";
import WorkspaceSubpageHeader from "@/components/nexus/WorkspaceSubpageHeader";
import { NexusButton, NexusDialog, useNexusToast } from "@/components/nexus/ui";
import ReelLibraryPanel from "./ReelLibraryPanel";
import BrainFolderPanel from "./BrainFolderPanel";

const TABS = ["Repository", "Reels", "Deep Retrieval"] as const;
type TabType = (typeof TABS)[number];

export default function WorkspaceSecondBrainClient({
  workspace,
  initialDocuments,
  initialTab,
}: {
  workspace: WorkspaceViewModel;
  initialDocuments: KnowledgeDocument[];
  currentUserId: string;
  initialTab?: string;
}) {
  const { addToast } = useNexusToast();
  // "Open Reels library" on Business Systems opens ?tab=reels.
  const [activeTab, setActiveTab] = useState<TabType>(initialTab === "reels" ? "Reels" : "Repository");
  const [documents, setDocuments] = useState<KnowledgeDocument[]>(initialDocuments);
  const [loading, setLoading] = useState(false);

  // Search & Filter state
  const [searchFilter, setSearchFilter] = useState("");
  const [selectedCollection, setSelectedCollection] = useState<string>("ALL");

  // Upload modal state
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadCollection, setUploadCollection] = useState("Uploaded Documents");
  const [uploadTags, setUploadTags] = useState("");
  const [isUploading, setIsUploading] = useState(false);

  // Note creation modal state
  const [isNoteOpen, setIsNoteOpen] = useState(false);
  const [noteTitle, setNoteTitle] = useState("");
  const [noteContent, setNoteContent] = useState("");
  const [noteCollection, setNoteCollection] = useState("Notes");
  const [noteTags, setNoteTags] = useState("");
  const [isSavingNote, setIsSavingNote] = useState(false);

  // URL Import modal state
  const [isUrlOpen, setIsUrlOpen] = useState(false);
  const [importUrl, setImportUrl] = useState("");
  const [importTitle, setImportTitle] = useState("");
  const [isImportingUrl, setIsImportingUrl] = useState(false);

  // Inspection Drawer
  const [inspectDoc, setInspectDoc] = useState<KnowledgeDocument | null>(null);
  const [inspectChunks, setInspectChunks] = useState<KnowledgeChunk[]>([]);
  const [loadingChunks, setLoadingChunks] = useState(false);

  // Deep Retrieval Explorer State
  const [retrievalQuery, setRetrievalQuery] = useState("");
  const [retrievalResults, setRetrievalResults] = useState<SecondBrainSearchResult[]>([]);
  const [searchedFor, setSearchedFor] = useState("");
  const inspection = useRef(0);
  const refresh = useRef(0);
  const [isRetrieving, setIsRetrieving] = useState(false);

  // Refresh documents list
  const refreshDocuments = async () => {
    const revision = ++refresh.current;
    setLoading(true);
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/second-brain`);
      if (!res.ok) throw Error();
      const data = await res.json() as { documents?: KnowledgeDocument[] };
      if (!Array.isArray(data.documents)) throw Error();
      if (refresh.current === revision) setDocuments(data.documents);
    } catch {
      if (refresh.current === revision) addToast({ type: "error", title: "Couldn’t reload documents. Try Refresh." });
    } finally {
      if (refresh.current === revision) setLoading(false);
    }
  };

  // Upload handler
  const handleFileUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile) {
      addToast({ type: "error", title: "Please select a file to upload" });
      return;
    }

    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", uploadFile);
      formData.append("collection", uploadCollection || "Uploaded Documents");
      formData.append("tags", uploadTags);

      const res = await fetch(`/api/workspaces/${workspace.id}/second-brain/upload`, {
        method: "POST",
        body: formData,
      });

      const data: { document?: KnowledgeDocument; error?: string } = await res.json();
      if (!res.ok || data.document?.status !== "INDEXED") {
        throw new Error(data.error || "Upload failed");
      }

      addToast({
        type: "success",
        title: "Document indexed",
        message: `${uploadFile.name} has ${data.document.chunkCount} searchable passages.`,
      });

      setUploadFile(null);
      setUploadTags("");
      setIsUploadOpen(false);
      await refreshDocuments();
    } catch (err) {
      addToast({ type: "error", title: "Upload Failed", message: errorMessage(err) });
    } finally {
      setIsUploading(false);
    }
  };

  // Quick note creation handler
  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() || !noteContent.trim()) {
      addToast({ type: "error", title: "Title and content are required" });
      return;
    }

    setIsSavingNote(true);
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/second-brain`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: noteTitle.trim(),
          content: noteContent.trim(),
          sourceType: "TEXT_NOTE",
          collection: noteCollection || "Notes",
          tags: noteTags.split(",").map(t => t.trim()).filter(Boolean),
        }),
      });

      const data: { document?: KnowledgeDocument; error?: string } = await res.json();
      if (!res.ok || data.document?.status !== "INDEXED") throw new Error(data.error || "Failed to create note");

      addToast({
        type: "success",
        title: "Note saved",
        message: `"${data.document.title}" saved to your Second Brain.`,
      });

      setNoteTitle("");
      setNoteContent("");
      setIsNoteOpen(false);
      await refreshDocuments();
    } catch (err) {
      addToast({ type: "error", title: "Note Failed", message: errorMessage(err) });
    } finally {
      setIsSavingNote(false);
    }
  };

  // URL import handler
  const handleImportUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importUrl.trim()) {
      addToast({ type: "error", title: "Please provide a valid URL" });
      return;
    }

    setIsImportingUrl(true);
    try {
      const generatedTitle = importTitle.trim() || `Web Import: ${new URL(importUrl.trim()).hostname}`;
      const res = await fetch(`/api/workspaces/${workspace.id}/second-brain`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: generatedTitle,
          sourceType: "URL_IMPORT",
          collection: "Web Resources",
          tags: ["web-import", "url", new URL(importUrl.trim()).hostname],
          sourceUrl: importUrl.trim(),
        }),
      });

      const data: { document?: KnowledgeDocument; error?: string } = await res.json();
      if (!res.ok || data.document?.status !== "INDEXED") throw new Error(data.error || "Failed to import URL");

      addToast({
        type: "success",
        title: "URL Imported & Indexed",
        message: `${data.document.title} is searchable in Second Brain.`,
      });

      setImportUrl("");
      setImportTitle("");
      setIsUrlOpen(false);
      await refreshDocuments();
    } catch (err) {
      addToast({ type: "error", title: "Import Failed", message: errorMessage(err) });
    } finally {
      setIsImportingUrl(false);
    }
  };

  // Delete document
  const handleDeleteDoc = async (docId: string, title: string) => {
    if (!confirm(`Are you sure you want to remove "${title}" and all its indexed chunks?`)) return;

    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/second-brain/${docId}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Delete failed");

      addToast({ type: "success", title: "Document removed", message: `Removed "${title}" from Second Brain.` });
      ++refresh.current;
      setLoading(false);
      setRetrievalResults([]);
      setSearchedFor("");
      setSelectedCollection("ALL");
      setDocuments(docs => docs.filter(d => d.id !== docId));
      if (inspectDoc?.id === docId) {
        setInspectDoc(null);
        setInspectChunks([]);
      }
    } catch (err) {
      addToast({ type: "error", title: "Failed to delete document", message: errorMessage(err) });
    }
  };

  // Inspect chunks
  const handleInspect = async (doc: KnowledgeDocument) => {
    const request = ++inspection.current;
    setInspectDoc(doc);
    setInspectChunks([]);
    setLoadingChunks(true);
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/second-brain/${doc.id}`);
      if (!res.ok) throw Error();
      const data: { chunks?: KnowledgeChunk[] } = await res.json();
      if (request === inspection.current) setInspectChunks(data.chunks ?? []);
    } catch {
      if (request === inspection.current) {
        setInspectDoc(null);
        addToast({ type: "error", title: "Couldn’t open this document. Try refreshing the list." });
      }
    } finally {
      if (request === inspection.current) setLoadingChunks(false);
    }
  };

  // Deep Search
  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!retrievalQuery.trim() || isRetrieving) return;
    setSearchedFor("");
    setRetrievalResults([]);

    setIsRetrieving(true);
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/second-brain/search`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: retrievalQuery.trim(), limit: 8 }),
      });

      const data: { results?: SecondBrainSearchResult[]; evidenceSummary?: string; error?: string } = await res.json();
      if (!res.ok) throw new Error(data.error || "Search failed");

      setRetrievalResults(data.results || []);
      setSearchedFor(retrievalQuery.trim());
    } catch (err) {
      addToast({ type: "error", title: "Search Error", message: errorMessage(err) });
    } finally {
      setIsRetrieving(false);
    }
  };

  // Collections list
  const collections = useMemo(() => {
    const set = new Set<string>();
    documents.forEach(d => {
      if (d.collection) set.add(d.collection);
    });
    return Array.from(set);
  }, [documents]);

  // Filtered documents
  const filteredDocuments = useMemo(() => {
    return documents.filter(d => {
      const matchesSearch =
        searchFilter === "" ||
        d.title.toLowerCase().includes(searchFilter.toLowerCase()) ||
        d.tags.some(t => t.toLowerCase().includes(searchFilter.toLowerCase())) ||
        d.fileFormat.toLowerCase().includes(searchFilter.toLowerCase());

      const matchesCollection =
        selectedCollection === "ALL" || d.collection === selectedCollection;

      return matchesSearch && matchesCollection;
    });
  }, [documents, searchFilter, selectedCollection]);

  // Calculate totals
  const totalChunks = documents.reduce((acc, d) => acc + (d.chunkCount || 0), 0);
  const totalBytes = documents.reduce((acc, d) => acc + (d.fileSizeBytes || 0), 0);

  const getFormatIcon = (format: SupportedFileFormat) => {
    switch (format) {
      case "pdf":
        return <FileText size={16} style={{ color: "#ff5252" }} />;
      case "docx":
        return <FileText size={16} style={{ color: "#29b6f6" }} />;
      case "xlsx":
      case "csv":
        return <FileSpreadsheet size={16} style={{ color: "#69f0ae" }} />;
      case "pptx":
        return <FileText size={16} style={{ color: "#ff9100" }} />;
      case "html":
        return <FileCode size={16} style={{ color: "#e040fb" }} />;
      case "md":
      case "txt":
      default:
        return <FileText size={16} style={{ color: "#00e5ff" }} />;
    }
  };

  return (
    <div className="workspace-subpage-layout">
      {/* Universal Top Subpage Header */}
      <WorkspaceSubpageHeader workspace={workspace} activeTab="second-brain" />

      {/* Main Container */}
      <main className="subpage-content brain-content">
        <div className="brain-header">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "16px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
              <div
                style={{
                  width: "44px",
                  height: "44px",
                  borderRadius: "12px",
                  background: "radial-gradient(circle, rgba(121, 226, 205, 0.25) 0%, rgba(13, 17, 28, 0.9) 100%)",
                  border: "1.5px solid rgba(121, 226, 205, 0.5)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  boxShadow: "0 0 20px rgba(121, 226, 205, 0.3)",
                }}
              >
                <Brain size={24} style={{ color: "var(--energy)" }} />
              </div>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                  <h1 style={{ fontSize: "20px", fontWeight: 700, margin: 0, letterSpacing: "-0.01em", color: "#FFFFFF" }}>
                    Second Brain
                  </h1>
                </div>
                <p style={{ fontSize: "12px", color: "rgba(255, 255, 255, 0.65)", margin: "4px 0 0" }}>
                  Save documents, notes and public pages. Search their contents and check each source.
                  {workspace.type === "BUSINESS" && ["OWNER", "ADMIN"].includes(workspace.role) &&
                    <> <Link style={{ color: "var(--energy)" }} href={"/app/w/" + workspace.id + "/customers"}>Search customer history and decisions</Link></>}
                </p>
              </div>
            </div>

            {/* Document actions */}
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              <NexusButton
                variant="primary"
                size="sm"
                onClick={() => setIsUploadOpen(true)}
              >
                <UploadCloud size={14} />
                <span>Upload Document</span>
              </NexusButton>

              <NexusButton
                variant="secondary"
                size="sm"
                onClick={() => setIsNoteOpen(true)}
              >
                <Plus size={14} />
                <span>Add Note</span>
              </NexusButton>

              <NexusButton
                variant="secondary"
                size="sm"
                onClick={() => setIsUrlOpen(true)}
              >
                <Globe size={14} />
                <span>Import URL</span>
              </NexusButton>

            </div>
          </div>

          {/* Metrics HUD Row */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
              gap: "12px",
              paddingTop: "12px",
              borderTop: "1px solid rgba(255, 255, 255, 0.08)",
            }}
          >
            <div style={{ background: "rgba(10, 14, 24, 0.5)", border: "1px solid rgba(255, 255, 255, 0.06)", borderRadius: "8px", padding: "10px 14px" }}>
              <div style={{ fontSize: "10px", color: "rgba(255, 255, 255, 0.5)", textTransform: "uppercase", letterSpacing: "0.05em" }}>Documents</div>
              <div style={{ fontSize: "18px", fontWeight: 700, color: "var(--energy)", marginTop: "2px" }}>{documents.length}</div>
            </div>

            <div style={{ background: "rgba(10, 14, 24, 0.5)", border: "1px solid rgba(255, 255, 255, 0.06)", borderRadius: "8px", padding: "10px 14px" }}>
              <div style={{ fontSize: "10px", color: "rgba(255, 255, 255, 0.5)", textTransform: "uppercase", letterSpacing: "0.05em" }}>Passages</div>
              <div style={{ fontSize: "18px", fontWeight: 700, color: "var(--energy-bright)", marginTop: "2px" }}>{totalChunks}</div>
            </div>

            <div style={{ background: "rgba(10, 14, 24, 0.5)", border: "1px solid rgba(255, 255, 255, 0.06)", borderRadius: "8px", padding: "10px 14px" }}>
              <div style={{ fontSize: "10px", color: "rgba(255, 255, 255, 0.5)", textTransform: "uppercase", letterSpacing: "0.05em" }}>Storage</div>
              <div style={{ fontSize: "18px", fontWeight: 700, color: "#FFB300", marginTop: "2px" }}>
                {(totalBytes / 1024).toFixed(1)} KB
              </div>
            </div>
          </div>
        </div>

        {/* Tab Selector */}
        <div style={{ display: "flex", gap: "8px", borderBottom: "1px solid rgba(255, 255, 255, 0.08)", paddingBottom: "12px", flexWrap: "wrap" }}>
          {TABS.map(tab => (
            <button
              key={tab}
              aria-pressed={activeTab === tab}
              onClick={() => setActiveTab(tab)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "8px 16px",
                borderRadius: "8px",
                border: activeTab === tab ? "1px solid rgba(121, 226, 205, 0.45)" : "1px solid transparent",
                background: activeTab === tab ? "rgba(121, 226, 205, 0.12)" : "rgba(255, 255, 255, 0.03)",
                color: activeTab === tab ? "var(--energy)" : "rgba(255, 255, 255, 0.65)",
                fontSize: "12px",
                fontWeight: 600,
                cursor: "pointer",
                transition: "all 0.15s ease",
                whiteSpace: "nowrap",
              }}
            >
              {tab === "Repository" && <Database size={14} />}
              {tab === "Reels" && <Film size={14} />}
              {tab === "Deep Retrieval" && <Search size={14} />}
              <span>{tab}</span>
            </button>
          ))}
        </div>

        {activeTab === "Reels" && <ReelLibraryPanel workspaceId={workspace.id} />}

        {/* =========================================================================
            TAB 1: REPOSITORY & DOCUMENT MANAGEMENT
            ========================================================================= */}
        {activeTab === "Repository" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <BrainFolderPanel workspaceId={workspace.id} onSynced={() => void refreshDocuments()} />

            {/* Filter and Search Bar */}
            <div style={{ display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap", justifyContent: "space-between" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "10px", flex: 1, minWidth: "min(100%, 280px)", flexWrap: "wrap" }}>
                <div style={{ position: "relative", width: "100%", maxWidth: "420px" }}>
                  <Search size={14} style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)", color: "rgba(255, 255, 255, 0.4)" }} />
                  <input
                    type="search"
                    aria-label="Filter documents"
                    value={searchFilter}
                    onChange={e => setSearchFilter(e.target.value)}
                    placeholder="Filter documents by title, tags, or format..."
                    style={{
                      width: "100%",
                      padding: "8px 12px 8px 34px",
                      borderRadius: "8px",
                      background: "rgba(255, 255, 255, 0.04)",
                      border: "1px solid rgba(255, 255, 255, 0.1)",
                      color: "#FFFFFF",
                      fontSize: "12px",
                      outline: "none",
                    }}
                  />
                </div>

                <button
                  onClick={() => setSelectedCollection("ALL")}
                  style={{
                    padding: "6px 12px",
                    borderRadius: "6px",
                    fontSize: "11px",
                    fontWeight: 600,
                    border: selectedCollection === "ALL" ? "1px solid rgba(121, 226, 205, 0.4)" : "1px solid rgba(255, 255, 255, 0.08)",
                    background: selectedCollection === "ALL" ? "rgba(121, 226, 205, 0.12)" : "transparent",
                    color: selectedCollection === "ALL" ? "var(--energy)" : "rgba(255, 255, 255, 0.6)",
                    cursor: "pointer",
                  }}
                >
                  All ({documents.length})
                </button>

                {collections.map(col => (
                  <button
                    key={col}
                    onClick={() => setSelectedCollection(col)}
                    style={{
                      padding: "6px 12px",
                      borderRadius: "6px",
                      fontSize: "11px",
                      fontWeight: 600,
                      border: selectedCollection === col ? "1px solid rgba(121, 226, 205, 0.4)" : "1px solid rgba(255, 255, 255, 0.08)",
                      background: selectedCollection === col ? "rgba(121, 226, 205, 0.12)" : "transparent",
                      color: selectedCollection === col ? "var(--energy)" : "rgba(255, 255, 255, 0.6)",
                      cursor: "pointer",
                    }}
                  >
                    {col}
                  </button>
                ))}
              </div>

              <div style={{ display: "flex", gap: "8px" }}>
                <NexusButton variant="secondary" size="sm" onClick={() => void refreshDocuments()} loading={loading}>
                  <RefreshCw size={13} />
                  <span>Refresh</span>
                </NexusButton>
              </div>
            </div>

            {/* Document Grid */}
            {filteredDocuments.length === 0 ? (
              <div
                style={{
                  padding: "48px 24px",
                  textAlign: "center",
                  background: "rgba(255, 255, 255, 0.02)",
                  border: "1px dashed rgba(255, 255, 255, 0.15)",
                  borderRadius: "12px",
                }}
              >
                <Brain size={36} style={{ color: "rgba(121, 226, 205, 0.4)", margin: "0 auto 12px" }} />
                <h3 style={{ fontSize: "15px", fontWeight: 600, color: "#FFFFFF", margin: "0 0 6px" }}>
                  {documents.length ? "No matching documents" : "Your library is empty"}
                </h3>
                <p style={{ fontSize: "12px", color: "rgba(255, 255, 255, 0.5)", maxWidth: "450px", margin: "0 auto 16px" }}>
                  {documents.length ? "Try another title, tag or collection." : "Upload a file or add a note to start building your searchable library."}
                </p>
                <NexusButton variant="primary" size="sm" onClick={() => setIsUploadOpen(true)}>
                  <UploadCloud size={14} />
                  <span>Choose a document</span>
                </NexusButton>
              </div>
            ) : (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(min(360px, 100%), 1fr))",
                  gap: "14px",
                }}
              >
                {filteredDocuments.map(doc => (
                  <div
                    key={doc.id}
                    style={{
                      background: "linear-gradient(135deg, rgba(13, 17, 28, 0.85) 0%, rgba(6, 8, 15, 0.95) 100%)",
                      border: "1px solid rgba(255, 255, 255, 0.08)",
                      borderRadius: "10px",
                      padding: "16px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "12px",
                      boxShadow: "0 4px 16px rgba(0, 0, 0, 0.35)",
                      transition: "all 0.2s ease",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "10px" }}>
                      <div style={{ display: "flex", alignItems: "flex-start", gap: "10px" }}>
                        <div
                          style={{
                            padding: "8px",
                            borderRadius: "8px",
                            background: "rgba(255, 255, 255, 0.05)",
                            border: "1px solid rgba(255, 255, 255, 0.1)",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          {getFormatIcon(doc.fileFormat)}
                        </div>
                        <div>
                          <div style={{ fontSize: "13px", fontWeight: 600, color: "#FFFFFF", lineHeight: "1.3" }}>
                            {doc.title}
                          </div>
                          <div style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.45)", marginTop: "2px" }}>
                            {doc.originalFileName || `${doc.fileFormat.toUpperCase()} Note`} · {(doc.fileSizeBytes / 1024).toFixed(1)} KB
                          </div>
                        </div>
                      </div>

                      <span
                        style={{
                          fontSize: "9px",
                          fontWeight: 700,
                          padding: "2px 6px",
                          borderRadius: "4px",
                          background: doc.status === "INDEXED" ? "rgba(105, 240, 174, 0.12)" : "rgba(255, 179, 0, 0.12)",
                          border: doc.status === "INDEXED" ? "1px solid rgba(105, 240, 174, 0.35)" : "1px solid rgba(255, 179, 0, 0.35)",
                          color: doc.status === "INDEXED" ? "#69F0AE" : "#FFB300",
                        }}
                      >
                        {doc.status}
                      </span>
                    </div>

                    {/* Metadata Pill Row */}
                    <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
                      <span style={{ fontSize: "10px", padding: "2px 8px", borderRadius: "10px", background: "rgba(121, 226, 205, 0.08)", border: "1px solid rgba(121, 226, 205, 0.2)", color: "var(--energy)" }}>
                        {doc.chunkCount} chunks
                      </span>

                      {doc.collection && (
                        <span style={{ fontSize: "10px", padding: "2px 8px", borderRadius: "10px", background: "rgba(121, 226, 205, 0.08)", border: "1px solid rgba(121, 226, 205, 0.2)", color: "var(--energy-bright)" }}>
                          {doc.collection}
                        </span>
                      )}

                      {doc.metadata?.pageCount && (
                        <span style={{ fontSize: "10px", padding: "2px 8px", borderRadius: "10px", background: "rgba(255, 255, 255, 0.05)", border: "1px solid rgba(255, 255, 255, 0.1)", color: "rgba(255, 255, 255, 0.7)" }}>
                          {doc.metadata.pageCount} Pages
                        </span>
                      )}

                      {doc.metadata?.sheetNames && (
                        <span style={{ fontSize: "10px", padding: "2px 8px", borderRadius: "10px", background: "rgba(255, 255, 255, 0.05)", border: "1px solid rgba(255, 255, 255, 0.1)", color: "rgba(255, 255, 255, 0.7)" }}>
                          {doc.metadata.sheetNames.length} Sheets
                        </span>
                      )}
                    </div>

                    {/* Tags */}
                    {doc.tags && doc.tags.length > 0 && (
                      <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                        {doc.tags.map(tag => (
                          <span key={tag} style={{ fontSize: "9px", color: "rgba(255, 255, 255, 0.4)", background: "rgba(255, 255, 255, 0.03)", padding: "1px 6px", borderRadius: "3px" }}>
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Actions Row */}
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderTop: "1px solid rgba(255, 255, 255, 0.06)", paddingTop: "10px", marginTop: "auto" }}>
                      <div style={{ display: "flex", gap: "8px" }}>
                        <button
                          onClick={() => void handleInspect(doc)}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "4px",
                            fontSize: "11px",
                            color: "var(--energy)",
                            background: "transparent",
                            border: "none",
                            cursor: "pointer",
                            padding: "4px 6px",
                          }}
                        >
                          <Layers size={12} />
                          <span>View passages</span>
                        </button>
                      </div>

                      <button
                        onClick={() => void handleDeleteDoc(doc.id, doc.title)}
                        style={{
                          background: "transparent",
                          border: "none",
                          color: "rgba(255, 82, 82, 0.7)",
                          cursor: "pointer",
                          padding: "4px",
                        }}
                        title="Delete document"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* =========================================================================
            TAB 3: DEEP RETRIEVAL & CITATIONS EXPLORER
            ========================================================================= */}
        {activeTab === "Deep Retrieval" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <form onSubmit={handleSearch} style={{ display: "flex", gap: "10px" }}>
              <div style={{ position: "relative", flex: 1, minWidth: 0 }}>
                <Search size={16} style={{ position: "absolute", left: "14px", top: "50%", transform: "translateY(-50%)", color: "var(--energy)" }} />
                <input
                  type="text"
                  aria-label="Search document contents"
                  value={retrievalQuery}
                  onChange={e => setRetrievalQuery(e.target.value)}
                  placeholder="Search all documents…"
                  style={{
                    width: "100%",
                    padding: "12px 14px 12px 42px",
                    borderRadius: "10px",
                    background: "rgba(10, 14, 24, 0.8)",
                    border: "1px solid rgba(121, 226, 205, 0.35)",
                    color: "#FFFFFF",
                    fontSize: "13px",
                    outline: "none",
                    boxShadow: "0 0 16px rgba(121, 226, 205, 0.1)",
                  }}
                />
              </div>

              <NexusButton
                type="submit"
                variant="primary"
                size="md"
                loading={isRetrieving}
                disabled={!retrievalQuery.trim()}
              >
                <span>Search</span>
              </NexusButton>
            </form>

            {searchedFor && (
              <p role="status" className="brain-status">
                {retrievalResults.length === 0
                  ? `No passages matched “${searchedFor}”. Try another keyword.`
                  : `${retrievalResults.length} matching passages for “${searchedFor}”`}
              </p>
            )}
            {retrievalResults.length > 0 && (
              <div>
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  {retrievalResults.map((res, i) => (
                    <div
                      key={i}
                      style={{
                        background: "rgba(13, 17, 28, 0.75)",
                        border: "1px solid rgba(255, 255, 255, 0.08)",
                        borderRadius: "10px",
                        padding: "14px 16px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "8px",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--energy)" }}>
                            {res.documentTitle}
                          </span>
                          <span style={{ fontSize: "10px", color: "rgba(255, 255, 255, 0.4)", textTransform: "uppercase" }}>
                            [{res.fileFormat}]
                          </span>
                        </div>

                        <span
                          style={{
                            fontSize: "10px",
                            fontWeight: 700,
                            padding: "2px 8px",
                            borderRadius: "10px",
                            background: "rgba(121, 226, 205, 0.12)",
                            color: "var(--energy)",
                            border: "1px solid rgba(121, 226, 205, 0.3)",
                          }}
                        >
                          Score: {res.score.toFixed(2)}
                        </span>
                      </div>

                      <p style={{ fontSize: "12px", color: "#F0EBFA", margin: 0, lineHeight: "1.5", whiteSpace: "pre-wrap" }}>
                        {res.excerpt}
                      </p>

                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingTop: "6px", borderTop: "1px solid rgba(255, 255, 255, 0.05)" }}>
                        <code style={{ fontSize: "10px", color: "#69F0AE", fontFamily: "monospace" }}>
                          {res.citation}
                        </code>
                        <span style={{ fontSize: "10px", color: "rgba(255, 255, 255, 0.4)" }}>
                          Chunk #{res.chunkIndex + 1}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

      </main>

      {/* =========================================================================
          MODAL: FILE UPLOAD
          ========================================================================= */}
      <NexusDialog
        open={isUploadOpen}
        title="Upload document"
        className="brain-dialog"
        onClose={() => !isUploading && setIsUploadOpen(false)}
      >
            <form onSubmit={handleFileUpload} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              <div
                style={{
                  border: "2px dashed rgba(121, 226, 205, 0.35)",
                  borderRadius: "10px",
                  padding: "28px 16px",
                  textAlign: "center",
                  background: "rgba(121, 226, 205, 0.03)",
                  cursor: "pointer",
                }}
                role="button"
                tabIndex={0}
                aria-label="Choose a document"
                onKeyDown={event => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    document.getElementById("file-upload-input")?.click();
                  }
                }}
                onDragOver={event => event.preventDefault()}
                onDrop={event => {
                  event.preventDefault();
                  if (event.dataTransfer.files[0]) setUploadFile(event.dataTransfer.files[0]);
                }}
                onClick={() => document.getElementById("file-upload-input")?.click()}
              >
                <Upload size={28} style={{ color: "var(--energy)", margin: "0 auto 8px" }} />
                <div style={{ fontSize: "13px", fontWeight: 600, color: "#FFFFFF" }}>
                  {uploadFile ? uploadFile.name : "Choose or drag a document here"}
                </div>
                <div style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.45)", marginTop: "4px" }}>
                  Supported formats: PDF, DOCX, XLSX, CSV, PPTX, TXT, MD, HTML (up to 25MB)
                </div>
                <input
                  id="file-upload-input"
                  onClick={event => event.stopPropagation()}
                  type="file"
                  onChange={e => {
                    if (e.target.files && e.target.files[0]) {
                      setUploadFile(e.target.files[0]);
                    }
                  }}
                  accept=".pdf,.docx,.xlsx,.csv,.pptx,.txt,.md,.html,.htm"
                  style={{ display: "none" }}
                />
              </div>

              <div>
                <label htmlFor="brain-uploadCollection" style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.6)", display: "block", marginBottom: "4px" }}>
                  Collection
                </label>
                <input
                  type="text"
                  id="brain-uploadCollection"
                  value={uploadCollection}
                  onChange={e => setUploadCollection(e.target.value)}
                  placeholder="e.g. Finance, Architecture, Product Specs"
                  style={{
                    width: "100%",
                    padding: "8px 12px",
                    borderRadius: "6px",
                    background: "rgba(255, 255, 255, 0.05)",
                    border: "1px solid rgba(255, 255, 255, 0.1)",
                    color: "#FFFFFF",
                    fontSize: "12px",
                    outline: "none",
                  }}
                />
              </div>

              <div>
                <label htmlFor="brain-uploadTags" style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.6)", display: "block", marginBottom: "4px" }}>
                  Tags (comma separated)
                </label>
                <input
                  type="text"
                  id="brain-uploadTags"
                  value={uploadTags}
                  onChange={e => setUploadTags(e.target.value)}
                  placeholder="e.g. q4, legal, draft, v2"
                  style={{
                    width: "100%",
                    padding: "8px 12px",
                    borderRadius: "6px",
                    background: "rgba(255, 255, 255, 0.05)",
                    border: "1px solid rgba(255, 255, 255, 0.1)",
                    color: "#FFFFFF",
                    fontSize: "12px",
                    outline: "none",
                  }}
                />
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "8px" }}>
                <NexusButton variant="secondary" size="sm" disabled={isUploading} onClick={() => setIsUploadOpen(false)} type="button">
                  Cancel
                </NexusButton>
                <NexusButton
                  variant="primary"
                  size="sm"
                  type="submit"
                  loading={isUploading}
                >
                  Upload and index
                </NexusButton>
              </div>
            </form>
      </NexusDialog>

      {/* =========================================================================
          MODAL: CREATE NOTE
          ========================================================================= */}
      <NexusDialog
        open={isNoteOpen}
        title="Add note"
        className="brain-dialog"
        onClose={() => !isSavingNote && setIsNoteOpen(false)}
      >
            <form onSubmit={handleSaveNote} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div>
                <label htmlFor="brain-noteTitle" style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.6)", display: "block", marginBottom: "4px" }}>
                  Note Title
                </label>
                <input
                  type="text"
                  id="brain-noteTitle"
                  value={noteTitle}
                  onChange={e => setNoteTitle(e.target.value)}
                  placeholder="e.g. Q4 Strategy Guidelines"
                  style={{
                    width: "100%",
                    padding: "8px 12px",
                    borderRadius: "6px",
                    background: "rgba(255, 255, 255, 0.05)",
                    border: "1px solid rgba(255, 255, 255, 0.1)",
                    color: "#FFFFFF",
                    fontSize: "12px",
                    outline: "none",
                  }}
                />
              </div>

              <div>
                <label htmlFor="brain-noteContent" style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.6)", display: "block", marginBottom: "4px" }}>
                  Content (Markdown Supported)
                </label>
                <textarea
                  id="brain-noteContent"
                  value={noteContent}
                  onChange={e => setNoteContent(e.target.value)}
                  placeholder="Write or paste your markdown note..."
                  rows={8}
                  style={{
                    width: "100%",
                    padding: "10px 12px",
                    borderRadius: "6px",
                    background: "rgba(255, 255, 255, 0.05)",
                    border: "1px solid rgba(255, 255, 255, 0.1)",
                    color: "#FFFFFF",
                    fontSize: "12px",
                    outline: "none",
                    resize: "vertical",
                    fontFamily: "monospace",
                  }}
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                <div>
                  <label htmlFor="brain-noteCollection" style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.6)", display: "block", marginBottom: "4px" }}>
                    Collection
                  </label>
                  <input
                    type="text"
                    id="brain-noteCollection"
                  value={noteCollection}
                    onChange={e => setNoteCollection(e.target.value)}
                    placeholder="e.g. Notes"
                    style={{
                      width: "100%",
                      padding: "8px 12px",
                      borderRadius: "6px",
                      background: "rgba(255, 255, 255, 0.05)",
                      border: "1px solid rgba(255, 255, 255, 0.1)",
                      color: "#FFFFFF",
                      fontSize: "12px",
                      outline: "none",
                    }}
                  />
                </div>

                <div>
                  <label htmlFor="brain-noteTags" style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.6)", display: "block", marginBottom: "4px" }}>
                    Tags
                  </label>
                  <input
                    type="text"
                    id="brain-noteTags"
                  value={noteTags}
                    onChange={e => setNoteTags(e.target.value)}
                    placeholder="e.g. memo, architecture"
                    style={{
                      width: "100%",
                      padding: "8px 12px",
                      borderRadius: "6px",
                      background: "rgba(255, 255, 255, 0.05)",
                      border: "1px solid rgba(255, 255, 255, 0.1)",
                      color: "#FFFFFF",
                      fontSize: "12px",
                      outline: "none",
                    }}
                  />
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "8px" }}>
                <NexusButton variant="secondary" size="sm" disabled={isSavingNote} onClick={() => setIsNoteOpen(false)} type="button">
                  Cancel
                </NexusButton>
                <NexusButton
                  variant="primary"
                  size="sm"
                  type="submit"
                  loading={isSavingNote}
                >
                  Save note
                </NexusButton>
              </div>
            </form>
      </NexusDialog>

      {/* =========================================================================
          MODAL: URL IMPORT
          ========================================================================= */}
      <NexusDialog
        open={isUrlOpen}
        title="Import public page"
        className="brain-dialog"
        onClose={() => !isImportingUrl && setIsUrlOpen(false)}
      >
            <form onSubmit={handleImportUrl} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <p id="import-address-help">Use a public HTML or text page up to 2 MB. Remove query parameters and fragments. Pages requiring sign-in or JavaScript may have no readable text.</p>
              <div>
                <label htmlFor="brain-importUrl" style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.6)", display: "block", marginBottom: "4px" }}>
                  Public page URL
                </label>
                <input
                  type="url"
                  aria-describedby="import-address-help"
                  id="brain-importUrl"
                  value={importUrl}
                  onChange={e => setImportUrl(e.target.value)}
                  placeholder="https://docs.example.com/guide"
                  required
                  style={{
                    width: "100%",
                    padding: "8px 12px",
                    borderRadius: "6px",
                    background: "rgba(255, 255, 255, 0.05)",
                    border: "1px solid rgba(255, 255, 255, 0.1)",
                    color: "#FFFFFF",
                    fontSize: "12px",
                    outline: "none",
                  }}
                />
              </div>

              <div>
                <label htmlFor="brain-importTitle" style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.6)", display: "block", marginBottom: "4px" }}>
                  Optional Custom Title
                </label>
                <input
                  type="text"
                  id="brain-importTitle"
                  value={importTitle}
                  onChange={e => setImportTitle(e.target.value)}
                  placeholder="Leave blank to use the site name"
                  style={{
                    width: "100%",
                    padding: "8px 12px",
                    borderRadius: "6px",
                    background: "rgba(255, 255, 255, 0.05)",
                    border: "1px solid rgba(255, 255, 255, 0.1)",
                    color: "#FFFFFF",
                    fontSize: "12px",
                    outline: "none",
                  }}
                />
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "8px" }}>
                <NexusButton variant="secondary" size="sm" disabled={isImportingUrl} onClick={() => setIsUrlOpen(false)} type="button">
                  Cancel
                </NexusButton>
                <NexusButton
                  variant="primary"
                  size="sm"
                  type="submit"
                  loading={isImportingUrl}
                >
                  Import page
                </NexusButton>
              </div>
            </form>
      </NexusDialog>

      {/* =========================================================================
          DRAWER: CHUNK INSPECTION
          ========================================================================= */}
      {inspectDoc && (
        <NexusDialog
          open title={inspectDoc.title} size="lg" className="brain-dialog"
          description={loadingChunks ? "Opening document…" : `${inspectChunks.length} indexed passages`}
          onClose={() => { ++inspection.current; setInspectDoc(null); }}
        >
            {loadingChunks ? (
              <div style={{ textAlign: "center", padding: "40px", color: "rgba(255, 255, 255, 0.5)" }}>
                Loading extracted chunks...
              </div>
            ) : inspectChunks.length === 0 ? (
              <div style={{ textAlign: "center", padding: "40px", color: "rgba(255, 255, 255, 0.5)" }}>
                No chunks available for this document.
              </div>
            ) : (
              inspectChunks.map((chunk, idx) => (
                <div
                  key={chunk.id}
                  style={{
                    background: "rgba(255, 255, 255, 0.02)",
                    border: "1px solid rgba(255, 255, 255, 0.06)",
                    borderRadius: "8px",
                    padding: "12px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "6px",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <span style={{ fontSize: "10px", fontWeight: 700, color: "var(--energy)", textTransform: "uppercase" }}>
                      Chunk #{idx + 1}
                    </span>
                    <span style={{ fontSize: "10px", color: "#69F0AE", fontFamily: "monospace" }}>
                      {chunk.provenance.pageNumber ? `Page ${chunk.provenance.pageNumber}` : chunk.provenance.sheetName ? `Sheet: ${chunk.provenance.sheetName}` : chunk.provenance.slideNumber ? `Slide ${chunk.provenance.slideNumber}` : "Section"}
                    </span>
                  </div>

                  <p style={{ fontSize: "11.5px", color: "#E2E8F0", margin: 0, lineHeight: "1.5", whiteSpace: "pre-wrap" }}>
                    {chunk.content}
                  </p>
                </div>
              ))
            )}
        </NexusDialog>
      )}

    </div>
  );
}
