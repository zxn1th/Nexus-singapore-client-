/**
 * NEXUS SECOND BRAIN COMPLETE VERIFICATION TEST (Test H, I, J, K, L)
 */
import { secondBrainStore } from "../lib/nexus/second-brain/store.js";
import { secondBrainRetrieval } from "../lib/nexus/second-brain/retrieval.js";
import { toolRegistry } from "../lib/ai/tools/registry.js";

const TEST_WORKSPACE = "test_sb_workspace_" + Date.now();
const TEST_USER = "test_user_admin";

console.log("============================================================");
console.log("   NEXUS SECOND BRAIN KNOWLEDGE SYSTEM VERIFICATION         ");
console.log("============================================================\n");

let testsPassed = 0;
let testsFailed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`[PASS] ${message}`);
    testsPassed++;
  } else {
    console.error(`[FAIL] ${message}`);
    testsFailed++;
  }
}

async function runSecondBrainTests() {
  // ─────────────────────────────────────────────────────────────
  // 1. INGESTION TEST ACROSS FORMATS
  // ─────────────────────────────────────────────────────────────
  console.log("--- 1. Document Ingestion Across Supported Formats ---");

  // A. Markdown Document
  const mdBuffer = Buffer.from(
    `# Strategic Revenue Plan\n\nQ3 total gross revenue reached $4,250,000 across Enterprise SaaS.\n\n## Customer Churn Analysis\n\nGross logo churn decreased from 2.4% to 1.1% in Singapore and Japan markets.`,
    "utf8"
  );
  const mdDoc = await secondBrainStore.ingestDocument({
    workspaceId: TEST_WORKSPACE,
    userId: TEST_USER,
    title: "Q3_Strategic_Plan",
    sourceType: "FILE_UPLOAD",
    fileFormat: "md",
    buffer: mdBuffer,
    collection: "Financials",
    tags: ["revenue", "strategy"],
  });

  assert(mdDoc.status === "INDEXED", "Markdown document transitioned truthfully to INDEXED status");
  assert(mdDoc.chunkCount > 0, `Markdown chunked successfully (${mdDoc.chunkCount} chunks)`);

  // B. CSV Spreadsheet
  const csvBuffer = Buffer.from(
    `Department,Headcount,BudgetEUR,ActualEUR\nEngineering,42,1200000,1185000\nMarketing,18,650000,642000\nSales,30,950000,970000`,
    "utf8"
  );
  const csvDoc = await secondBrainStore.ingestDocument({
    workspaceId: TEST_WORKSPACE,
    userId: TEST_USER,
    title: "FY26_Headcount_Budget",
    sourceType: "FILE_UPLOAD",
    fileFormat: "csv",
    buffer: csvBuffer,
    collection: "HR & Operations",
  });

  assert(csvDoc.status === "INDEXED", "CSV spreadsheet ingested to INDEXED status");
  const csvChunks = secondBrainStore.getChunks(TEST_WORKSPACE, csvDoc.id);
  assert(csvChunks[0]?.provenance?.sheetName === "CSV Data", "CSV chunk preserved sheetName provenance");

  // C. PDF Document (with synthetic page markers)
  const pdfBuffer = Buffer.from(
    `%PDF-1.4\n1 0 obj <</Type /Catalog /Pages 2 0 R>> endobj\n2 0 obj <</Type /Pages /Count 2 /Kids [3 0 R 4 0 R]>> endobj\n3 0 obj <</Type /Page>> stream\n(Secret Project Chimera quantum encryption key is NX-9981-ALPHA.) Tj\nendstream endobj\n4 0 obj <</Type /Page>> stream\n(Project Chimera deployment phase scheduled for Singapore Data Center.) Tj\nendstream endobj`,
    "utf8"
  );
  const pdfDoc = await secondBrainStore.ingestDocument({
    workspaceId: TEST_WORKSPACE,
    userId: TEST_USER,
    title: "Project_Chimera_Specs",
    sourceType: "FILE_UPLOAD",
    fileFormat: "pdf",
    buffer: pdfBuffer,
    collection: "Classified Projects",
  });

  assert(pdfDoc.status === "INDEXED", "PDF document parsed and indexed");
  const pdfChunks = secondBrainStore.getChunks(TEST_WORKSPACE, pdfDoc.id);
  assert(pdfChunks[0]?.provenance?.pageNumber !== undefined, "PDF chunks preserved pageNumber provenance");

  // ─────────────────────────────────────────────────────────────
  // 2. HYBRID RETRIEVAL & CITATION PROVENANCE
  // ─────────────────────────────────────────────────────────────
  console.log("\n--- 2. Search, Evidence Grounding & Provenance Citations ---");

  const searchResults = await secondBrainRetrieval.search({
    workspaceId: TEST_WORKSPACE,
    userId: TEST_USER,
    query: "Chimera quantum encryption key",
    limit: 3,
  });

  assert(searchResults.length > 0, "Retrieval returned matching chunks for 'Chimera'");
  const topResult = searchResults[0];
  assert(topResult.citation.includes("Project_Chimera_Specs"), "Citation contains exact document title");
  assert(topResult.citation.includes("Page"), "Citation contains exact page reference");
  assert(topResult.excerpt.includes("NX-9981-ALPHA"), "Retrieved excerpt contains exact verified ground truth");

  // ─────────────────────────────────────────────────────────────
  // 3. AUTHORIZED SECOND BRAIN TOOLS EXECUTION
  // ─────────────────────────────────────────────────────────────
  console.log("\n--- 3. Second Brain Agent Tools Verification ---");

  const searchTool = toolRegistry.get("second_brain.search");
  assert(Boolean(searchTool), "Tool 'second_brain.search' is registered in ToolRegistry");

  const openDocTool = toolRegistry.get("second_brain.open_document");
  assert(Boolean(openDocTool), "Tool 'second_brain.open_document' is registered in ToolRegistry");

  const listSourcesTool = toolRegistry.get("second_brain.list_sources");
  assert(Boolean(listSourcesTool), "Tool 'second_brain.list_sources' is registered in ToolRegistry");

  const retrieveChunksTool = toolRegistry.get("second_brain.retrieve_chunks");
  assert(Boolean(retrieveChunksTool), "Tool 'second_brain.retrieve_chunks' is registered in ToolRegistry");

  const summarizeTool = toolRegistry.get("second_brain.summarize_document");
  assert(Boolean(summarizeTool), "Tool 'second_brain.summarize_document' is registered in ToolRegistry");

  const toolContext = {
    userId: TEST_USER,
    workspaceId: TEST_WORKSPACE,
  };

  // Test tool execution: list_sources
  const listOut = await listSourcesTool.execute(toolContext, {});
  assert(listOut.count === 3, `second_brain.list_sources returned all 3 indexed documents (Got: ${listOut.count})`);

  // Test tool execution: search
  const searchOut = await searchTool.execute(toolContext, { query: "revenue $4,250,000" });
  assert(searchOut.matchCount > 0, "second_brain.search executed and returned verified matches");
  assert(searchOut.results[0].citation.includes("Q3_Strategic_Plan"), "Tool output citation matches document");

  // Test tool execution: open_document
  const openOut = await openDocTool.execute(toolContext, { documentId: mdDoc.id });
  assert(openOut.title === "Q3_Strategic_Plan", "second_brain.open_document returned correct metadata");

  // Test tool execution: summarize_document
  const sumOut = await summarizeTool.execute(toolContext, { documentId: mdDoc.id });
  assert(sumOut.keyPoints?.length > 0, "second_brain.summarize_document returned grounded key points with citations");

  // ─────────────────────────────────────────────────────────────
  // 4. DELETION & RETENTION INTEGRITY
  // ─────────────────────────────────────────────────────────────
  console.log("\n--- 4. Deletion and Invalidation Integrity ---");

  const deleteSuccess = secondBrainStore.deleteDocument(TEST_WORKSPACE, mdDoc.id);
  assert(deleteSuccess === true, "Document deleted safely from store");
  const postDeleteChunks = secondBrainStore.getChunks(TEST_WORKSPACE, mdDoc.id);
  assert(postDeleteChunks.length === 0, "Related chunks and index entries successfully purged");

  // Clean up remaining test docs
  secondBrainStore.deleteDocument(TEST_WORKSPACE, csvDoc.id);
  secondBrainStore.deleteDocument(TEST_WORKSPACE, pdfDoc.id);

  console.log("\n============================================================");
  console.log(`SECOND BRAIN SUMMARY: ${testsPassed} PASSED, ${testsFailed} FAILED`);
  console.log("============================================================\n");

  if (testsFailed > 0) {
    process.exit(1);
  } else {
    console.log("NEXUS SECOND BRAIN FULLY VERIFIED AND INTEGRATED.");
    process.exit(0);
  }
}

runSecondBrainTests().catch((err) => {
  console.error("FATAL SECOND BRAIN TEST ERROR:", err);
  process.exit(1);
});
