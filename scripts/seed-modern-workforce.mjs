import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient({
  datasources: {
    db: {
      url: process.env.DATABASE_URL || "file:./nexus.db",
    },
  },
});

const MODERN_AGENTS = [
  {
    key: "general",
    name: "NEXUS General",
    shortDescription: "Autonomous operational agent for executive triage, problem decomposition, and multi-domain execution",
    longDescription: "Orchestrates complex multi-domain operational tasks across business workflows. Evaluates user intent, breaks down compound workflows into structured subtasks, and synthesizes outputs from specialized neural agents.",
    category: "BUSINESS",
    workspaceType: "BOTH",
    status: "ACTIVE",
    version: "2.1.0",
    visualSignature: "#00E5FF",
    capabilities: ["Task Decomposition", "Operational Synthesis", "Cross-Domain Reasoning", "Context Summarization"],
  },
  {
    key: "social_media",
    name: "NEXUS Social Media",
    shortDescription: "Account & competitor auditor, viral content ideator, hook architect, and multi-platform post drafter",
    longDescription: "Analyzes social media accounts (X/Twitter, LinkedIn, Instagram, TikTok, YouTube) for engagement benchmarks and audience bottlenecks. Generates high-converting content angles, psychological hooks, and publication-ready copy with tailored hashtag architectures.",
    category: "BUSINESS",
    workspaceType: "BOTH",
    status: "ACTIVE",
    version: "2.4.0",
    visualSignature: "#E040FB",
    capabilities: [
      "Account Audit & Heuristics",
      "Viral Hook Architecture",
      "Multi-Platform Content Ideation",
      "Post Drafting & Format Optimization",
      "Audience Persona Targeting",
      "Hashtag & SEO Architecture",
    ],
  },
  {
    key: "code",
    name: "NEXUS Code",
    shortDescription: "Software engineering agent for architecture review, bug diagnostics, pull requests, and automated refactoring",
    longDescription: "Analyzes source code repositories, diagnoses runtime errors, drafts pull requests, reviews code quality, and writes production-ready solutions across TypeScript, Python, Go, and SQL.",
    category: "BUSINESS",
    workspaceType: "BOTH",
    status: "ACTIVE",
    version: "2.5.0",
    visualSignature: "#69F0AE",
    capabilities: ["Bug Diagnostics", "Code Generation", "Refactoring", "GitHub Integration", "Syntax Validation"],
  },
  {
    key: "research",
    name: "NEXUS Research",
    shortDescription: "Deep web intelligence, market analysis, competitor reconnaissance, and trend synthesis",
    longDescription: "Conducts systematic research on industries, competitors, and emerging technologies. Extracts verified findings, compares pricing models, analyzes customer feedback, and compiles executive briefs.",
    category: "BUSINESS",
    workspaceType: "BOTH",
    status: "ACTIVE",
    version: "2.2.0",
    visualSignature: "#FFD700",
    capabilities: ["Deep Research", "Market Intelligence", "Competitor Benchmarking", "Executive Briefing"],
  },
  {
    key: "browser",
    name: "NEXUS Browser",
    shortDescription: "Live web navigation, DOM extraction, webpage synthesis, and real-time site monitoring",
    longDescription: "Navigates live websites, captures DOM state, extracts structured information from tables and articles, monitors pricing and site changes, and returns clean markdown deliverables.",
    category: "BUSINESS",
    workspaceType: "BOTH",
    status: "ACTIVE",
    version: "1.9.0",
    visualSignature: "#40C4FF",
    capabilities: ["Live Web Browsing", "DOM Extraction", "Site Auditing", "Article Parsing"],
  },
  {
    key: "data",
    name: "NEXUS Data",
    shortDescription: "Quantitative modeling, spreadsheet analytics, SQL generation, and trend forecasting",
    longDescription: "Processes structured data, evaluates formulas deterministically, identifies growth trends, correlates financial metrics, and produces executive data visualizations and tables.",
    category: "BUSINESS",
    workspaceType: "BUSINESS",
    status: "ACTIVE",
    version: "2.0.0",
    visualSignature: "#536DFE",
    capabilities: ["Statistical Modeling", "Safe Math Evaluation", "Financial Modeling", "Data Cleaning"],
  },
  {
    key: "creative",
    name: "NEXUS Creative",
    shortDescription: "Brand copywriter, storytelling architect, email sequence designer, and ad creative strategist",
    longDescription: "Writes compelling brand stories, website headlines, email marketing sequences, product launches, and high-converting advertisements based on buyer psychology.",
    category: "BUSINESS",
    workspaceType: "BOTH",
    status: "ACTIVE",
    version: "2.1.0",
    visualSignature: "#FF6E40",
    capabilities: ["Brand Storytelling", "High-Converting Copywriting", "Email Sequences", "Ad Creative Ideation"],
  },
  {
    key: "communication",
    name: "NEXUS Communication",
    shortDescription: "Executive inbox triage, message drafting, meeting preparation, and sentiment analysis",
    longDescription: "Triage urgent incoming emails, summarizes lengthy threads, drafts polished executive responses, prepares meeting agendas, and ensures zero critical messages slip through.",
    category: "PERSONAL",
    workspaceType: "BOTH",
    status: "ACTIVE",
    version: "2.0.0",
    visualSignature: "#00E676",
    capabilities: ["Inbox Triage", "Email Drafting", "Meeting Prep", "Tone Polishing"],
  },
  {
    key: "files",
    name: "NEXUS Files",
    shortDescription: "Document parsing, contract summarization, PDF extraction, and knowledge vault organizer",
    longDescription: "Extracts key clauses from contracts, ingests PDFs and slide decks into local memory, indexes company knowledge, and answers questions with precise citations.",
    category: "PERSONAL",
    workspaceType: "BOTH",
    status: "ACTIVE",
    version: "1.8.0",
    visualSignature: "#FFAB40",
    capabilities: ["PDF Extraction", "Knowledge Indexing", "Contract Clause Analysis", "Document Search"],
  },
  {
    key: "automation",
    name: "NEXUS Automation",
    shortDescription: "Workflow triggers, tool chaining, scheduled jobs, and cross-connector automation",
    longDescription: "Designs and triggers reliable multi-step workflows. Connects calendar invites to meeting prep, CRM updates to Slack alerts, and external webhooks to internal memory records.",
    category: "BUSINESS",
    workspaceType: "BUSINESS",
    status: "ACTIVE",
    version: "2.2.0",
    visualSignature: "#EA80FC",
    capabilities: ["Tool Chaining", "Trigger Automation", "Webhook Handling", "Scheduled Workflows"],
  },
];

