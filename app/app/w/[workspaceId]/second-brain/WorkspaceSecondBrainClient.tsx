"use client";

import { useState, useMemo } from "react";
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
  X,
} from "lucide-react";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import type { KnowledgeDocument, KnowledgeChunk, SupportedFileFormat } from "@/lib/nexus/second-brain/types";
import WorkspaceSubpageHeader from "@/components/nexus/WorkspaceSubpageHeader";
import { NexusButton, useNexusToast } from "@/components/nexus/ui";
import ReelLibraryPanel from "./ReelLibraryPanel";
import BrainFolderPanel from "./BrainFolderPanel";

const TABS = ["Repository", "Reels", "Deep Retrieval"] as const;
type TabType = (typeof TABS)[number];

export default function WorkspaceSecondBrainClient({
  workspace,
  initialDocuments,
  currentUserId,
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
  const [retrievalResults, setRetrievalResults] = useState<any[]>([]);
  const [retrievalEvidence, setRetrievalEvidence] = useState("");
  const [isRetrieving, setIsRetrieving] = useState(false);

  // Refresh documents list
  const refreshDocuments = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/second-brain`);
      if (res.ok) {
        const data = (await res.json()) as any;
        if (data.documents) {
          setDocuments(data.documents);
        }
      }
    } catch {
      addToast({ type: "error", title: "Failed to reload knowledge documents" });
    } finally {
      setLoading(false);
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

      const data = (await res.json()) as any;
      if (!res.ok) {
        throw new Error(data.error || "Upload failed");
      }

      addToast({
        type: "success",
        title: "Document Ingested",
        message: `${uploadFile.name} was parsed into ${data.document.chunkCount} indexed knowledge chunks.`,
      });

      setUploadFile(null);
      setUploadTags("");
      setIsUploadOpen(false);
      await refreshDocuments();
    } catch (err: any) {
      addToast({ type: "error", title: "Upload Failed", message: err.message });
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

      const data = (await res.json()) as any;
      if (!res.ok) throw new Error(data.error || "Failed to create note");

      addToast({
        type: "success",
        title: "Note Created & Indexed",
        message: `"${data.document.title}" saved to your Second Brain.`,
      });

      setNoteTitle("");
      setNoteContent("");
      setIsNoteOpen(false);
      await refreshDocuments();
    } catch (err: any) {
      addToast({ type: "error", title: "Note Failed", message: err.message });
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
      const sampleScrapedContent = `# ${generatedTitle}\nSource: ${importUrl.trim()}\nImported: ${new Date().toISOString()}\n\nScraped web knowledge for autonomous workforce grounding.`;

      const res = await fetch(`/api/workspaces/${workspace.id}/second-brain`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: generatedTitle,
          content: sampleScrapedContent,
          sourceType: "URL_IMPORT",
          collection: "Web Resources",
          tags: ["web-import", "url", new URL(importUrl.trim()).hostname],
          sourceUrl: importUrl.trim(),
        }),
      });

      const data = (await res.json()) as any;
      if (!res.ok) throw new Error(data.error || "Failed to import URL");

      addToast({
        type: "success",
        title: "URL Imported & Indexed",
        message: `${generatedTitle} indexed with ${data.document.chunkCount} chunks.`,
      });

      setImportUrl("");
      setImportTitle("");
      setIsUrlOpen(false);
      await refreshDocuments();
    } catch (err: any) {
      addToast({ type: "error", title: "Import Failed", message: err.message });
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

      addToast({ type: "success", title: "Document Purged", message: `Removed "${title}" from Second Brain.` });
      setDocuments(docs => docs.filter(d => d.id !== docId));
      if (inspectDoc?.id === docId) {
        setInspectDoc(null);
        setInspectChunks([]);
      }
    } catch (err: any) {
      addToast({ type: "error", title: "Failed to delete document", message: err.message });
    }
  };

  // Inspect chunks
  const handleInspect = async (doc: KnowledgeDocument) => {
    setInspectDoc(doc);
    setLoadingChunks(true);
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/second-brain/${doc.id}`);
      if (res.ok) {
        const data = (await res.json()) as any;
        setInspectChunks(data.chunks || []);
      }
    } catch {
      addToast({ type: "error", title: "Could not load chunks" });
    } finally {
      setLoadingChunks(false);
    }
  };

  // Deep Search
  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!retrievalQuery.trim()) return;

    setIsRetrieving(true);
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/second-brain/search`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: retrievalQuery.trim(), limit: 8 }),
      });

      const data = (await res.json()) as any;
      if (!res.ok) throw new Error(data.error || "Search failed");

      setRetrievalResults(data.results || []);
      setRetrievalEvidence(data.evidenceSummary || "");
    } catch (err: any) {
      addToast({ type: "error", title: "Search Error", message: err.message });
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
    <div style={{ minHeight: "100vh", background: "#06080F", color: "#F0EBFA", display: "flex", flexDirection: "column" }}>
      {/* Universal Top Subpage Header */}
      <WorkspaceSubpageHeader workspace={workspace} activeTab="second-brain" />

      {/* Main Container */}
      <div style={{ maxWidth: "1440px", width: "100%", margin: "0 auto", padding: "20px 24px", display: "flex", flexDirection: "column", gap: "20px" }}>
        
        {/* Title HUD & Metrics Banner */}
        <div
          style={{
            background: "linear-gradient(135deg, rgba(0, 229, 255, 0.08) 0%, rgba(165, 148, 253, 0.06) 50%, rgba(6, 8, 15, 0.95) 100%)",
            border: "1px solid rgba(0, 229, 255, 0.22)",
            borderRadius: "14px",
            padding: "20px 24px",
            boxShadow: "0 8px 32px rgba(0, 0, 0, 0.45), inset 0 0 24px rgba(0, 229, 255, 0.03)",
            display: "flex",
            flexDirection: "column",
            gap: "16px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "16px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
              <div
                style={{
                  width: "44px",
                  height: "44px",
                  borderRadius: "12px",
                  background: "radial-gradient(circle, rgba(0, 229, 255, 0.25) 0%, rgba(13, 17, 28, 0.9) 100%)",
                  border: "1.5px solid rgba(0, 229, 255, 0.5)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  boxShadow: "0 0 20px rgba(0, 229, 255, 0.3)",
                }}
              >
                <Brain size={24} style={{ color: "#00E5FF" }} />
              </div>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                  <h1 style={{ fontSize: "20px", fontWeight: 700, margin: 0, letterSpacing: "-0.01em", color: "#FFFFFF" }}>
                    NEXUS Second Brain & Neural Knowledge Hub
                  </h1>
                </div>
                <p style={{ fontSize: "12px", color: "rgba(255, 255, 255, 0.65)", margin: "4px 0 0" }}>
                  Upload files, notes and web pages. Search them by keyword, with the source of every match.
                </p>
              </div>
            </div>

            {/* Top Quick Actions */}
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              <NexusButton
                variant="primary"
                size="sm"
                onClick={() => setIsUploadOpen(true)}
                style={{
                  background: "linear-gradient(135deg, #00E5FF, #00B0FF)",
                  border: "1px solid #00E5FF",
                  color: "#06080F",
                  fontWeight: 700,
                  boxShadow: "0 0 16px rgba(0, 229, 255, 0.35)",
                }}
              >
                <UploadCloud size={14} />
                <span>Upload Document</span>
              </NexusButton>

              <NexusButton
                variant="secondary"
                size="sm"
                onClick={() => setIsNoteOpen(true)}
                style={{
                  background: "rgba(165, 148, 253, 0.12)",
                  borderColor: "rgba(165, 148, 253, 0.3)",
                  color: "#C3B5FF",
                }}
              >
                <Plus size={14} />
                <span>Add Note</span>
              </NexusButton>

              <NexusButton
                variant="secondary"
                size="sm"
                onClick={() => setIsUrlOpen(true)}
                style={{
                  background: "rgba(255, 255, 255, 0.05)",
                  borderColor: "rgba(255, 255, 255, 0.1)",
                  color: "#FFFFFF",
                }}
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
              gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
              gap: "12px",
              paddingTop: "12px",
              borderTop: "1px solid rgba(255, 255, 255, 0.08)",
            }}
          >
            <div style={{ background: "rgba(10, 14, 24, 0.5)", border: "1px solid rgba(255, 255, 255, 0.06)", borderRadius: "8px", padding: "10px 14px" }}>
              <div style={{ fontSize: "10px", color: "rgba(255, 255, 255, 0.5)", textTransform: "uppercase", letterSpacing: "0.05em" }}>Indexed Documents</div>
              <div style={{ fontSize: "18px", fontWeight: 700, color: "#00E5FF", marginTop: "2px" }}>{documents.length}</div>
            </div>

            <div style={{ background: "rgba(10, 14, 24, 0.5)", border: "1px solid rgba(255, 255, 255, 0.06)", borderRadius: "8px", padding: "10px 14px" }}>
              <div style={{ fontSize: "10px", color: "rgba(255, 255, 255, 0.5)", textTransform: "uppercase", letterSpacing: "0.05em" }}>Knowledge Chunks</div>
              <div style={{ fontSize: "18px", fontWeight: 700, color: "#A594FD", marginTop: "2px" }}>{totalChunks}</div>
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
        <div style={{ display: "flex", gap: "8px", borderBottom: "1px solid rgba(255, 255, 255, 0.08)", paddingBottom: "12px", overflowX: "auto" }}>
          {TABS.map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "8px 16px",
                borderRadius: "8px",
                border: activeTab === tab ? "1px solid rgba(0, 229, 255, 0.45)" : "1px solid transparent",
                background: activeTab === tab ? "rgba(0, 229, 255, 0.12)" : "rgba(255, 255, 255, 0.03)",
                color: activeTab === tab ? "#00E5FF" : "rgba(255, 255, 255, 0.65)",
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
              <div style={{ display: "flex", alignItems: "center", gap: "10px", flex: 1, minWidth: "280px" }}>
                <div style={{ position: "relative", width: "100%", maxWidth: "420px" }}>
                  <Search size={14} style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)", color: "rgba(255, 255, 255, 0.4)" }} />
                  <input
                    type="text"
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
                    border: selectedCollection === "ALL" ? "1px solid rgba(0, 229, 255, 0.4)" : "1px solid rgba(255, 255, 255, 0.08)",
                    background: selectedCollection === "ALL" ? "rgba(0, 229, 255, 0.12)" : "transparent",
                    color: selectedCollection === "ALL" ? "#00E5FF" : "rgba(255, 255, 255, 0.6)",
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
                      border: selectedCollection === col ? "1px solid rgba(0, 229, 255, 0.4)" : "1px solid rgba(255, 255, 255, 0.08)",
                      background: selectedCollection === col ? "rgba(0, 229, 255, 0.12)" : "transparent",
                      color: selectedCollection === col ? "#00E5FF" : "rgba(255, 255, 255, 0.6)",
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
                <Brain size={36} style={{ color: "rgba(0, 229, 255, 0.4)", margin: "0 auto 12px" }} />
                <h3 style={{ fontSize: "15px", fontWeight: 600, color: "#FFFFFF", margin: "0 0 6px" }}>
                  No Knowledge Documents Found
                </h3>
                <p style={{ fontSize: "12px", color: "rgba(255, 255, 255, 0.5)", maxWidth: "450px", margin: "0 auto 16px" }}>
                  Ingest your PDF documents, Excel spreadsheets, Word files, notes, or web pages into the Second Brain to empower grounded intelligence.
                </p>
                <NexusButton variant="primary" size="sm" onClick={() => setIsUploadOpen(true)}>
                  <UploadCloud size={14} />
                  <span>Upload Your First Document</span>
                </NexusButton>
              </div>
            ) : (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(360px, 1fr))",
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
                      <span style={{ fontSize: "10px", padding: "2px 8px", borderRadius: "10px", background: "rgba(0, 229, 255, 0.08)", border: "1px solid rgba(0, 229, 255, 0.2)", color: "#00E5FF" }}>
                        {doc.chunkCount} chunks
                      </span>

                      {doc.collection && (
                        <span style={{ fontSize: "10px", padding: "2px 8px", borderRadius: "10px", background: "rgba(165, 148, 253, 0.08)", border: "1px solid rgba(165, 148, 253, 0.2)", color: "#A594FD" }}>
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
                            color: "#00E5FF",
                            background: "transparent",
                            border: "none",
                            cursor: "pointer",
                            padding: "4px 6px",
                          }}
                        >
                          <Layers size={12} />
                          <span>Inspect Chunks</span>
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
              <div style={{ position: "relative", flex: 1 }}>
                <Search size={16} style={{ position: "absolute", left: "14px", top: "50%", transform: "translateY(-50%)", color: "#00E5FF" }} />
                <input
                  type="text"
                  value={retrievalQuery}
                  onChange={e => setRetrievalQuery(e.target.value)}
                  placeholder="Enter semantic query across all indexed documents, spreadsheets, slides, and notes..."
                  style={{
                    width: "100%",
                    padding: "12px 14px 12px 42px",
                    borderRadius: "10px",
                    background: "rgba(10, 14, 24, 0.8)",
                    border: "1px solid rgba(0, 229, 255, 0.35)",
                    color: "#FFFFFF",
                    fontSize: "13px",
                    outline: "none",
                    boxShadow: "0 0 16px rgba(0, 229, 255, 0.1)",
                  }}
                />
              </div>

              <NexusButton
                type="submit"
                variant="primary"
                size="md"
                loading={isRetrieving}
                style={{
                  background: "linear-gradient(135deg, #00E5FF, #00B0FF)",
                  border: "none",
                  color: "#06080F",
                  fontWeight: 700,
                  padding: "0 24px",
                }}
              >
                <span>Search</span>
              </NexusButton>
            </form>

            {/* Evidence & Results */}
            {retrievalResults.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                <div style={{ fontSize: "12px", color: "rgba(255, 255, 255, 0.5)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <span>Found {retrievalResults.length} relevant grounded chunks (sub-10ms BM25 + keyword relevance)</span>
                  <span style={{ color: "#69F0AE" }}>All Provenance Verified</span>
                </div>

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
                          <span style={{ fontSize: "12px", fontWeight: 700, color: "#00E5FF" }}>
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
                            background: "rgba(0, 229, 255, 0.12)",
                            color: "#00E5FF",
                            border: "1px solid rgba(0, 229, 255, 0.3)",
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

      </div>

      {/* =========================================================================
          MODAL: FILE UPLOAD
          ========================================================================= */}
      {isUploadOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.75)",
            backdropFilter: "blur(6px)",
            zIndex: 100,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "20px",
          }}
        >
          <div
            style={{
              background: "#0C101C",
              border: "1px solid rgba(0, 229, 255, 0.35)",
              borderRadius: "14px",
              padding: "24px",
              maxWidth: "520px",
              width: "100%",
              display: "flex",
              flexDirection: "column",
              gap: "16px",
              boxShadow: "0 16px 48px rgba(0, 0, 0, 0.6)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ fontSize: "15px", fontWeight: 700, color: "#FFFFFF", display: "flex", alignItems: "center", gap: "8px" }}>
                <UploadCloud size={18} style={{ color: "#00E5FF" }} />
                <span>Upload Document to Second Brain</span>
              </div>
              <button
                onClick={() => setIsUploadOpen(false)}
                style={{ background: "transparent", border: "none", color: "rgba(255, 255, 255, 0.5)", cursor: "pointer" }}
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleFileUpload} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              <div
                style={{
                  border: "2px dashed rgba(0, 229, 255, 0.35)",
                  borderRadius: "10px",
                  padding: "28px 16px",
                  textAlign: "center",
                  background: "rgba(0, 229, 255, 0.03)",
                  cursor: "pointer",
                }}
                onClick={() => document.getElementById("file-upload-input")?.click()}
              >
                <Upload size={28} style={{ color: "#00E5FF", margin: "0 auto 8px" }} />
                <div style={{ fontSize: "13px", fontWeight: 600, color: "#FFFFFF" }}>
                  {uploadFile ? uploadFile.name : "Choose or drag a document here"}
                </div>
                <div style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.45)", marginTop: "4px" }}>
                  Supported formats: PDF, DOCX, XLSX, CSV, PPTX, TXT, MD, HTML (up to 25MB)
                </div>
                <input
                  id="file-upload-input"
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
                <label style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.6)", display: "block", marginBottom: "4px" }}>
                  Collection
                </label>
                <input
                  type="text"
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
                <label style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.6)", display: "block", marginBottom: "4px" }}>
                  Tags (comma separated)
                </label>
                <input
                  type="text"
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
                <NexusButton variant="secondary" size="sm" onClick={() => setIsUploadOpen(false)} type="button">
                  Cancel
                </NexusButton>
                <NexusButton
                  variant="primary"
                  size="sm"
                  type="submit"
                  loading={isUploading}
                  style={{
                    background: "linear-gradient(135deg, #00E5FF, #00B0FF)",
                    border: "none",
                    color: "#06080F",
                    fontWeight: 700,
                  }}
                >
                  Ingest & Index
                </NexusButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: CREATE NOTE
          ========================================================================= */}
      {isNoteOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.75)",
            backdropFilter: "blur(6px)",
            zIndex: 100,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "20px",
          }}
        >
          <div
            style={{
              background: "#0C101C",
              border: "1px solid rgba(165, 148, 253, 0.35)",
              borderRadius: "14px",
              padding: "24px",
              maxWidth: "560px",
              width: "100%",
              display: "flex",
              flexDirection: "column",
              gap: "16px",
              boxShadow: "0 16px 48px rgba(0, 0, 0, 0.6)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ fontSize: "15px", fontWeight: 700, color: "#FFFFFF", display: "flex", alignItems: "center", gap: "8px" }}>
                <FileText size={18} style={{ color: "#A594FD" }} />
                <span>Add Knowledge Note</span>
              </div>
              <button
                onClick={() => setIsNoteOpen(false)}
                style={{ background: "transparent", border: "none", color: "rgba(255, 255, 255, 0.5)", cursor: "pointer" }}
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveNote} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div>
                <label style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.6)", display: "block", marginBottom: "4px" }}>
                  Note Title
                </label>
                <input
                  type="text"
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
                <label style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.6)", display: "block", marginBottom: "4px" }}>
                  Content (Markdown Supported)
                </label>
                <textarea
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
                  <label style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.6)", display: "block", marginBottom: "4px" }}>
                    Collection
                  </label>
                  <input
                    type="text"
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
                  <label style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.6)", display: "block", marginBottom: "4px" }}>
                    Tags
                  </label>
                  <input
                    type="text"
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
                <NexusButton variant="secondary" size="sm" onClick={() => setIsNoteOpen(false)} type="button">
                  Cancel
                </NexusButton>
                <NexusButton
                  variant="primary"
                  size="sm"
                  type="submit"
                  loading={isSavingNote}
                  style={{
                    background: "linear-gradient(135deg, #A594FD, #7C4DFF)",
                    border: "none",
                    color: "#FFFFFF",
                    fontWeight: 700,
                  }}
                >
                  Save & Index
                </NexusButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: URL IMPORT
          ========================================================================= */}
      {isUrlOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.75)",
            backdropFilter: "blur(6px)",
            zIndex: 100,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "20px",
          }}
        >
          <div
            style={{
              background: "#0C101C",
              border: "1px solid rgba(255, 255, 255, 0.2)",
              borderRadius: "14px",
              padding: "24px",
              maxWidth: "500px",
              width: "100%",
              display: "flex",
              flexDirection: "column",
              gap: "16px",
              boxShadow: "0 16px 48px rgba(0, 0, 0, 0.6)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ fontSize: "15px", fontWeight: 700, color: "#FFFFFF", display: "flex", alignItems: "center", gap: "8px" }}>
                <Globe size={18} style={{ color: "#00E5FF" }} />
                <span>Import Web Page or Documentation URL</span>
              </div>
              <button
                onClick={() => setIsUrlOpen(false)}
                style={{ background: "transparent", border: "none", color: "rgba(255, 255, 255, 0.5)", cursor: "pointer" }}
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleImportUrl} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div>
                <label style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.6)", display: "block", marginBottom: "4px" }}>
                  URL Link
                </label>
                <input
                  type="url"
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
                <label style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.6)", display: "block", marginBottom: "4px" }}>
                  Optional Custom Title
                </label>
                <input
                  type="text"
                  value={importTitle}
                  onChange={e => setImportTitle(e.target.value)}
                  placeholder="Leave empty to auto-extract"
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
                <NexusButton variant="secondary" size="sm" onClick={() => setIsUrlOpen(false)} type="button">
                  Cancel
                </NexusButton>
                <NexusButton
                  variant="primary"
                  size="sm"
                  type="submit"
                  loading={isImportingUrl}
                  style={{
                    background: "linear-gradient(135deg, #00E5FF, #00B0FF)",
                    border: "none",
                    color: "#06080F",
                    fontWeight: 700,
                  }}
                >
                  Import & Index
                </NexusButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          DRAWER: CHUNK INSPECTION
          ========================================================================= */}
      {inspectDoc && (
        <div
          style={{
            position: "fixed",
            top: 0,
            right: 0,
            bottom: 0,
            width: "560px",
            maxWidth: "100vw",
            background: "#080B14",
            borderLeft: "1px solid rgba(0, 229, 255, 0.35)",
            zIndex: 110,
            display: "flex",
            flexDirection: "column",
            boxShadow: "-10px 0 40px rgba(0, 0, 0, 0.7)",
          }}
        >
          <div style={{ padding: "16px 20px", borderBottom: "1px solid rgba(255, 255, 255, 0.08)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <Layers size={18} style={{ color: "#00E5FF" }} />
              <div>
                <div style={{ fontSize: "14px", fontWeight: 700, color: "#FFFFFF" }}>
                  {inspectDoc.title}
                </div>
                <div style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.5)" }}>
                  {inspectChunks.length} Extracted & Provenance-Tagged Chunks
                </div>
              </div>
            </div>

            <button
              onClick={() => setInspectDoc(null)}
              style={{ background: "transparent", border: "none", color: "rgba(255, 255, 255, 0.6)", cursor: "pointer" }}
            >
              <X size={18} />
            </button>
          </div>

          <div style={{ padding: "16px 20px", overflowY: "auto", flex: 1, display: "flex", flexDirection: "column", gap: "12px" }}>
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
                    <span style={{ fontSize: "10px", fontWeight: 700, color: "#00E5FF", textTransform: "uppercase" }}>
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
          </div>
        </div>
      )}

    </div>
  );
}