async function main() {
  console.log("Upserting Modern Intelligent Agent Definitions...");
  for (const def of MODERN_AGENTS) {
    const upserted = await prisma.agentDefinition.upsert({
      where: { key: def.key },
      create: {
        key: def.key,
        name: def.name,
        shortDescription: def.shortDescription,
        longDescription: def.longDescription,
        category: def.category,
        workspaceType: def.workspaceType,
        status: def.status,
        version: def.version,
        visualSignature: def.visualSignature,
        capabilities: JSON.stringify(def.capabilities),
      },
      update: {
        name: def.name,
        shortDescription: def.shortDescription,
        longDescription: def.longDescription,
        category: def.category,
        workspaceType: def.workspaceType,
        status: def.status,
        version: def.version,
        visualSignature: def.visualSignature,
        capabilities: JSON.stringify(def.capabilities),
      },
    });
    console.log(`- Upserted: ${upserted.key} (${upserted.name})`);
  }

  const workspaces = await prisma.workspace.findMany();
  console.log(`Deploying modern workforce across ${workspaces.length} workspaces...`);

  const fallbackUser = await prisma.user.findFirst({ select: { id: true } });
  const defaultUserId = fallbackUser?.id || "";

  for (const ws of workspaces) {
    const member = await prisma.workspaceMember.findFirst({
      where: { workspaceId: ws.id },
      select: { userId: true },
    });
    const userId = member?.userId || defaultUserId;
    if (!userId) continue;

    for (const def of MODERN_AGENTS) {
      try {
        const dbDef = await prisma.agentDefinition.findUnique({ where: { key: def.key } });
        if (!dbDef) continue;

        const entitlement = await prisma.agentEntitlement.upsert({
          where: {
            workspaceId_agentDefinitionId: {
              workspaceId: ws.id,
              agentDefinitionId: dbDef.id,
            },
          },
          create: {
            workspaceId: ws.id,
            agentDefinitionId: dbDef.id,
            status: "ACTIVE",
            source: "CUSTOM_QUOTE",
            grantedBy: "system_starter",
            grantedAt: new Date(),
            startsAt: new Date(),
            notes: "NEXUS Core Intelligent Agent",
          },
          update: {
            status: "ACTIVE",
          },
        });

        const existingDep = await prisma.agentDeployment.findFirst({
          where: {
            workspaceId: ws.id,
            agentDefinitionId: dbDef.id,
          },
        });

        if (!existingDep) {
          await prisma.agentDeployment.create({
            data: {
              workspaceId: ws.id,
              agentDefinitionId: dbDef.id,
              entitlementId: entitlement.id,
              deployedById: userId,
              displayName: dbDef.name,
              status: "DEPLOYED",
              deployedAt: new Date(),
            },
          });
          console.log(`  + Deployed ${dbDef.name} into ${ws.name} (${ws.id})`);
        } else if (existingDep.status === "RETIRED") {
          await prisma.agentDeployment.update({
            where: { id: existingDep.id },
            data: { status: "DEPLOYED", retiredAt: null },
          });
        }
      } catch (depErr) {
        // Skip individual failure
      }
    }
  }

  console.log("Modern workforce successfully deployed and active!");
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
