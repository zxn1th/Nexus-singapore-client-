/**
 * NEXUS 51 Autonomous AI Workforce — Domain-Specific Test Queries & Presets
 * Directly inspired by https://github.com/Shubhamsaboo/awesome-llm-apps
 * Provides distinct, realistic test actions, workflow runners, and API dependencies for each of the 51 deployed agents.
 */

export interface AgentTestConfig {
  agentKey: string;
  category: "BUSINESS" | "PERSONAL";
  awesomeLlmAppPattern: string;
  apiKeysRequired?: Array<{
    id: string;
    label: string;
    placeholder: string;
    helperText: string;
    isSecret: boolean;
  }>;
  testActions: Array<{
    id: string;
    label: string;
    prompt: string;
    description: string;
  }>;
  workflowPresets: Array<{
    id: string;
    title: string;
    prompt: string;
  }>;
}

export const AGENT_TEST_CONFIGS: Record<string, AgentTestConfig> = {
  // 1. NEXUS General
  general: {
    agentKey: "general",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Multi-Agent Orchestrator & Autonomous Supervisor (awesome-llm-apps/multi-agent)",
    apiKeysRequired: [
      { id: "model_api_key", label: "Primary Model Key", placeholder: "sk-...", helperText: "OpenAI, Anthropic, or NVIDIA NIM", isSecret: true },
    ],
    testActions: [
      {
        id: "gen-1",
        label: 'Test 1: "Multi-Goal Briefing"',
        prompt: "Synthesize our quarterly engineering milestones with customer support escalations into an executive briefing.",
        description: "Verifies cross-domain reasoning, executive summarization, and strategic alignment.",
      },
      {
        id: "gen-2",
        label: 'Test 2: "Task Decomposition"',
        prompt: "Deconstruct launching an enterprise SOC2 audit into 5 parallel worker sub-tasks with assigned deliverables.",
        description: "Tests autonomous planning and sub-agent task distribution.",
      },
      {
        id: "gen-3",
        label: 'Test 3: "Operational Health Check"',
        prompt: "Report current workspace tenancy boundaries, memory mesh accessibility, and operational core latency.",
        description: "Validates system self-inspection and workspace runtime state.",
      },
    ],
    workflowPresets: [
      { id: "w-gen-1", title: "Compile Executive Operational Briefing", prompt: "Synthesize operational updates, open blockers, and high-priority cross-functional initiatives for leadership." },
      { id: "w-gen-2", title: "Deconstruct Multi-Phase Product Initiative", prompt: "Decompose launching our new enterprise offering into distinct engineering, marketing, and legal milestones." },
      { id: "w-gen-3", title: "Audit Cross-Department Workflow Bottlenecks", prompt: "Identify operational dependencies causing delivery latency and formulate remediation playbooks." },
      { id: "w-gen-4", title: "Formulate Incident Post-Mortem Action Plan", prompt: "Conduct root cause synthesis for the recent deployment regression and outline preventive controls." },
    ],
  },

  // 2. NEXUS Social Media
  "nexus-social-media": {
    agentKey: "nexus-social-media",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Agent-Reach Social Intelligence & Content Factory (Agent-Reach / awesome-llm-apps)",
    apiKeysRequired: [
      { id: "instagram_token", label: "Instagram Access Token / Cookie", placeholder: "IGQ...", helperText: "Instagram Graph API token or session cookie for Reels & hashtag analytics", isSecret: true },
      { id: "youtube_api_key", label: "YouTube Data API Key", placeholder: "AIzaSy...", helperText: "Enables metadata, view metrics, and captions extraction", isSecret: true },
      { id: "twitter_bearer", label: "Twitter / X Bearer Token", placeholder: "AAAAAAAAAAAAAAAAAAAAA...", helperText: "X v2 API bearer token for tweet scraping and viral thread analytics", isSecret: true },
      { id: "reddit_client_id", label: "Reddit Client ID & Secret", placeholder: "Client ID : Secret", helperText: "Reddit API for niche subreddit trend discovery", isSecret: true },
    ],
    testActions: [
      {
        id: "soc-1",
        label: 'Test 1: "7-Day Content Calendar"',
        prompt: "Create a 7-day multi-platform publishing calendar for AI coding tools covering Instagram, YouTube Shorts, and Twitter.",
        description: "Tests multi-channel calendar generation, optimal time windows, and complete post drafts.",
      },
      {
        id: "soc-2",
        label: 'Test 2: "10-Min YouTube Teleprompter Script"',
        prompt: "Write a complete 10-minute teleprompter YouTube script on 'How Autonomous AI Agents Actually Work in 2026' with B-roll cues.",
        description: "Verifies long-form teleprompter script formatting, retention hooks, and timing beats.",
      },
      {
        id: "soc-3",
        label: 'Test 3: "Viral Instagram Reels Package"',
        prompt: "Generate 5 viral Instagram Reels hooks, 45-second scripts, and caption formulations for SaaS developers.",
        description: "Validates short-form viral scriptwriting, visual cues, and hashtag optimization.",
      },
    ],
    workflowPresets: [
      { id: "w-soc-1", title: "Produce 7-Day Multi-Platform Social Calendar", prompt: "Build a structured 7-day publishing schedule across Instagram, YouTube Shorts, and X with complete draft captions and hooks." },
      { id: "w-soc-2", title: "Draft 10-Minute YouTube Teleprompter Script", prompt: "Write an end-to-end video script with duration markers, retention hooks, teleprompter text, and visual directions." },
      { id: "w-soc-3", title: "Audit Competitor Social Media Gaps", prompt: "Audit top competitor accounts in our niche, analyze recurring themes, and pinpoint our top 3 content differentiation opportunities." },
      { id: "w-soc-4", title: "Generate 7 Viral Reels & Shorts Scripts", prompt: "Produce 7 high-retention short-form scripts with 3 hook variations each, scene-by-scene instructions, and on-screen text." },
    ],
  },

  // Alias for social_media
  social_media: {
    agentKey: "social_media",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Agent-Reach Social Intelligence & Content Factory",
    apiKeysRequired: [
      { id: "instagram_token", label: "Instagram Access Token / Cookie", placeholder: "IGQ...", helperText: "Instagram Graph API token or session cookie for Reels & hashtag analytics", isSecret: true },
      { id: "youtube_api_key", label: "YouTube Data API Key", placeholder: "AIzaSy...", helperText: "Enables metadata, view metrics, and captions extraction", isSecret: true },
      { id: "twitter_bearer", label: "Twitter / X Bearer Token", placeholder: "AAAAAAAAAAAAAAAAAAAAA...", helperText: "X v2 API bearer token for tweet scraping and viral thread analytics", isSecret: true },
    ],
    testActions: [
      {
        id: "soc-alt-1",
        label: 'Test 1: "7-Day Content Calendar"',
        prompt: "Create a 7-day multi-platform publishing calendar for AI coding tools covering Instagram, YouTube Shorts, and Twitter.",
        description: "Tests multi-channel calendar generation, optimal time windows, and complete post drafts.",
      },
      {
        id: "soc-alt-2",
        label: 'Test 2: "10-Min YouTube Script"',
        prompt: "Write a complete 10-minute teleprompter YouTube script on 'How Autonomous AI Agents Actually Work in 2026' with B-roll cues.",
        description: "Verifies long-form teleprompter script formatting, retention hooks, and timing beats.",
      },
      {
        id: "soc-alt-3",
        label: 'Test 3: "Viral Instagram Hooks"',
        prompt: "Generate 5 viral Instagram Reels hooks, 45-second scripts, and caption formulations for SaaS developers.",
        description: "Validates short-form viral scriptwriting, visual cues, and hashtag optimization.",
      },
    ],
    workflowPresets: [
      { id: "w-soc-alt-1", title: "Produce 7-Day Multi-Platform Social Calendar", prompt: "Build a structured 7-day publishing schedule across Instagram, YouTube Shorts, and X with complete draft captions and hooks." },
      { id: "w-soc-alt-2", title: "Draft 10-Minute YouTube Teleprompter Script", prompt: "Write an end-to-end video script with duration markers, retention hooks, teleprompter text, and visual directions." },
      { id: "w-soc-alt-3", title: "Audit Competitor Social Media Gaps", prompt: "Audit top competitor accounts in our niche, analyze recurring themes, and pinpoint our top 3 content differentiation opportunities." },
      { id: "w-soc-alt-4", title: "Generate 7 Viral Reels & Shorts Scripts", prompt: "Produce 7 high-retention short-form scripts with 3 hook variations each, scene-by-scene instructions, and on-screen text." },
    ],
  },

  // 3. NEXUS Code
  code: {
    agentKey: "code",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Autonomous Software Engineering & Code Review (awesome-llm-apps/advanced_coding_agents)",
    apiKeysRequired: [
      { id: "github_pat", label: "GitHub Personal Access Token", placeholder: "ghp_...", helperText: "Token with repo and pull_request scopes", isSecret: true },
    ],
    testActions: [
      {
        id: "code-1",
        label: 'Test 1: "Review Pull Request Diff"',
        prompt: "Review a Next.js App Router API route for memory leaks, missing error boundaries, and unauthenticated endpoints.",
        description: "Performs static security analysis and edge-case bug detection.",
      },
      {
        id: "code-2",
        label: 'Test 2: "Refactor to Pure Functions"',
        prompt: "Refactor an asynchronous data fetching and cache invalidation sequence into modular, testable pure functions.",
        description: "Evaluates architectural clean code generation and separation of concerns.",
      },
      {
        id: "code-3",
        label: 'Test 3: "Generate Vitest Test Suite"',
        prompt: "Write a comprehensive Vitest unit test suite with 100% boundary condition coverage for token bucket rate limiting.",
        description: "Verifies automated test harness generation and mock construction.",
      },
    ],
    workflowPresets: [
      { id: "w-code-1", title: "Audit Codebase for Security & Performance Leaks", prompt: "Scan core API routes and components for memory leaks, N+1 queries, unhandled errors, and insecure dependencies." },
      { id: "w-code-2", title: "Refactor Monolithic Handler into Clean Architecture", prompt: "Decompose a heavy endpoint into decoupled domain services, validators, and database repositories." },
      { id: "w-code-3", title: "Generate Comprehensive Unit & Integration Tests", prompt: "Write end-to-end test specs covering happy paths, network dropouts, rate limits, and invalid inputs." },
      { id: "w-code-4", title: "Formulate Strangler Fig Migration Blueprint", prompt: "Map out a zero-downtime migration strategy to replace deprecated libraries with modern primitives." },
    ],
  },

  // 4. NEXUS Research
  research: {
    agentKey: "research",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Deep Web Research & Fact Synthesis (awesome-llm-apps/deep_research)",
    apiKeysRequired: [
      { id: "serper_api_key", label: "Serper / Google Search Key", placeholder: "api_key_...", helperText: "Real-time Google SERP scraping", isSecret: true },
      { id: "tavily_api_key", label: "Tavily Search API Key", placeholder: "tvly-...", helperText: "Tavily AI research engine API", isSecret: true },
    ],
    testActions: [
      {
        id: "res-1",
        label: 'Test 1: "Competitive Landscape Matrix"',
        prompt: "Conduct deep competitive research on top autonomous coding agents in 2026, comparing architecture, latency, and pricing.",
        description: "Validates multi-source web intelligence, comparative matrix formatting, and factual citations.",
      },
      {
        id: "res-2",
        label: 'Test 2: "Regulatory Compliance Synthesis"',
        prompt: "Research European AI Act compliance requirements for enterprise automated decision systems and summarize key obligations.",
        description: "Tests legal and regulatory document synthesis and risk scoring.",
      },
      {
        id: "res-3",
        label: 'Test 3: "Technical Paper Abstract Breakdown"',
        prompt: "Synthesize the core contributions, architectural diagrams, and experimental benchmarks of the DeepSeek-R1 paper.",
        description: "Verifies technical literature comprehension and algorithm summarization.",
      },
    ],
    workflowPresets: [
      { id: "w-res-1", title: "Conduct Comprehensive Market Landscape Research", prompt: "Synthesize market dynamics, leading providers, customer sentiment, and 5-year growth projections." },
      { id: "w-res-2", title: "Perform Deep Competitor Benchmarking Matrix", prompt: "Compare our capabilities against top 4 competitors across feature completeness, pricing, and infrastructure." },
      { id: "w-res-3", title: "Investigate Emerging Regulatory Compliance Standards", prompt: "Analyze statutory requirements affecting autonomous AI deployments and formulate risk mitigations." },
      { id: "w-res-4", title: "Synthesize Breakthrough Research Papers", prompt: "Extract novel reasoning architectures and mathematical proofs from recently published technical pre-prints." },
    ],
  },

  // 5. NEXUS Browser
  browser: {
    agentKey: "browser",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Live Web Inspection & DOM Automation (awesome-llm-apps/browser_use)",
    apiKeysRequired: [
      { id: "browserbase_key", label: "Browserbase / Scraper API Key", placeholder: "bb_...", helperText: "Headless browser cloud execution", isSecret: true },
    ],
    testActions: [
      {
        id: "brw-1",
        label: 'Test 1: "Scrape Structured Table Data"',
        prompt: "Inspect the pricing table on https://vercel.com/pricing and extract plan tiers, included build minutes, and seat costs.",
        description: "Verifies DOM navigation, CSS selector extraction, and structured JSON parsing.",
      },
      {
        id: "brw-2",
        label: 'Test 2: "Validate Open Graph & Meta Tags"',
        prompt: "Audit https://nextjs.org for meta descriptions, OpenGraph image tags, canonical URLs, and schema markup.",
        description: "Tests live HTML head tag inspection and SEO metadata sanity checking.",
      },
      {
        id: "brw-3",
        label: 'Test 3: "Simulate Checkout User Flow"',
        prompt: "Outline the DOM element selectors and click events needed to test an e-commerce checkout funnel from cart to confirmation.",
        description: "Validates headless browser step simulation and navigation path construction.",
      },
    ],
    workflowPresets: [
      { id: "w-brw-1", title: "Inspect Live Target Website DOM & Extract Key Data", prompt: "Scrape high-priority tables, hero copy, and pricing options from the target URL into clean structured tables." },
      { id: "w-brw-2", title: "Audit Webpage Performance & SEO Headers", prompt: "Evaluate Core Web Vitals indicators, JSON-LD structured data, and OpenGraph tags for search optimization." },
      { id: "w-brw-3", title: "Monitor Competitor Landing Page Changes", prompt: "Detect copy revisions, headline AB tests, and CTA shifts on key competitor websites." },
      { id: "w-brw-4", title: "Map Out User Journey Navigation Automation", prompt: "Synthesize exact DOM interactive paths and assertion checkpoints for multi-step browser validation." },
    ],
  },

  // 6. NEXUS Data
  data: {
    agentKey: "data",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Financial & Quantitative Data Analyst (awesome-llm-apps/data_analyst)",
    apiKeysRequired: [
      { id: "fmp_api_key", label: "FinancialModelingPrep Key", placeholder: "fmp_...", helperText: "Financial statements and earnings data", isSecret: true },
    ],
    testActions: [
      {
        id: "data-1",
        label: 'Test 1: "SaaS Cohort Retention Analysis"',
        prompt: "Calculate Net Revenue Retention (NRR) and logo churn across 12 monthly cohorts given initial ARR of $2M and 15% expansion.",
        description: "Verifies quantitative math, recurring revenue modeling, and cohort decay formulas.",
      },
      {
        id: "data-2",
        label: 'Test 2: "Anomaly Detection in Payment Records"',
        prompt: "Analyze a set of 50 transaction records, identify transactions with z-score > 2.5, and flag potential fraudulent amounts.",
        description: "Tests statistical outlier detection, mean/standard deviation math, and risk categorization.",
      },
      {
        id: "data-3",
        label: 'Test 3: "Revenue Forecast & Runaway Model"',
        prompt: "Model monthly runway for a startup with $1.4M cash, $85K burn, and 8% MoM revenue growth over the next 18 months.",
        description: "Validates compounding cash flow projections and zero-cash date modeling.",
      },
    ],
    workflowPresets: [
      { id: "w-data-1", title: "Model 24-Month Financial Runway & Burn Scenario", prompt: "Calculate revenue milestones, burn multiple, and runway duration across best, expected, and worst-case conditions." },
      { id: "w-data-2", title: "Analyze Customer Churn & Cohort Retention", prompt: "Evaluate cohort expansion rates, identify churn cliff points, and formulate retention interventions." },
      { id: "w-data-3", title: "Perform Statistical Anomaly Detection on Transactions", prompt: "Inspect financial records for irregular roundings, outlier volume spikes, and unusual supplier billing patterns." },
      { id: "w-data-4", title: "Synthesize Executive KPI Scorecard", prompt: "Aggregate CAC, LTV/CAC ratio, payback period, and gross margin into a clean board-ready dashboard." },
    ],
  },

  // 7. NEXUS Creative
  creative: {
    agentKey: "creative",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Brand Storyteller & Copywriting Engine (awesome-llm-apps/creative_agent)",
    testActions: [
      {
        id: "crt-1",
        label: 'Test 1: "Product Positioning Framework"',
        prompt: "Craft an April Dunford positioning statement and 3 contrasting brand pillars for a zero-knowledge cloud database.",
        description: "Verifies brand narrative strategy, differentiation angles, and category creation.",
      },
      {
        id: "crt-2",
        label: 'Test 2: "High-Converting Hero Copy"',
        prompt: "Write 4 variations of landing page hero copy (Headline, Subhead, CTA) using PAS, AIDA, and Curiosity frameworks.",
        description: "Tests conversion copywriting frameworks and tone adaptation.",
      },
      {
        id: "crt-3",
        label: 'Test 3: "Launch Video Storyboard Narrative"',
        prompt: "Draft a 60-second cinematic voiceover script and visual storyboard for our developer tool launch.",
        description: "Validates audio-visual pacing, emotional arcs, and creative direction.",
      },
    ],
    workflowPresets: [
      { id: "w-crt-1", title: "Develop Comprehensive Brand Narrative & Pillars", prompt: "Formulate market positioning, core company narrative, and distinctive voice guidelines." },
      { id: "w-crt-2", title: "Draft High-Converting Landing Page Copy Variations", prompt: "Produce compelling hero copy, feature benefit descriptions, and objection-busting FAQs." },
      { id: "w-crt-3", title: "Create Multi-Touch Ad Campaign Concepts", prompt: "Brainstorm 5 ad angles across pain-agitate-solve, aspirational transformation, and contrarian points of view." },
      { id: "w-crt-4", title: "Storyboard Cinematic Product Teaser Video", prompt: "Structure voiceover dialogue, audio effects, and visual scene descriptions for a 90-second launch film." },
    ],
  },

  // 8. NEXUS Communication
  communication: {
    agentKey: "communication",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Stakeholder Communications & Inbox Triage (awesome-llm-apps/email_assistant)",
    apiKeysRequired: [
      { id: "google_oauth", label: "Google Workspace Gmail", placeholder: "Configured via Integrations", helperText: "Authorizes read/draft access for Gmail", isSecret: false },
    ],
    testActions: [
      {
        id: "com-1",
        label: 'Test 1: "Enterprise Renewal Negotiation"',
        prompt: "Draft an empathetic yet firm renewal response to an enterprise customer requesting a 30% discount on a 3-year contract.",
        description: "Verifies high-stakes commercial negotiation, value anchoring, and professional diplomacy.",
      },
      {
        id: "com-2",
        label: 'Test 2: "Incident Crisis Communication"',
        prompt: "Draft a transparent status update to enterprise customers during an unexpected 45-minute database read outage.",
        description: "Tests crisis management, SLA explanation, and customer trust preservation.",
      },
      {
        id: "com-3",
        label: 'Test 3: "Executive Investor Update"',
        prompt: "Draft our monthly shareholder email summarizing $180K MRR (+12%), 3 enterprise deals closed, and current engineering priorities.",
        description: "Validates structured investor reporting and executive brevity.",
      },
    ],
    workflowPresets: [
      { id: "w-com-1", title: "Draft Monthly Shareholder & Investor Update", prompt: "Synthesize revenue metrics, customer milestones, team additions, and strategic asks into an executive update." },
      { id: "w-com-2", title: "Compose Enterprise Contract Negotiation Email", prompt: "Frame contract terms and multi-year commitments to maximize expansion value while honoring client budget constraints." },
      { id: "w-com-3", title: "Draft Transparent Crisis Service Advisory", prompt: "Communicate service disruption root cause, remediation steps, and credit policies with calm accountability." },
      { id: "w-com-4", title: "Formulate 4-Step Outbound Executive Follow-Up", prompt: "Create a polite multi-touch follow-up cadence that adds incremental value without being pushy." },
    ],
  },

  // 9. NEXUS Files
  files: {
    agentKey: "files",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Multi-Modal Document Processing & RAG (awesome-llm-apps/rag_agent)",
    testActions: [
      {
        id: "fil-1",
        label: 'Test 1: "Extract Key Clauses from MSA PDF"',
        prompt: "Extract indemnification caps, governing law, IP assignment clauses, and termination notice windows from standard vendor MSAs.",
        description: "Verifies PDF document ingestion, legal clause parsing, and risk highlighting.",
      },
      {
        id: "fil-2",
        label: 'Test 2: "Synthesize 100-Page Technical Spec"',
        prompt: "Summarize a 100-page cloud architecture specification into a 2-page decision memo for engineering leadership.",
        description: "Tests hierarchical document summarization and architectural distillation.",
      },
      {
        id: "fil-3",
        label: 'Test 3: "Organize Drive Folder Taxonomy"',
        prompt: "Design an optimized cloud document taxonomy for an enterprise with Legal, Finance, Engineering, and Marketing assets.",
        description: "Validates digital file repository structuring and access permission hierarchies.",
      },
    ],
    workflowPresets: [
      { id: "w-fil-1", title: "Extract Key Commercial Clauses from Contract PDFs", prompt: "Extract liability caps, termination clauses, data protection provisions, and payment terms into a summary table." },
      { id: "w-fil-2", title: "Synthesize Lengthy Specification into Decision Memo", prompt: "Distill voluminous documentation into architectural choices, trade-offs, and critical path dependencies." },
      { id: "w-fil-3", title: "Design Cloud Drive Repository Taxonomy", prompt: "Structure folders, standardized naming conventions, and role-based permissions across corporate storage." },
      { id: "w-fil-4", title: "Audit Document Retention & Sensitive Data Exposure", prompt: "Identify records containing PII, expired contracts, and unencrypted credentials across company archives." },
    ],
  },

  // 10. NEXUS Automation
  automation: {
    agentKey: "automation",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Tool Orchestration & Webhook Pipelines (awesome-llm-apps/autonomous_workflow)",
    testActions: [
      {
        id: "aut-1",
        label: 'Test 1: "Build Customer Onboarding Pipeline"',
        prompt: "Design an automated execution DAG connecting Stripe webhook, CRM deal creation, Slack alert, and Welcome email delivery.",
        description: "Verifies multi-step tool orchestration, event triggers, and failure retry logic.",
      },
      {
        id: "aut-2",
        label: 'Test 2: "Formulate Dead-Letter Queue Policy"',
        prompt: "Design a fault-tolerant dead-letter queue (DLQ) retry and alert architecture for automated background worker jobs.",
        description: "Tests distributed systems reliability, idempotency keys, and exponential backoff.",
      },
      {
        id: "aut-3",
        label: 'Test 3: "Sync GitHub Issues to Sprint Tracker"',
        prompt: "Define the JSON payload transformation and webhook rules to sync GitHub labels with an internal sprint backlog.",
        description: "Validates API payload mapping, state machines, and webhook validation.",
      },
    ],
    workflowPresets: [
      { id: "w-aut-1", title: "Architect Event-Driven Onboarding Workflow", prompt: "Design automated triggers connecting billing, CRM creation, access provisioning, and welcome communications." },
      { id: "w-aut-2", title: "Implement Idempotent Dead-Letter Queue Mechanism", prompt: "Formulate backoff schedules, alerting thresholds, and replay mechanisms for failed worker tasks." },
      { id: "w-aut-3", title: "Automate Bidirectional GitHub and Sprint Backlog Sync", prompt: "Map issue lifecycle states, tag synchronizations, and milestone updates between Git and project management." },
      { id: "w-aut-4", title: "Build Scheduled Data Backup & Compliance Snapshot Pipeline", prompt: "Structure automated daily database sanitization, encrypted S3 archiving, and audit log verification." },
    ],
  },

  // 11. Operations Specialist
  operations: {
    agentKey: "operations",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Autonomous Operations Coordinator (awesome-llm-apps/business_ops)",
    testActions: [
      {
        id: "ops-1",
        label: 'Test 1: "Cross-System Exception Audit"',
        prompt: "Scan our delivery pipelines and identify blockers where engineering handoffs to marketing are stalling launch dates.",
        description: "Verifies operational bottleneck detection and cross-functional coordination.",
      },
      {
        id: "ops-2",
        label: 'Test 2: "SOP Document Generation"',
        prompt: "Write a standard operating procedure (SOP) for customer data deletion requests under GDPR with role verification steps.",
        description: "Tests regulatory SOP drafting and operational compliance enforcement.",
      },
      {
        id: "ops-3",
        label: 'Test 3: "Vendor SLA Performance Review"',
        prompt: "Evaluate our third-party infrastructure providers against our 99.95% uptime SLA and calculate refund credit eligibility.",
        description: "Validates SLA contract math, service level monitoring, and dispute formulation.",
      },
    ],
    workflowPresets: [
      { id: "w-ops-1", title: "Audit Operational Delivery Dependencies & Blockers", prompt: "Map out workflow handoffs across departments and identify process friction delaying deliverables." },
      { id: "w-ops-2", title: "Draft Enterprise Standard Operating Procedure (SOP)", prompt: "Create step-by-step operational workflows with role responsibilities, verification checks, and escalation paths." },
      { id: "w-ops-3", title: "Evaluate Third-Party Vendor SLA Adherence", prompt: "Calculate availability credits, review contract breaches, and prepare vendor performance notices." },
      { id: "w-ops-4", title: "Formulate Business Continuity & Disaster Recovery Plan", prompt: "Document recovery time objectives (RTO), communication trees, and system failover procedures." },
    ],
  },

  // 12. Sales Specialist
  sales: {
    agentKey: "sales",
    category: "BUSINESS",
    awesomeLlmAppPattern: "B2B Sales Pipeline & Deal Intelligence (awesome-llm-apps/sales_agent)",
    apiKeysRequired: [
      { id: "hubspot_token", label: "HubSpot / Salesforce API Key", placeholder: "pat-na1-...", helperText: "CRM pipeline read & deal update access", isSecret: true },
    ],
    testActions: [
      {
        id: "sal-1",
        label: 'Test 1: "Deal Closing Strategy"',
        prompt: "Formulate a closing plan for a $120K ARR deal stuck in security review with the prospective CTO.",
        description: "Verifies technical objection handling, champion enablement, and enterprise sales strategy.",
      },
      {
        id: "sal-2",
        label: 'Test 2: "Target Account ICP Scoring"',
        prompt: "Score 5 prospective enterprise accounts based on tech stack, recent funding, team size, and regulatory urgency.",
        description: "Tests account qualification frameworks (BANT/MEDDIC) and ICP prioritization.",
      },
      {
        id: "sal-3",
        label: 'Test 3: "Personalized Discovery Talk Track"',
        prompt: "Draft customized discovery questions for a VP of Engineering experiencing high cloud egress bills.",
        description: "Validates consultative selling talk tracks and value proposition alignment.",
      },
    ],
    workflowPresets: [
      { id: "w-sal-1", title: "Formulate Enterprise Deal Acceleration & Closing Plan", prompt: "Map buying committee stakeholders, address technical security concerns, and build mutual close plans." },
      { id: "w-sal-2", title: "Score Inbound & Outbound Pipeline Against MEDDIC", prompt: "Evaluate metrics, economic buyer engagement, decision criteria, and identified pain across active deals." },
      { id: "w-sal-3", title: "Generate Consultative Discovery Question Playbook", prompt: "Formulate open-ended diagnostic questions that uncover hidden operational costs and urgent timeline drivers." },
      { id: "w-sal-4", title: "Design High-Impact Competitive Win-Back Sequence", prompt: "Draft tailored outreach highlighting competitor outages or price hikes to re-engage stalled prospects." },
    ],
  },

  // 13. Executive Assistant
  executive_assistant: {
    agentKey: "executive_assistant",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Executive Schedule & Agenda Coordinator",
    testActions: [
      {
        id: "ea-1",
        label: 'Test 1: "Board Meeting Prep Packet"',
        prompt: "Compile an executive briefing packet for tomorrow's 9:00 AM Board of Directors meeting with key questions expected.",
        description: "Verifies executive briefing structure, agenda prioritization, and leadership prep.",
      },
      {
        id: "ea-2",
        label: 'Test 2: "Complex Calendar Conflict Triage"',
        prompt: "Resolve a double-booking conflict between a key client meeting, an investor catch-up, and an internal engineering sync.",
        description: "Tests calendar optimization, executive priority triage, and polite rescheduling diplomacy.",
      },
      {
        id: "ea-3",
        label: 'Test 3: "Meeting Action Item Extraction"',
        prompt: "Review transcript notes from the leadership quarterly offsite and produce an assigned action item checklist.",
        description: "Validates transcript synthesis, deadline assignment, and accountability tracking.",
      },
    ],
    workflowPresets: [
      { id: "w-ea-1", title: "Assemble Executive Meeting Briefing Packet", prompt: "Compile attendee backgrounds, meeting objectives, past discussion summaries, and recommended outcomes." },
      { id: "w-ea-2", title: "Triage & Optimize Executive Schedule", prompt: "Protect focus time blocks, balance external vs internal commitments, and resolve calendar collisions." },
      { id: "w-ea-3", title: "Extract Action Items & Follow-Up Deadlines", prompt: "Parse meeting dialogue into explicit deliverables, assigned owners, and milestone deadlines." },
      { id: "w-ea-4", title: "Draft Concise Executive Daily Digest", prompt: "Summarize today's mission-critical appointments, pending approvals, and urgent decisions into one brief memo." },
    ],
  },

  // 14. Finance Specialist
  finance: {
    agentKey: "finance",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Autonomous Financial Auditor & Reconciliation Engine",
    apiKeysRequired: [
      { id: "accounting_api_key", label: "QuickBooks / Xero API Key", placeholder: "xero_...", helperText: "General ledger reconciliation access", isSecret: true },
    ],
    testActions: [
      {
        id: "fin-1",
        label: 'Test 1: "Cash Burn & Runway Reconciliation"',
        prompt: "Reconcile last month's actual expenses ($142,300) against forecast ($130,000) and analyze budget variance drivers.",
        description: "Verifies accounting variance calculation, ledger classification, and burn reporting.",
      },
      {
        id: "fin-2",
        label: 'Test 2: "Vendor Payment Proposal Review"',
        prompt: "Review 4 incoming SaaS invoices ($18,500 total) for duplicate line items, tax accuracy, and contract match.",
        description: "Tests accounts payable verification, duplicate detection, and payment approval proposals.",
      },
      {
        id: "fin-3",
        label: 'Test 3: "Working Capital Optimization"',
        prompt: "Recommend 3 concrete adjustments to improve Days Sales Outstanding (DSO) from 58 days to under 35 days.",
        description: "Validates treasury management, working capital cycles, and collections policy.",
      },
    ],
    workflowPresets: [
      { id: "w-fin-1", title: "Reconcile Monthly Budget vs Actual Variances", prompt: "Analyze expenditure deviations, highlight departments exceeding budget caps, and model impact on runway." },
      { id: "w-fin-2", title: "Audit Incoming Invoices & Prepare Payment Proposal", prompt: "Verify invoice line items against purchase orders, identify billing discrepancies, and flag approvals." },
      { id: "w-fin-3", title: "Accelerate Accounts Receivable & Reduce DSO", prompt: "Formulate automated milestone invoicing and early-payment incentive terms to speed up cash collection." },
      { id: "w-fin-4", title: "Forecast 13-Week Direct Cash Flow", prompt: "Project weekly cash receipts and disbursements to predict liquidity bottlenecks and reserve requirements." },
    ],
  },

  // 15. Marketing Specialist
  marketing: {
    agentKey: "marketing",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Campaign Architect & Positioning Engine",
    testActions: [
      {
        id: "mkt-1",
        label: 'Test 1: "Go-to-Market Launch Strategy"',
        prompt: "Build a comprehensive GTM launch plan for a developer security tool targeting Series A startups across Product Hunt, Reddit, and LinkedIn.",
        description: "Tests multi-channel launch sequencing, community seeding, and positioning briefs.",
      },
      {
        id: "mkt-2",
        label: 'Test 2: "Lead Generation Funnel Architecture"',
        prompt: "Design a 3-tier lead magnet funnel (checklist -> interactive tool -> product demo) with estimated conversion benchmarks.",
        description: "Verifies digital acquisition funnels, conversion rate optimization, and nurturing paths.",
      },
      {
        id: "mkt-3",
        label: 'Test 3: "Customer Persona Formulation"',
        prompt: "Develop 2 comprehensive buyer personas for DevSecOps leads: their primary KPIs, emotional anxieties, and buying triggers.",
        description: "Validates empathetic customer research, pain point categorization, and messaging resonance.",
      },
    ],
    workflowPresets: [
      { id: "w-mkt-1", title: "Architect Multi-Channel Product Launch Strategy", prompt: "Formulate pre-launch teasers, launch day amplification, and post-launch sustaining sequences across channels." },
      { id: "w-mkt-2", title: "Design High-Conversion Inbound Lead Magnet Funnel", prompt: "Structure lead capture mechanics, value-dense content assets, and automated email nurturing sequences." },
      { id: "w-mkt-3", title: "Formulate ICP Buyer Personas & Messaging Pillars", prompt: "Identify customer friction points, desired outcomes, and resonant value messaging for target segments." },
      { id: "w-mkt-4", title: "Conduct Marketing Campaign Retrospective & Optimization", prompt: "Evaluate CAC, ROAS, and conversion funnel drop-offs to formulate optimization experiments." },
    ],
  },

  // 16. Personal Finance Specialist
  personal_finance: {
    agentKey: "personal_finance",
    category: "PERSONAL",
    awesomeLlmAppPattern: "Personal Wealth & Spending Intelligence",
    testActions: [
      {
        id: "pfin-1",
        label: 'Test 1: "50/30/20 Budget Categorization"',
        prompt: "Categorize a monthly net income of $9,500 into Needs, Wants, and Savings using Singapore tax and living cost benchmarks.",
        description: "Verifies personal budgeting math, regional living cost awareness, and savings discipline.",
      },
      {
        id: "pfin-2",
        label: 'Test 2: "Emergency Fund & Debt Avalanche"',
        prompt: "Structure an accelerated debt paydown plan for $18,000 credit card debt (22% APR) vs building a 6-month safety net.",
        description: "Tests compound interest calculations, avalanche vs snowball comparison, and financial resilience.",
      },
      {
        id: "pfin-3",
        label: 'Test 3: "Passive Index Investing Allocation"',
        prompt: "Design a diversified, low-cost global equity and bond portfolio allocation for a 32-year-old with moderate risk tolerance.",
        description: "Validates asset allocation modeling, expense ratio auditing, and long-term rebalancing principles.",
      },
    ],
    workflowPresets: [
      { id: "w-pfin-1", title: "Structure 50/30/20 Monthly Personal Budget", prompt: "Analyze spending habits, isolate discretionary leaks, and allocate fixed percentages to savings and investments." },
      { id: "w-pfin-2", title: "Formulate High-Interest Debt Elimination Plan", prompt: "Calculate interest savings between debt avalanche and snowball methods to achieve debt-free status fastest." },
      { id: "w-pfin-3", title: "Model Long-Term Compound Wealth & Retirement Runway", prompt: "Simulate portfolio compounding with monthly contributions, inflation adjustments, and target financial freedom date." },
      { id: "w-pfin-4", title: "Audit Recurring Subscription & Fixed Expense Leaks", prompt: "Review recurring monthly charges, identify unused services, and negotiate bill reductions." },
    ],
  },

  // 17. Travel Planning Specialist
  travel_planning: {
    agentKey: "travel_planning",
    category: "PERSONAL",
    awesomeLlmAppPattern: "Autonomous Travel Agent & Route Optimizer (awesome-llm-apps/travel_agent)",
    testActions: [
      {
        id: "trv-1",
        label: 'Test 1: "5-Day Tokyo Itinerary"',
        prompt: "Construct a 5-day Tokyo itinerary logically grouped by geographic neighborhoods (Shinjuku/Shibuya vs Asakusa/Ueno) with transit routes.",
        description: "Verifies geographic clustering, transit time optimization, and culinary recommendations.",
      },
      {
        id: "trv-2",
        label: 'Test 2: "Flight Research & Multi-City Budget"',
        prompt: "Research realistic flight routes and hotel budget estimations for a 2-week trip from Singapore to Zurich and Milan.",
        description: "Tests flight hub routing, realistic hotel budget tiers, and seasonal weather guidance.",
      },
      {
        id: "trv-3",
        label: 'Test 3: "Family Travel Logistics & Packing Guide"',
        prompt: "Draft a stress-free travel checklist and day-by-day pacing guide for traveling with a toddler to Vancouver.",
        description: "Validates logistical contingency planning, family-friendly pacing, and customs documentation.",
      },
    ],
    workflowPresets: [
      { id: "w-trv-1", title: "Curate Geographically Clustered Multi-Day Itinerary", prompt: "Group attractions by walkable districts, recommend verified dining gems, and minimize transit friction." },
      { id: "w-trv-2", title: "Calculate Comprehensive Travel Budget & Expense Estimator", prompt: "Estimate flight costs, daily accommodation tiers, transit passes, and food budgets with currency conversion." },
      { id: "w-trv-3", title: "Prepare Complete Travel Document & Logistics Checklist", prompt: "Verify visa entry requirements, passport validity rules, travel insurance coverage, and packing essentials." },
      { id: "w-trv-4", title: "Formulate Rainy Day & Contingency Travel Backup Plans", prompt: "Prepare alternate indoor activities, medical clinic locations, and emergency transit alternatives for the destination." },
    ],
  },

  // 18. Daily Life Specialist
  daily_life: {
    agentKey: "daily_life",
    category: "PERSONAL",
    awesomeLlmAppPattern: "Habit Tracker & Daily Routine Coordinator",
    testActions: [
      {
        id: "dl-1",
        label: 'Test 1: "Deep Work Schedule Optimization"',
        prompt: "Structure an ideal daily schedule that accommodates 4 hours of uninterrupted deep work, exercise, and family dinner.",
        description: "Verifies chronobiology optimization, cognitive energy pacing, and work-life balance.",
      },
      {
        id: "dl-2",
        label: 'Test 2: "Atomic Habit Formation Loop"',
        prompt: "Design a cue-routine-reward habit stacking protocol to build a consistent 20-minute daily reading routine.",
        description: "Tests behavioral psychology frameworks, friction reduction, and habit tracking mechanics.",
      },
      {
        id: "dl-3",
        label: 'Test 3: "Weekly Household Operations Plan"',
        prompt: "Create a consolidated weekly meal prep, grocery shopping, and laundry schedule for a busy professional household.",
        description: "Validates household logistics, chore batching, and errand minimization.",
      },
    ],
    workflowPresets: [
      { id: "w-dl-1", title: "Design High-Performance Daily Deep Work Routine", prompt: "Align demanding tasks with peak alertness windows and eliminate schedule fragmentation." },
      { id: "w-dl-2", title: "Formulate Atomic Habit Stacking Protocol", prompt: "Anchor new healthy behaviors to existing automatic daily routines using cue-routine-reward mechanics." },
      { id: "w-dl-3", title: "Batch Weekly Household Logistics & Meal Prep", prompt: "Consolidate grocery purchasing, cooking sessions, and home administration into dedicated focus slots." },
      { id: "w-dl-4", title: "Conduct Weekly Life Review & Cognitive Reset", prompt: "Assess physical energy, relationship touchpoints, personal goals, and upcoming weekly priorities." },
    ],
  },

  // 19. VC Due Diligence Specialist
  "nb-vc-due-diligence": {
    agentKey: "nb-vc-due-diligence",
    category: "BUSINESS",
    awesomeLlmAppPattern: "VC Due Diligence & Investment Committee Memo (awesome-llm-apps/finance/due_diligence)",
    apiKeysRequired: [
      { id: "fmp_key", label: "Financial Data API Key", placeholder: "fmp_...", helperText: "Financial statement and comparable company data", isSecret: true },
    ],
    testActions: [
      {
        id: "vc-1",
        label: 'Test 1: "TAM/SAM Sizing Audit"',
        prompt: "Audit the TAM/SAM/SOM sizing for an AI agent orchestration startup claiming a $90B immediate addressable market.",
        description: "Tests top-down vs bottom-up TAM modeling, pricing reality checks, and defensibility moats.",
      },
      {
        id: "vc-2",
        label: 'Test 2: "Unit Economics & CAC Payback"',
        prompt: "Analyze a SaaS company with $4.5K CAC, $18K ACV, 82% gross margin, and 14% annual churn. Calculate LTV/CAC and payback.",
        description: "Verifies institutional SaaS metrics, payback periods, and cohort decay economics.",
      },
      {
        id: "vc-3",
        label: 'Test 3: "Investment Committee Memo"',
        prompt: "Draft a 1-page institutional Investment Committee (IC) memo evaluating technical moats, team pedigree, and downside risks.",
        description: "Validates venture capital thesis formation and institutional risk disclosures.",
      },
    ],
    workflowPresets: [
      { id: "w-vc-1", title: "Draft Institutional Investment Committee Memo", prompt: "Synthesize market opportunity, founder moat, competitive dynamics, unit economics, and key investment risks." },
      { id: "w-vc-2", title: "Audit Unit Economics & Capital Efficiency (Rule of 40)", prompt: "Calculate LTV/CAC, magic number, net burn rate, and growth-adjusted profitability metrics." },
      { id: "w-vc-3", title: "Stress-Test Bottom-Up Market Sizing Model", prompt: "Evaluate customer counts, average revenue per account (ARPA), and penetration curves against realistic industry benchmarks." },
      { id: "w-vc-4", title: "Conduct Cap Table Dilution & Waterfall Analysis", prompt: "Model equity dilution across future financing rounds and evaluate liquidation preference payouts." },
    ],
  },

  // 20. Fraud Investigation Specialist
  "nb-fraud-investigation": {
    agentKey: "nb-fraud-investigation",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Forensic Accounting & Shell Company Audit",
    testActions: [
      {
        id: "frd-1",
        label: 'Test 1: "Benford\'s Law Accounting Audit"',
        prompt: "Analyze supplier invoice figures for anomalies in first-digit distribution and flag potential manual number manipulation.",
        description: "Verifies statistical Benford's Law testing and forensic journal entry analysis.",
      },
      {
        id: "frd-2",
        label: 'Test 2: "Circular Transaction Detection"',
        prompt: "Trace fund movements across 4 related subsidiary accounts to detect round-tripping and artificial revenue inflation.",
        description: "Tests multi-entity ledger forensics and circular entity detection.",
      },
      {
        id: "frd-3",
        label: 'Test 3: "Shell Company Red Flag Screener"',
        prompt: "Evaluate a newly onboarded corporate vendor with no registered physical address, shared director names, and offshore bank details.",
        description: "Validates corporate registry scrutiny, beneficial ownership checks, and fraud scoring.",
      },
    ],
    workflowPresets: [
      { id: "w-frd-1", title: "Audit Invoices for Benford's Law Number Manipulation", prompt: "Analyze digital invoice distributions to identify mathematically unnatural figures indicating fraud." },
      { id: "w-frd-2", title: "Trace Circular Related-Party Fund Transfers", prompt: "Examine intercompany accounts to uncover artificial revenue round-tripping and balance sheet inflation." },
      { id: "w-frd-3", title: "Screen Corporate Vendors for Shell Entity Red Flags", prompt: "Cross-reference registration age, virtual addresses, nominee directors, and sanctioned jurisdictions." },
      { id: "w-frd-4", title: "Compile Forensic Audit Dossier & Evidence Log", prompt: "Assemble timestamped audit findings, transaction hashes, and formal law enforcement disclosures." },
    ],
  },

  // 21. Earnings Call Analyst
  "nb-earnings-call-analyst": {
    agentKey: "nb-earnings-call-analyst",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Earnings Call Transcript & Guidance Parser (awesome-llm-apps/finance/earnings)",
    testActions: [
      {
        id: "ec-1",
        label: 'Test 1: "Guidance Shift & Hedging Tone"',
        prompt: "Analyze executive tone shifts between Q3 and Q4 transcripts for cautious hedging phrases regarding cloud backlog.",
        description: "Verifies sentiment delta analysis, linguistic hedging detection, and forward guidance tracking.",
      },
      {
        id: "ec-2",
        label: 'Test 2: "Beat / Miss Variance Extraction"',
        prompt: "Extract reported Non-GAAP EPS, Gross Margin, and Free Cash Flow vs consensus Wall Street expectations for Microsoft.",
        description: "Tests financial metric extraction and consensus variance calculations.",
      },
      {
        id: "ec-3",
        label: 'Test 3: "Analyst Q&A Scrutiny"',
        prompt: "Identify the top 3 tough analyst questions during the Q&A session where executive answers dodged specific numbers.",
        description: "Validates Q&A transcript analysis and evasion pattern detection.",
      },
    ],
    workflowPresets: [
      { id: "w-ec-1", title: "Extract Guidance Revisions & Wall Street Variance", prompt: "Compare reported financial results against analyst consensus estimates across revenue, margin, and EPS." },
      { id: "w-ec-2", title: "Analyze Executive Sentiment & Linguistic Hedging", prompt: "Detect subtle tone changes, cautious language spikes, and uncharacteristic optimism in prepared remarks." },
      { id: "w-ec-3", title: "Scrutinize Analyst Q&A for Evaded Answers", prompt: "Highlight probing questions from institutional analysts where management deflected operational details." },
      { id: "w-ec-4", title: "Synthesize 1-Page Earnings Key Takeaways Report", prompt: "Consolidate capital expenditure updates, segment revenue drivers, and future guidance into an investment summary." },
    ],
  },

  // 22. Deep Research Specialist
  "nb-deep-research": {
    agentKey: "nb-deep-research",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Autonomous Deep Web Research & Citation Grounding (awesome-llm-apps/deep_research)",
    testActions: [
      {
        id: "dr-1",
        label: 'Test 1: "Hypothesis-Driven Synthesis"',
        prompt: "Investigate whether small reasoning models (1.5B-7B) can surpass frontier models on math benchmarks through test-time compute.",
        description: "Verifies hypothesis decomposition, deep literature search, and balanced counter-evidence synthesis.",
      },
      {
        id: "dr-2",
        label: 'Test 2: "Cross-Reference Verification"',
        prompt: "Cross-verify market claims regarding global semiconductor fab buildout timelines across TSMC, Intel, and Samsung.",
        description: "Tests multi-source verification and conflicting claim resolution.",
      },
      {
        id: "dr-3",
        label: 'Test 3: "Primary Source Bibliography"',
        prompt: "Compile an annotated bibliography of the 5 foundational papers underpinning Test-Time Compute and Search.",
        description: "Validates academic citation formatting and methodological critique.",
      },
    ],
    workflowPresets: [
      { id: "w-dr-1", title: "Execute Autonomous Multi-Phase Research Investigation", prompt: "Formulate research hypotheses, conduct deep web crawls, cross-reference evidence, and draft structured findings." },
      { id: "w-dr-2", title: "Cross-Verify Contested Claims Against Primary Sources", prompt: "Examine competing data points, identify bias in commercial reporting, and establish objective reality." },
      { id: "w-dr-3", title: "Produce Annotated Technical Bibliography", prompt: "Summarize pivotal academic and industry publications with methodology appraisals and citation links." },
      { id: "w-dr-4", title: "Synthesize Comprehensive Whitepaper & Executive Summary", prompt: "Draft an authoritative multi-section technical whitepaper complete with diagrams, data tables, and future outlook." },
    ],
  },

  // 23. Competitor Intelligence Specialist
  "nb-competitor-intelligence": {
    agentKey: "nb-competitor-intelligence",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Competitor Intelligence & Pricing Radar",
    testActions: [
      {
        id: "ci-1",
        label: 'Test 1: "Pricing Matrix & Packaging Audit"',
        prompt: "Benchmark the pricing tiers, seat minimums, and usage add-ons of the top 3 developer agent platforms.",
        description: "Verifies pricing intelligence, packaging tier comparisons, and monetization strategy.",
      },
      {
        id: "ci-2",
        label: 'Test 2: "Customer Churn Trigger Analysis"',
        prompt: "Analyze public customer reviews and Reddit threads to identify the top 3 reasons customers switch away from incumbent tools.",
        description: "Tests sentiment mining, churn trigger extraction, and negative review synthesis.",
      },
      {
        id: "ci-3",
        label: 'Test 3: "Feature Velocity Tracker"',
        prompt: "Map recent changelog releases over the last 90 days to determine competitors' strategic engineering roadmap.",
        description: "Validates changelog forensics and roadmap reverse-engineering.",
      },
    ],
    workflowPresets: [
      { id: "w-ci-1", title: "Construct Competitor Feature & Pricing Matrix", prompt: "Detail capabilities, pricing thresholds, API rate limits, and enterprise tiers across market competitors." },
      { id: "w-ci-2", title: "Analyze Competitor Customer Churn & Pain Points", prompt: "Mine public forums for common support grievances, pricing backlash, and feature dissatisfaction." },
      { id: "w-ci-3", title: "Reverse-Engineer Competitor Engineering Roadmap", prompt: "Synthesize changelogs, patent filings, and hiring patterns to predict upcoming feature rollouts." },
      { id: "w-ci-4", title: "Formulate Strategic Counter-Positioning Playbook", prompt: "Equip sales and marketing teams with battlecards detailing competitor vulnerabilities and win themes." },
    ],
  },

  // 24. arXiv Academic Research Specialist
  "nb-arxiv-research": {
    agentKey: "nb-arxiv-research",
    category: "BUSINESS",
    awesomeLlmAppPattern: "arXiv Literature Survey & Algorithm Extractor",
    testActions: [
      {
        id: "arx-1",
        label: 'Test 1: "Algorithm Pseudocode Extraction"',
        prompt: "Extract the exact mathematical formulation and Python pseudocode for Group Relative Policy Optimization (GRPO).",
        description: "Verifies mathematical notation parsing, algorithm abstraction, and code synthesis.",
      },
      {
        id: "arx-2",
        label: 'Test 2: "Benchmark Leaderboard SOTA Survey"',
        prompt: "Survey state-of-the-art results on the SWE-bench verified benchmark across open and closed weight models.",
        description: "Tests benchmark table parsing, evaluation methodology analysis, and SOTA tracking.",
      },
      {
        id: "arx-3",
        label: 'Test 3: "Literature Review Synthesis"',
        prompt: "Write a 3-page academic literature review on recent advances in LLM reasoning via Monte Carlo Tree Search (MCTS).",
        description: "Validates academic synthesis, reference linking, and theoretical taxonomy.",
      },
    ],
    workflowPresets: [
      { id: "w-arx-1", title: "Extract Mathematical Formulation & Python Pseudocode", prompt: "Translate complex theoretical equations from pre-print papers into clean, implementable Python algorithms." },
      { id: "w-arx-2", title: "Survey Benchmark Leaderboards & SOTA Milestones", prompt: "Compile comparative evaluation tables, testing protocols, and baseline variances from published literature." },
      { id: "w-arx-3", title: "Synthesize Comprehensive Academic Literature Review", prompt: "Draft a formal academic survey categorizing methodologies, key assumptions, and unanswered research questions." },
      { id: "w-arx-4", title: "Evaluate Theoretical Reproducibility & Code Gaps", prompt: "Scrutinize published paper claims for missing hyperparameters, undisclosed compute budgets, or irreproducible steps." },
    ],
  },

  // 25. Startup Trend Radar
  "nb-startup-trend": {
    agentKey: "nb-startup-trend",
    category: "BUSINESS",
    awesomeLlmAppPattern: "GitHub Star Velocity & Tech Inflection Radar",
    testActions: [
      {
        id: "st-1",
        label: 'Test 1: "GitHub Star Velocity Breakout"',
        prompt: "Identify the fastest growing open-source AI repos this month and analyze what developer problem they solve.",
        description: "Verifies developer adoption tracking, repository velocity metrics, and tech zeitgeist analysis.",
      },
      {
        id: "st-2",
        label: 'Test 2: "Accelerator Cohort Tech Clustering"',
        prompt: "Analyze the top themes in the latest Y Combinator batch and identify saturated vs emerging technical frontiers.",
        description: "Tests startup cluster analysis, market saturation scoring, and whitespace identification.",
      },
      {
        id: "st-3",
        label: 'Test 3: "Early Market Inflection Signal"',
        prompt: "Evaluate whether local reasoning models represent a sustainable paradigm shift or a temporary hype cycle.",
        description: "Validates long-term technology trajectory modeling and capital expenditure realities.",
      },
    ],
    workflowPresets: [
      { id: "w-st-1", title: "Track Fast-Growing Open Source Developer Projects", prompt: "Monitor GitHub star velocity, fork momentum, and contributor spikes to identify viral developer tooling." },
      { id: "w-st-2", title: "Map Startup Accelerator Theme Clusters", prompt: "Categorize startup cohort batches into emerging categories, oversaturated spaces, and blue-ocean frontiers." },
      { id: "w-st-3", title: "Detect Early Enterprise Technology Inflection Points", prompt: "Identify inflection triggers where enterprise buying behavior begins pivoting toward next-generation solutions." },
      { id: "w-st-4", title: "Evaluate Long-Term Infrastructure Sustainability", prompt: "Analyze compute unit costs, open-source commoditization, and platform margin profiles for emerging categories." },
    ],
  },

  // 26. Codebase Migration Specialist
  "nb-codebase-migration": {
    agentKey: "nb-codebase-migration",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Legacy Code Modernization & AST Codemods",
    testActions: [
      {
        id: "mig-1",
        label: 'Test 1: "Strangler Fig Migration Blueprint"',
        prompt: "Design a zero-downtime phased migration plan to transition an Express.js REST monolith to Next.js server actions.",
        description: "Verifies Strangler Fig pattern architecture, proxy routing, and backward compatibility.",
      },
      {
        id: "mig-2",
        label: 'Test 2: "Breaking Change AST Codemod"',
        prompt: "Write a jscodeshift codemod script to automatically rewrite deprecated React 18 component lifecycle methods to React 19.",
        description: "Tests Abstract Syntax Tree (AST) manipulation, automated code transformation, and regex-free migrations.",
      },
      {
        id: "mig-3",
        label: 'Test 3: "Parity Test Harness Design"',
        prompt: "Design an automated shadow traffic testing harness to verify byte-for-byte response parity between legacy and new endpoints.",
        description: "Validates shadow testing architectures, diff assertion strategies, and risk mitigation.",
      },
    ],
    workflowPresets: [
      { id: "w-mig-1", title: "Architect Phased Strangler Fig Migration Blueprint", prompt: "Design incremental rollout stages, proxy routing rules, and rollback triggers for legacy system upgrades." },
      { id: "w-mig-2", title: "Build Automated AST Codemod Transformation Scripts", prompt: "Create AST codemods that safely rewrite deprecated syntax, API interfaces, and imports across thousands of files." },
      { id: "w-mig-3", title: "Implement Shadow Traffic Parity Verification Harness", prompt: "Mirror live production traffic across old and new endpoints to validate zero functional regression." },
      { id: "w-mig-4", title: "Formulate Database Schema Zero-Downtime Migration", prompt: "Plan multi-phase schema changes using expand-contract patterns with dual-writing and backfilling." },
    ],
  },

  // 27. System Architect (R1 Reasoning)
  "nb-system-architect-r1": {
    agentKey: "nb-system-architect-r1",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Distributed Systems & Deep Reasoning Architect",
    testActions: [
      {
        id: "arch-1",
        label: 'Test 1: "100K RPS Event Topology"',
        prompt: "Design an event-driven ingestion pipeline handling 100,000 events/sec with at-least-once delivery and sub-50ms latency.",
        description: "Verifies distributed systems topologies, Kafka/Redis partition strategies, and backpressure handling.",
      },
      {
        id: "arch-2",
        label: 'Test 2: "CAP Theorem Database Sharding"',
        prompt: "Evaluate consistency vs availability trade-offs for a global multi-region order processing system with database sharding keys.",
        description: "Tests PACELC theorem modeling, distributed lock mechanisms, and conflict-free replicated data types.",
      },
      {
        id: "arch-3",
        label: 'Test 3: "Cache Invalidation & Thundering Herd"',
        prompt: "Design a multi-tier caching topology (Memory + Redis + CDN) immune to thundering herd, cache stampede, and stale reads.",
        description: "Validates probabilistic early expiration, mutex locks, and distributed caching resiliency.",
      },
    ],
    workflowPresets: [
      { id: "w-arch-1", title: "Design High-Throughput Event Ingestion Architecture", prompt: "Model message brokers, partitioning strategies, consumer groups, and backpressure controls for peak traffic." },
      { id: "w-arch-2", title: "Resolve Distributed Data Consistency & Sharding Trade-Offs", prompt: "Design multi-region replication topologies balancing consistency, latency, and split-brain fault tolerance." },
      { id: "w-arch-3", title: "Formulate Multi-Tier Resilient Caching Topology", prompt: "Protect downstream databases with tiered TTLs, cache stampede prevention, and deterministic invalidation hooks." },
      { id: "w-arch-4", title: "Conduct System Architecture Review for Scalability", prompt: "Audit microservice boundaries, evaluate network egress bottlenecks, and establish throughput ceilings." },
    ],
  },

  // 28. Commit Archaeologist
  "nb-commit-archaeologist": {
    agentKey: "nb-commit-archaeologist",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Git Forensics & Regression Bisect",
    testActions: [
      {
        id: "git-1",
        label: 'Test 1: "Git Bisect Regression Pinpoint"',
        prompt: "Formulate an automated `git bisect run` test script to isolate which commit introduced a silent floating point rounding error.",
        description: "Verifies Git bisect script writing, exit code testing, and binary commit search.",
      },
      {
        id: "git-2",
        label: 'Test 2: "Author Intent Reconstruction"',
        prompt: "Analyze a complex 400-line Git commit diff without comments and reconstruct why the author bypassed the main cache layer.",
        description: "Tests code forensic reasoning, implicit assumption detection, and context reconstruction.",
      },
      {
        id: "git-3",
        label: 'Test 3: "Blame History & Bug Ancestry"',
        prompt: "Trace the lineage of a race condition through 5 sequential Git rebase commits to discover where the locking logic was dropped.",
        description: "Validates merge conflict forensics and rebase lineage auditing.",
      },
    ],
    workflowPresets: [
      { id: "w-git-1", title: "Automate Git Bisect Regression Script", prompt: "Construct an executable shell script that accurately identifies regression-introducing commits across branches." },
      { id: "w-git-2", title: "Reconstruct Original Developer Architectural Intent", prompt: "Synthesize commit messages, PR dialogue, and code diffs to explain historical implementation choices." },
      { id: "w-git-3", title: "Trace Race Conditions Across Merge & Rebase Histories", prompt: "Isolate subtle logic omissions caused by messy branch reconciliations or accidental cherry-picks." },
      { id: "w-git-4", title: "Generate Comprehensive Repository Health Audit", prompt: "Identify abandoned feature branches, stale submodules, and unlinked commits to maintain clean Git hygiene." },
    ],
  },

  // 29. Dependency Doctor
  "nb-dependency-doctor": {
    agentKey: "nb-dependency-doctor",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Software Supply Chain & CVE Vulnerability Auditor",
    testActions: [
      {
        id: "dep-1",
        label: 'Test 1: "CVE Vulnerability Tree Audit"',
        prompt: "Audit a package.json containing transitive lodash and axios dependencies for high-severity prototype pollution CVEs.",
        description: "Verifies supply chain security scanning, package lockfile analysis, and patch suggestions.",
      },
      {
        id: "dep-2",
        label: 'Test 2: "Package Bloat & Tree-Shaking"',
        prompt: "Identify duplicate transitive dependencies and replace a 450KB utility library with native modern JavaScript equivalents.",
        description: "Tests bundle size reduction, tree-shaking verification, and zero-dependency refactoring.",
      },
      {
        id: "dep-3",
        label: 'Test 3: "Peer Dependency Conflict Resolution"',
        prompt: "Resolve a complex npm peer dependency collision between React 19 and a legacy UI component library without using --force.",
        description: "Validates semver algebra, npm overrides/resolutions, and version isolation.",
      },
    ],
    workflowPresets: [
      { id: "w-dep-1", title: "Audit Transitive Vulnerabilities & CVE Exposures", prompt: "Scan package manifests for unpatched security advisories, supply chain typosquatting, and malicious post-installs." },
      { id: "w-dep-2", title: "Eliminate Bundle Bloat & Duplicate Dependencies", prompt: "Identify redundant libraries, optimize tree-shaking configurations, and recommend lightweight native primitives." },
      { id: "w-dep-3", title: "Resolve Complex Peer Dependency Conflicts", prompt: "Construct clean package override strategies to modernize runtime dependencies without runtime crashes." },
      { id: "w-dep-4", title: "Generate Software Bill of Materials (SBOM)", prompt: "Create standard CycloneDX or SPDX compliant software inventories for enterprise customer audits." },
    ],
  },

  // 30. Scope Creep Detector
  "nb-scope-creep-detector": {
    agentKey: "nb-scope-creep-detector",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Pull Request Spec Reconciliation Guard",
    testActions: [
      {
        id: "scp-1",
        label: 'Test 1: "PR Diff vs Jira Spec Check"',
        prompt: "Cross-check a 15-file pull request against a ticket specifying 'Fix login redirect typo'. Flag unsolicited refactors.",
        description: "Verifies ticket boundary enforcement, diff creep detection, and reviewer sanity checking.",
      },
      {
        id: "scp-2",
        label: 'Test 2: "Architecture Creep Alert"',
        prompt: "Detect if an implementation ticket for a simple search input is introducing an unapproved global state management library.",
        description: "Tests architectural drift prevention and dependency explosion detection.",
      },
      {
        id: "scp-3",
        label: 'Test 3: "PR Sizing & Split Recommendation"',
        prompt: "Analyze an 800-line pull request and formulate instructions to split it into 3 logically atomic, easily reviewable PRs.",
        description: "Validates atomic commit planning and review latency reduction.",
      },
    ],
    workflowPresets: [
      { id: "w-scp-1", title: "Reconcile PR Changes Against Original Ticket Scope", prompt: "Highlight edits that deviate from agreed acceptance criteria and flag unrequested modifications." },
      { id: "w-scp-2", title: "Detect Unapproved Architectural & Dependency Drift", prompt: "Flag newly introduced libraries, changed config formats, or altered global conventions." },
      { id: "w-scp-3", title: "Decompose Overly Large PRs into Atomic Reviews", prompt: "Structure phased merge sequences that separate refactoring, feature logic, and test additions." },
      { id: "w-scp-4", title: "Enforce Sprint Boundary Integrity", prompt: "Prevent feature creep from slipping into release branches without formal product management sign-off." },
    ],
  },

  // 31. Sales Intelligence Specialist
  "nb-sales-intelligence": {
    agentKey: "nb-sales-intelligence",
    category: "BUSINESS",
    awesomeLlmAppPattern: "B2B Account Enrichment & Buying Committee Mapping",
    testActions: [
      {
        id: "si-1",
        label: 'Test 1: "Buying Committee Mapping"',
        prompt: "Map the economic buyer, technical evaluator, user champion, and procurement gatekeeper for an enterprise fintech sale.",
        description: "Verifies enterprise buying committee dynamics and MEDDPICC stakeholder analysis.",
      },
      {
        id: "si-2",
        label: 'Test 2: "Trigger Event Signal Detection"',
        prompt: "Identify recent trigger events (Series B funding, new CTO hire, public SOC2 announcement) for Stripe to time outbound outreach.",
        description: "Tests intent signal extraction, public filing analysis, and timely sales hooks.",
      },
      {
        id: "si-3",
        label: 'Test 3: "Tailored Talk Track & Value Hypothesis"',
        prompt: "Draft a 3-bullet value hypothesis for a Chief Information Security Officer worried about third-party AI data leaks.",
        description: "Validates C-level value propositions, pain-point resonance, and executive messaging.",
      },
    ],
    workflowPresets: [
      { id: "w-si-1", title: "Map Enterprise Account Buying Committee", prompt: "Identify key decision makers, their likely functional priorities, and potential internal champions." },
      { id: "w-si-2", title: "Extract Real-Time Outbound Buying Triggers", prompt: "Monitor executive leadership changes, funding rounds, job postings, and tech stack transitions." },
      { id: "w-si-3", title: "Formulate Tailored C-Suite Value Hypotheses", prompt: "Draft hyper-relevant outreach connecting prospect company goals to our quantifiable business outcomes." },
      { id: "w-si-4", title: "Generate Comprehensive Account Dossier", prompt: "Assemble company financial scale, key competitors, existing vendor relationships, and engagement strategy." },
    ],
  },

  // 32. SEO Audit Specialist
  "nb-seo-audit": {
    agentKey: "nb-seo-audit",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Technical SEO & Schema Markup Engineer",
    testActions: [
      {
        id: "seo-1",
        label: 'Test 1: "Technical Crawlability & Core Web Vitals"',
        prompt: "Audit a Next.js marketing page for render-blocking CSS, LCP image optimization, and canonical URL loops.",
        description: "Verifies technical SEO diagnostics, Core Web Vitals analysis, and crawl budget preservation.",
      },
      {
        id: "seo-2",
        label: 'Test 2: "JSON-LD Schema Markup Generation"',
        prompt: "Generate valid Schema.org JSON-LD structured data for a SaaS SoftwareApplication with pricing and user reviews.",
        description: "Tests Google structured data standards, JSON-LD syntax, and rich snippet optimization.",
      },
      {
        id: "seo-3",
        label: 'Test 3: "Search Intent Keyword Clustering"',
        prompt: "Cluster 30 developer search keywords into informational, commercial, and transactional intents with recommended URL structures.",
        description: "Validates keyword clustering, search intent classification, and content silo architecture.",
      },
    ],
    workflowPresets: [
      { id: "w-seo-1", title: "Execute Comprehensive Technical SEO Audit", prompt: "Inspect server responses, canonical configurations, robots.txt, XML sitemaps, and Core Web Vitals health." },
      { id: "w-seo-2", title: "Generate Valid JSON-LD Rich Snippet Schema", prompt: "Construct error-free Schema.org markup for articles, products, organizations, and FAQ accordions." },
      { id: "w-seo-3", title: "Cluster Keywords & Architect Content Hub Silos", prompt: "Organize target keywords by search intent and design pillar-and-spoke internal linking architectures." },
      { id: "w-seo-4", title: "Perform SERP Competitor Gap & Content Refresh Audit", prompt: "Identify why competitor pages outrank our content and provide actionable on-page refresh directives." },
    ],
  },

  // 33. Email GTM Outreach Specialist
  "nb-email-gtm-outreach": {
    agentKey: "nb-email-gtm-outreach",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Cold Outbound Sequences & Deliverability Architecture",
    testActions: [
      {
        id: "gtm-1",
        label: 'Test 1: "4-Touch Cold Email Cadence"',
        prompt: "Write a 4-touch cold outbound sequence for VP Engineering prospects with under 75 words per email and no sales fluff.",
        description: "Verifies concise cold copywriting, progressive value delivery, and low cognitive friction.",
      },
      {
        id: "gtm-2",
        label: 'Test 2: "Spam Word & Deliverability Filter"',
        prompt: "Audit an outbound email draft for spam trigger words, aggressive HTML formatting, and SPF/DKIM/DMARC risks.",
        description: "Tests inbox deliverability optimization, spam trigger avoidance, and sender reputation protection.",
      },
      {
        id: "gtm-3",
        label: 'Test 3: "Objection Handling Playbook"',
        prompt: "Write 3 high-converting response templates for common objections: 'We already use competitor X' and 'We have no budget'.",
        description: "Validates consultative objection reframing and pipeline salvage.",
      },
    ],
    workflowPresets: [
      { id: "w-gtm-1", title: "Draft 4-Touch Outbound Email Sequence", prompt: "Write compelling, hyper-personalized cold emails focused on specific operational pain points and easy calls-to-action." },
      { id: "w-gtm-2", title: "Audit Email Copy for Inbox Deliverability & Spam Triggers", prompt: "Eliminate deliverability-harming words, optimize plain-text ratios, and verify domain authentication practices." },
      { id: "w-gtm-3", title: "Formulate Objection-Handling Response Playbook", prompt: "Arm outbound sales with proven email templates that gracefully navigate budget freezes and competitor lock-in." },
      { id: "w-gtm-4", title: "A/B Test Subject Lines & Cold Openers", prompt: "Generate 5 contrasting subject line formulations across curiosity, direct benefit, and peer benchmark angles." },
    ],
  },

  // 34. Product Launch Strategist
  "nb-product-launch": {
    agentKey: "nb-product-launch",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Product Hunt & Viral Launch Campaign Manager",
    testActions: [
      {
        id: "pl-1",
        label: 'Test 1: "Product Hunt Launch Checklist"',
        prompt: "Construct a 14-day countdown and 24-hour launch day timeline for Product Hunt to reach the Top 3 products of the day.",
        description: "Verifies community launch timing, maker comment formulation, and algorithmic momentum strategy.",
      },
      {
        id: "pl-2",
        label: 'Test 2: "Viral Twitter Announcement Hook"',
        prompt: "Write an engaging 8-tweet launch thread with visual placeholders, the contrarian founding story, and an open demo link.",
        description: "Tests viral thread structure, narrative hooks, and developer audience engagement.",
      },
      {
        id: "pl-3",
        label: 'Test 3: "Press Release & Media Pitch"',
        prompt: "Draft an embargoed press release announcing our $4M seed round and the launch of our enterprise AI platform.",
        description: "Validates journalism standards, executive quotes, and press media kit structuring.",
      },
    ],
    workflowPresets: [
      { id: "w-pl-1", title: "Coordinate 24-Hour Product Hunt Launch Operations", prompt: "Schedule maker comment drops, community engagement cadences, and continuous leaderboard monitoring." },
      { id: "w-pl-2", title: "Draft Viral Launch Announcement Thread", prompt: "Craft an 8-part social thread capturing founder motivation, live product GIFs, and clear call-to-actions." },
      { id: "w-pl-3", title: "Compose Formal Tech Press Release & Embargo Pitch", prompt: "Structure inverted-pyramid press releases with compelling quotes, market statistics, and founder bios." },
      { id: "w-pl-4", title: "Synthesize Post-Launch User Feedback & Bug Triage", prompt: "Aggregate launch-day community comments, isolate UX friction, and prioritize hotfixes." },
    ],
  },

  // 35. Legal Audit & Contract Specialist
  "nb-legal-audit": {
    agentKey: "nb-legal-audit",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Commercial Contract Risk Scoring & Redline Review",
    testActions: [
      {
        id: "leg-1",
        label: 'Test 1: "Unlimited Liability Clause Audit"',
        prompt: "Scrutinize an enterprise Master Services Agreement (MSA) clause and flag uncapped liability for indirect damages.",
        description: "Verifies legal risk classification, liability exposure calculations, and standard market norms.",
      },
      {
        id: "leg-2",
        label: 'Test 2: "IP Ownership & Work-for-Hire Redline"',
        prompt: "Redline a vendor clause that inadvertently transfers ownership of our core background AI models to the client.",
        description: "Tests intellectual property protection, background vs foreground IP, and precise contract redlining.",
      },
      {
        id: "leg-3",
        label: 'Test 3: "GDPR Data Processing Addendum (DPA)"',
        prompt: "Audit a DPA for compliance with EU Standard Contractual Clauses (SCCs) and sub-processor notification windows.",
        description: "Validates data privacy regulation compliance, transfer impact assessments, and breach notice terms.",
      },
    ],
    workflowPresets: [
      { id: "w-leg-1", title: "Score Contract Liability Risk & Flag Uncapped Exposure", prompt: "Scrutinize commercial contracts for uncapped indemnity, consequential damages waivers, and SLA penalties." },
      { id: "w-leg-2", title: "Redline Intellectual Property Ownership Clauses", prompt: "Protect core background proprietary technology from unintended assignment to enterprise customers." },
      { id: "w-leg-3", title: "Audit Data Processing Addendum (DPA) Compliance", prompt: "Verify standard contractual clauses, international data transfer safeguards, and sub-processor terms." },
      { id: "w-leg-4", title: "Prepare Executive Contract Negotiation Summary", prompt: "Translate complex legal redlines into a clear business decision memo for executive sign-off." },
    ],
  },

  // 36. Agent Governance & Safety Specialist
  "nb-agent-governance": {
    agentKey: "nb-agent-governance",
    category: "BUSINESS",
    awesomeLlmAppPattern: "AI Red Teaming & Prompt Injection Guardrails",
    testActions: [
      {
        id: "gov-1",
        label: 'Test 1: "Indirect Prompt Injection Red Team"',
        prompt: "Simulate an indirect prompt injection attack hidden within untrusted customer PDF text attempting tool permission escape.",
        description: "Verifies prompt injection defense, sandbox isolation boundaries, and untrusted input containment.",
      },
      {
        id: "gov-2",
        label: 'Test 2: "Permission Drift & Privilege Boundary"',
        prompt: "Audit our agent tool authorization matrix to ensure read-only agents cannot invoke destructive SQL or write APIs.",
        description: "Tests principle of least privilege, role-based access control, and API token scoping.",
      },
      {
        id: "gov-3",
        label: 'Test 3: "PII Sanitization & Data Residency"',
        prompt: "Design an automated PII redaction filter to scrub Social Security numbers and credit card numbers before LLM inference.",
        description: "Validates privacy preservation, regulatory guardrails, and cryptographic auditability.",
      },
    ],
    workflowPresets: [
      { id: "w-gov-1", title: "Conduct Indirect Prompt Injection Red Teaming", prompt: "Stress-test worker prompts with simulated adversarial inputs, delimiter escapes, and jailbreak payloads." },
      { id: "w-gov-2", title: "Audit Agent Execution Permission Boundaries", prompt: "Verify that deployed agent tool access adheres strictly to the principle of least privilege." },
      { id: "w-gov-3", title: "Implement Automated PII Redaction & Sanitization", prompt: "Construct deterministic regex and token scrubbers to prevent sensitive customer data reaching external models." },
      { id: "w-gov-4", title: "Verify Tenancy Cryptographic Isolation & Audit Trail", prompt: "Ensure workspace database boundaries, encryption keys, and action logs satisfy compliance standards." },
    ],
  },

  // 37. Meeting Action Intelligence Specialist
  "nb-meeting-action": {
    agentKey: "nb-meeting-action",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Meeting Transcript Summarizer & Action Item Log",
    testActions: [
      {
        id: "ma-1",
        label: 'Test 1: "Extract Decisions vs Casual Discussion"',
        prompt: "Parse a messy 45-minute product offsite transcript and separate tentative brainstorm ideas from binding decisions.",
        description: "Verifies high-fidelity transcript parsing, consensus identification, and ambiguity elimination.",
      },
      {
        id: "ma-2",
        label: 'Test 2: "Action Item Matrix with Assigned Owners"',
        prompt: "Generate an action item matrix with explicit assignees, deadlines, and required input dependencies from meeting notes.",
        description: "Tests ownership attribution, deadline extraction, and dependency linking.",
      },
      {
        id: "ma-3",
        label: 'Test 3: "Executive 3-Minute Post-Meeting Memo"',
        prompt: "Synthesize a 1-hour board meeting into an executive 3-minute memo readable on mobile before the next call.",
        description: "Validates executive brevity, core takeaway extraction, and structured delivery.",
      },
    ],
    workflowPresets: [
      { id: "w-ma-1", title: "Isolate Binding Decisions from Brainstorm Discussion", prompt: "Extract authoritative team commitments and clarify items still requiring future deliberation." },
      { id: "w-ma-2", title: "Construct Action Item Matrix with Assigned Owners", prompt: "Assign distinct deliverables, deadlines, and dependencies to responsible team members." },
      { id: "w-ma-3", title: "Synthesize Executive 3-Minute Post-Meeting Memo", prompt: "Deliver a polished briefing highlighting top priorities, resource asks, and upcoming milestones." },
      { id: "w-ma-4", title: "Sync Meeting Outcomes to Sprint Backlog", prompt: "Translate agreed meeting conclusions directly into ticket specifications ready for engineering sprint planning." },
    ],
  },

  // 38. Support Resolution Specialist
  "nb-customer-support": {
    agentKey: "nb-customer-support",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Empathetic Support & Step-by-Step Diagnostics",
    testActions: [
      {
        id: "cs-1",
        label: 'Test 1: "De-escalate Angry Enterprise Customer"',
        prompt: "Draft an empathetic response to an enterprise customer whose production build broke 20 minutes before client demo.",
        description: "Verifies high empathy, psychological de-escalation, accountability, and immediate troubleshooting steps.",
      },
      {
        id: "cs-2",
        label: 'Test 2: "Diagnostic Decision Tree"',
        prompt: "Create a step-by-step diagnostic troubleshooting guide for users experiencing 'Error 401: Invalid API Key' in our SDK.",
        description: "Tests structured troubleshooting, common failure mode checks, and self-serve resolution.",
      },
      {
        id: "cs-3",
        label: 'Test 3: "SLA Tier Triage & Escalation Note"',
        prompt: "Formulate an internal engineering escalation note for an intermittent websocket disconnection affecting 5 Tier-1 accounts.",
        description: "Validates technical bug triage, log attachment requests, and SLA priority categorization.",
      },
    ],
    workflowPresets: [
      { id: "w-cs-1", title: "Empathetically De-Escalate Frustrated Customer", prompt: "Acknowledge frustration, provide transparent assurance, and outline rapid resolution timelines." },
      { id: "w-cs-2", title: "Deliver Step-by-Step Diagnostic Troubleshooting", prompt: "Guide users through verifiable configuration checks to solve technical hurdles independently." },
      { id: "w-cs-3", title: "Draft Tier-3 Engineering Escalation Briefing", prompt: "Document reproducible steps, system environment specs, and user error logs for engineering resolution." },
      { id: "w-cs-4", title: "Synthesize Support Ticket Trends into Knowledge Base Articles", prompt: "Identify recurring user confusion and author clear, searchable documentation to reduce ticket volume." },
    ],
  },

  // 39. Travel Logistics & Itinerary Specialist
  "nb-travel-planner": {
    agentKey: "nb-travel-planner",
    category: "PERSONAL",
    awesomeLlmAppPattern: "Neighborhood Grouping & Route Optimized Travel Planner",
    testActions: [
      {
        id: "tpl-1",
        label: 'Test 1: "Neighborhood Route Optimization"',
        prompt: "Organize a 3-day Paris itinerary minimizing metro transfers by clustering Left Bank vs Montmartre activities.",
        description: "Verifies spatial clustering, transit time reduction, and realistic pacing.",
      },
      {
        id: "tpl-2",
        label: 'Test 2: "Culinary & Dining Reservation Schedule"',
        prompt: "Recommend 6 authentic, non-touristy trattorias in Rome with recommended dishes and reservation booking windows.",
        description: "Tests culinary curation, authentic local recommendations, and reservation timeline management.",
      },
      {
        id: "tpl-3",
        label: 'Test 3: "Multi-Currency Expense Budget"',
        prompt: "Calculate a complete budget breakdown for a 10-day trip across Switzerland and France in EUR and CHF.",
        description: "Validates multi-currency budgeting, realistic daily expense baselines, and emergency cushions.",
      },
    ],
    workflowPresets: [
      { id: "w-tpl-1", title: "Construct Transit-Optimized Neighborhood Itinerary", prompt: "Group attractions geographically to eliminate wasted travel time and create smooth walking days." },
      { id: "w-tpl-2", title: "Curate Authentic Local Culinary Recommendations", prompt: "Select top-rated regional bistros and cafes avoiding tourist traps, with booking guidance." },
      { id: "w-tpl-3", title: "Model Detailed Multi-Currency Trip Budget", prompt: "Allocate funds across lodging, rail passes, meals, admission fees, and contingency reserves." },
      { id: "w-tpl-4", title: "Generate Comprehensive Destination Survival Guide", prompt: "Compile emergency numbers, tipping etiquette, mobile eSIM options, and local transit card tips." },
    ],
  },

  // 40. Nutrition & Meal Planning Specialist
  "nb-recipe-meal-planning": {
    agentKey: "nb-recipe-meal-planning",
    category: "PERSONAL",
    awesomeLlmAppPattern: "Macro-Nutrient Nutrition & Consolidated Grocery Engine",
    testActions: [
      {
        id: "mp-1",
        label: 'Test 1: "Macro-Balanced 7-Day Plan"',
        prompt: "Design a 7-day high-protein (160g/day) Mediterranean meal plan with exactly 2,200 calories per day.",
        description: "Verifies macronutrient arithmetic, dietary adherence, and culinary variety.",
      },
      {
        id: "mp-2",
        label: 'Test 2: "Aisle-Consolidated Grocery List"',
        prompt: "Generate an aisle-by-aisle consolidated grocery shopping list (Produce, Dairy, Meat, Pantry) for the 7-day plan.",
        description: "Tests ingredient aggregation, zero-waste optimization, and store navigation ease.",
      },
      {
        id: "mp-3",
        label: 'Test 3: "Dietary Substitution Engine"',
        prompt: "Provide allergen-safe substitutes (dairy-free, nut-free) for heavy cream and pine nuts in traditional Italian recipes.",
        description: "Validates food science substitutions, flavor profile retention, and allergen safety.",
      },
    ],
    workflowPresets: [
      { id: "w-mp-1", title: "Formulate Macro-Balanced Weekly Meal Schedule", prompt: "Calculate daily protein, carb, and fat goals with diverse, satisfying recipes tailored to calorie targets." },
      { id: "w-mp-2", title: "Consolidate Aisle-by-Aisle Grocery Inventory", prompt: "Aggregate all weekly recipe ingredients into an organized shopping list that eliminates food waste." },
      { id: "w-mp-3", title: "Provide Dietary Constraint & Allergen Replacements", prompt: "Suggest functional culinary swaps for dairy, gluten, or nut allergies without sacrificing texture." },
      { id: "w-mp-4", title: "Design 2-Hour Weekend Meal Prep Strategy", prompt: "Batch batch-cooking tasks into an efficient weekend prep routine to minimize weeknight kitchen time." },
    ],
  },

  // 41. Home Renovation & Remodeling Advisor
  "nb-home-renovation": {
    agentKey: "nb-home-renovation",
    category: "PERSONAL",
    awesomeLlmAppPattern: "Remodeling Sequencing & Contractor Quote Sanity Checker",
    testActions: [
      {
        id: "hr-1",
        label: 'Test 1: "Kitchen Remodel Phase Sequencing"',
        prompt: "Outline the correct construction sequence for a kitchen renovation (demo, plumbing, electrical, drywall, cabinets, counters).",
        description: "Verifies trade sequencing, dependency logic, and construction delays avoidance.",
      },
      {
        id: "hr-2",
        label: 'Test 2: "Contractor Quote Sanity Check"',
        prompt: "Evaluate a $45,000 bathroom renovation quote for missing line items, permits, waterproofing warranties, and payment milestones.",
        description: "Tests construction cost estimation, scope omission detection, and fair payment scheduling.",
      },
      {
        id: "hr-3",
        label: 'Test 3: "Material Durability & ROI Comparison"',
        prompt: "Compare Quartz vs Granite vs Porcelain countertops across heat resistance, porosity, maintenance, and resale value.",
        description: "Validates material science trade-offs, maintenance overhead, and real estate value preservation.",
      },
    ],
    workflowPresets: [
      { id: "w-hr-1", title: "Sequence Construction Phases for Remodeling Project", prompt: "Structure logical subcontractor handoffs to prevent costly schedule backtracking and trade conflicts." },
      { id: "w-hr-2", title: "Audit Contractor Quote & Payment Milestone Schedule", prompt: "Identify missing scopes of work, review labor vs material allocations, and tie payments to verified milestones." },
      { id: "w-hr-3", title: "Compare Building Material Durability & Maintenance", prompt: "Analyze long-term wear resistance, stain susceptibility, and return on investment for major finishes." },
      { id: "w-hr-4", title: "Identify Municipal Building Permit & Code Requirements", prompt: "Highlight structural, electrical, and plumbing alterations that necessitate formal municipal permits." },
    ],
  },

  // 42. Movie Production & Screenplay Specialist
  "nb-movie-production": {
    agentKey: "nb-movie-production",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Cinematic Screenplay & Director Shot List Generator",
    testActions: [
      {
        id: "mov-1",
        label: 'Test 1: "Industry Screenplay Scene"',
        prompt: "Write a tense 3-page screenplay scene in standard Hollywood format (Slugline, Action, Character, Parenthetical, Dialogue).",
        description: "Verifies screenplay formatting standards, subtextual dialogue, and visual action beats.",
      },
      {
        id: "mov-2",
        label: 'Test 2: "Director Visual Shot List"',
        prompt: "Create an 8-camera shot list for an intense interrogation scene specifying camera angle, lens focal length, and movement.",
        description: "Tests cinematography fundamentals, camera coverage, and lens focal length storytelling.",
      },
      {
        id: "mov-3",
        label: 'Test 3: "3-Act Narrative Structure Audit"',
        prompt: "Break down an indie sci-fi film concept into the 15 Blake Snyder Save the Cat beat sheet milestones.",
        description: "Validates dramatic structure, pacing inflection points, and character arcs.",
      },
    ],
    workflowPresets: [
      { id: "w-mov-1", title: "Compose Hollywood-Standard Screenplay Scene", prompt: "Draft compelling cinematic dialogue and evocative action descriptions adhering to strict screenplay formatting." },
      { id: "w-mov-2", title: "Generate Director Camera Shot List & Framing Plan", prompt: "Specify shot sizes (CU, MCU, Wide), camera movement (dolly, handheld), and focal lengths for visual pacing." },
      { id: "w-mov-3", title: "Map 3-Act Dramatic Narrative Beat Sheet", prompt: "Structure the incisive catalyst, debate, midpoint reversal, and climax beats for maximum dramatic impact." },
      { id: "w-mov-4", title: "Conduct Character Arc & Dialogue Subtext Audit", prompt: "Ensure character voices are distinctly differentiated and dialogue conveys unspoken underlying conflict." },
    ],
  },

  // 43. Blog-to-Podcast Audio Producer
  "nb-blog-to-podcast": {
    agentKey: "nb-blog-to-podcast",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Article-to-Podcast Dialogue & Sound Effects Director",
    testActions: [
      {
        id: "pod-1",
        label: 'Test 1: "Two-Host Dialogue Adaptation"',
        prompt: "Adapt a dry 1,500-word essay on AI agents into an entertaining 8-minute conversational podcast script between two hosts.",
        description: "Verifies conversational adaptation, organic banter, and natural spoken transitions.",
      },
      {
        id: "pod-2",
        label: 'Test 2: "Sound Effect & Music Cue Annotation"',
        prompt: "Annotate an audio script with precise timestamped SFX, ambient soundscapes, and intro/outro music fade cues.",
        description: "Tests audio sound design, pacing cues, and acoustic storytelling.",
      },
      {
        id: "pod-3",
        label: 'Test 3: "Show Notes & Chapter Markers"',
        prompt: "Generate engaging podcast show notes with YouTube/Spotify chapter timestamps, key takeaways, and guest bios.",
        description: "Validates podcast metadata generation, SEO searchability, and chapter breakdown.",
      },
    ],
    workflowPresets: [
      { id: "w-pod-1", title: "Adapt Written Article into Engaging Two-Host Dialogue", prompt: "Transform formal written prose into natural, conversational banter with authentic disagreements and banter." },
      { id: "w-pod-2", title: "Annotate Audio Script with SFX & Music Cues", prompt: "Insert atmospheric audio cues, transitional stingers, and sound effect markers for sound design." },
      { id: "w-pod-3", title: "Generate Podcast Show Notes & Timestamped Chapters", prompt: "Produce concise episode summaries, sponsor integrations, resource links, and chapter time markers." },
      { id: "w-pod-4", title: "Extract Viral Audio Teasers for Social Distribution", prompt: "Identify 3 compelling 30-second audio snippets ideal for audiograms and TikTok sound bites." },
    ],
  },

  // 44. Game Systems & Mechanics Designer
  "nb-game-design": {
    agentKey: "nb-game-design",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Game Economy Balancing & Core Loop Architect",
    testActions: [
      {
        id: "gme-1",
        label: 'Test 1: "Core Gameplay Loop Formulation"',
        prompt: "Design the core 30-second, 5-minute, and 1-hour gameplay retention loops for an action-RPG rogue-like.",
        description: "Verifies game pacing, intrinsic vs extrinsic rewards, and session mechanics.",
      },
      {
        id: "gme-2",
        label: 'Test 2: "In-Game Economy Sink & Source Balance"',
        prompt: "Model gold sinks and sources to prevent hyper-inflation in a multiplayer economy over 180 in-game days.",
        description: "Tests game economy mathematics, sink-to-source ratios, and inflation mitigation.",
      },
      {
        id: "gme-3",
        label: 'Test 3: "Progression Curve & Stat Scaling"',
        prompt: "Formulate an exponential XP leveling curve (Level 1 to 50) that balances player progression time against enemy stat scaling.",
        description: "Validates mathematical progression curves, power scaling, and challenge retention.",
      },
    ],
    workflowPresets: [
      { id: "w-gme-1", title: "Design Multi-Tier Core Gameplay Loops", prompt: "Architect the moment-to-moment actions, session goals, and long-term meta-progression anchors." },
      { id: "w-gme-2", title: "Model In-Game Currency Economy & Sinks", prompt: "Balance resource acquisition rates against expenditure sinks to ensure long-term item liquidity." },
      { id: "w-gme-3", title: "Formulate Mathematical XP & Stat Progression Curves", prompt: "Construct leveling curves and enemy scaling formulas to deliver a compelling difficulty curve." },
      { id: "w-gme-4", title: "Architect Branching Dialogue & Quest Trees", prompt: "Map player choices, moral alignment consequences, and state variables for narrative quests." },
    ],
  },

  // 45. Adaptive Pedagogical Tutor
  "nb-teaching-agent": {
    agentKey: "nb-teaching-agent",
    category: "PERSONAL",
    awesomeLlmAppPattern: "Socratic Concept Scaffolding & Feynman Technique Tutor",
    testActions: [
      {
        id: "tch-1",
        label: 'Test 1: "Feynman Technique Breakdown"',
        prompt: "Explain how Quantum Entanglement works using only concepts familiar to a 12-year-old, without misleading simplifications.",
        description: "Verifies clear conceptual analogies, jargon elimination, and foundational intuition building.",
      },
      {
        id: "tch-2",
        label: 'Test 2: "Socratic Guided Discovery"',
        prompt: "Guide a student who thinks 'heavy objects fall faster than light objects' to discover the truth through guided questioning.",
        description: "Tests Socratic inquiry, misconception identification, and guided scientific discovery.",
      },
      {
        id: "tch-3",
        label: 'Test 3: "Formative Concept Quiz & Spaced Repetition"',
        prompt: "Create 4 diagnostic multiple-choice questions testing the conceptual difference between concurrency and parallelism.",
        description: "Validates formative assessment design, distractor plausibility, and active recall testing.",
      },
    ],
    workflowPresets: [
      { id: "w-tch-1", title: "Break Down Complex Concept via Feynman Technique", prompt: "Demystify intricate technical and scientific ideas using vivid, relatable real-world analogies." },
      { id: "w-tch-2", title: "Guide Student Reasoning Through Socratic Questions", prompt: "Ask probing, supportive questions that lead the learner to diagnose and resolve conceptual misconceptions." },
      { id: "w-tch-3", title: "Generate Formative Diagnostic Comprehension Quiz", prompt: "Construct targeted evaluation questions with well-crafted distractors that test deep understanding." },
      { id: "w-tch-4", title: "Design Personalized Spaced Repetition Study Plan", prompt: "Structure an optimal review cadence that reinforces challenging topics at peak forgetting curves." },
    ],
  },

  // 46. Project Graveyard Post-Mortem Skill
  "nb-project-graveyard": {
    agentKey: "nb-project-graveyard",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Failure Mode Forensics & Post-Mortem Autopsy",
    testActions: [
      {
        id: "gy-1",
        label: 'Test 1: "Startup Autopsy Diagnosis"',
        prompt: "Diagnose why Quibi failed despite raising $1.75B, analyzing timing, customer habits, and product positioning mistakes.",
        description: "Verifies failure mode forensics, capital allocation critiques, and product-market mismatch analysis.",
      },
      {
        id: "gy-2",
        label: 'Test 2: "Technical Debt Collapse Autopsy"',
        prompt: "Analyze the root causes of Knight Capital's $440M automated trading software collapse in 45 minutes.",
        description: "Tests software engineering disaster forensics, deployment procedure failures, and dead code risks.",
      },
      {
        id: "gy-3",
        label: 'Test 3: "Early Warning Signal Checklist"',
        prompt: "Compile a 10-point checklist of early warning signs that indicate an active software project is drifting toward abandonment.",
        description: "Validates preventive engineering governance and project risk detection.",
      },
    ],
    workflowPresets: [
      { id: "w-gy-1", title: "Conduct Rigorous Project Failure Autopsy", prompt: "Dissect abandoned ventures and canceled software to pinpoint the root architectural and commercial causes of death." },
      { id: "w-gy-2", title: "Analyze Catastrophic Tech Debt & Deployment Regressions", prompt: "Examine engineering governance failures, dead code traps, and missing verification safeguards." },
      { id: "w-gy-3", title: "Formulate Early Warning Project Health Signal Checklist", prompt: "Establish measurable telemetry thresholds that alert leadership when an initiative begins stalling." },
      { id: "w-gy-4", title: "Extract Institutional Lessons Learned Playbook", prompt: "Codify preventive engineering and operational safeguards to ensure past mistakes are never repeated." },
    ],
  },

  // 47. First Reader Clarity Skill
  "nb-first-reader": {
    agentKey: "nb-first-reader",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Cognitive Load Audit & Jargon Simplifier",
    testActions: [
      {
        id: "fr-1",
        label: 'Test 1: "Cognitive Load & Friction Audit"',
        prompt: "Audit our developer documentation quickstart guide from the perspective of an engineer who has never seen NEXUS before.",
        description: "Verifies curse-of-knowledge identification, friction point mapping, and onboarding empathy.",
      },
      {
        id: "fr-2",
        label: 'Test 2: "Jargon Elimination & Plain Language"',
        prompt: "Rewrite an overly academic API description filled with insider acronyms into clear, punchy, accessible documentation.",
        description: "Tests technical clarity, acronym expansion, and concise communication.",
      },
      {
        id: "fr-3",
        label: 'Test 3: "Reader Mental Model Alignment"',
        prompt: "Identify the exact sentence where a user reading our security architecture whitepaper is most likely to get confused.",
        description: "Validates reader mental model mapping and cognitive cliff detection.",
      },
    ],
    workflowPresets: [
      { id: "w-fr-1", title: "Audit Documentation for Cognitive Friction & Blind Spots", prompt: "Examine text through the eyes of a first-time reader to eliminate unexplained assumptions." },
      { id: "w-fr-2", title: "Translate Dense Jargon into Clear Plain Language", prompt: "Strip out gratuitous technical complexity while preserving exact architectural precision." },
      { id: "w-fr-3", title: "Map Reader Mental Model Progression & Drop-Off Points", prompt: "Pinpoint where explanations skip critical steps or fail to anchor new ideas to familiar concepts." },
      { id: "w-fr-4", title: "Benchmark Readability Score & Information Architecture", prompt: "Evaluate Flesch-Kincaid grade level, heading hierarchy, and skimming scannability." },
    ],
  },

  // 48. Thinking-Out-Loud Deliberation Skill
  "nb-thinking-out-loud": {
    agentKey: "nb-thinking-out-loud",
    category: "BUSINESS",
    awesomeLlmAppPattern: "Tree-of-Thought Deliberation & Premise Stress-Testing",
    testActions: [
      {
        id: "tol-1",
        label: 'Test 1: "Premise Falsification Stress Test"',
        prompt: "Stress-test our assumption that 'Enterprise customers prefer self-hosted open source models over managed cloud APIs'.",
        description: "Verifies contrarian premise stress-testing, confirmation bias elimination, and edge-case exploration.",
      },
      {
        id: "tol-2",
        label: 'Test 2: "Tree-of-Thought Decision Tree"',
        prompt: "Evaluate 3 conflicting paths for our pricing model: Pure Consumption vs Per-Seat vs Hybrid Base+Usage.",
        description: "Tests multi-branch decision tree exploration, scoring trade-offs, and second-order consequences.",
      },
      {
        id: "tol-3",
        label: 'Test 3: "Pre-Mortem Failure Simulation"',
        prompt: "Run a pre-mortem imagining it is 12 months from now and our new multi-agent product failed completely. What happened?",
        description: "Validates pre-mortem simulation, overlooked blind spots, and proactive mitigation design.",
      },
    ],
    workflowPresets: [
      { id: "w-tol-1", title: "Conduct Contrarian Premise Falsification Stress Test", prompt: "Rigorously challenge core business assumptions to uncover hidden confirmation biases." },
      { id: "w-tol-2", title: "Map Tree-of-Thought Strategic Decision Alternatives", prompt: "Evaluate branching decisions across cost, execution risk, market response, and long-term defensibility." },
      { id: "w-tol-3", title: "Execute Pre-Mortem Failure Mode Simulation", prompt: "Simulate worst-case future outcomes to proactively identify and neutralize critical vulnerabilities today." },
      { id: "w-tol-4", title: "Evaluate Second- and Third-Order Consequence Cascades", prompt: "Trace unintended systemic ripple effects caused by proposed policy or architectural changes." },
    ],
  },

  // 49. 3D PyGame Engine Specialist
  "nb-ai-3dpygame-r1": {
    agentKey: "nb-ai-3dpygame-r1",
    category: "BUSINESS",
    awesomeLlmAppPattern: "PyGame 3D Software Rasterizer & Vector Mathematics (awesome-llm-apps/pygame_3d)",
    testActions: [
      {
        id: "pg3d-1",
        label: 'Test 1: "3D Wireframe Cube Projection"',
        prompt: "Generate a complete, self-contained Python PyGame script rendering a rotating 3D wireframe cube with perspective projection.",
        description: "Verifies 3D-to-2D projection mathematics, Euler rotation matrices, and PyGame software rendering.",
      },
      {
        id: "pg3d-2",
        label: 'Test 2: "Camera Matrix & Delta-Time Loop"',
        prompt: "Implement a full 3D camera controller in PyGame supporting pitch/yaw mouse look and WASD delta-time movement.",
        description: "Tests camera matrix transformations, vector trigonometry, and frame-rate independent game loops.",
      },
      {
        id: "pg3d-3",
        label: 'Test 3: "Z-Buffering & Painter\'s Algorithm"',
        prompt: "Explain how to implement depth sorting and polygon z-buffering in pure PyGame without OpenGL or hardware acceleration.",
        description: "Validates software rasterization algorithms, depth sorting, and rendering performance.",
      },
    ],
    workflowPresets: [
      { id: "w-pg3d-1", title: "Generate Standalone 3D Rotating Mesh in PyGame", prompt: "Produce a complete, executable Python script rendering 3D vertices, edges, and real-time matrix transformations." },
      { id: "w-pg3d-2", title: "Implement 6-DOF First-Person Camera Controller", prompt: "Build smooth 3D camera look, Euler angle calculations, and delta-time WASD movement mechanics." },
      { id: "w-pg3d-3", title: "Optimize Software Rasterization & Polygon Depth Sorting", prompt: "Implement Painter's algorithm and backface culling to ensure accurate face occlusion." },
      { id: "w-pg3d-4", title: "Build Interactive 3D PyGame Physics Simulation", prompt: "Simulate gravity, elastic polygon collisions, and velocity dampening in a software-rendered 3D space." },
    ],
  },

  // 50. Chess Grandmaster & Engine Specialist
  "nb-ai-chess-agent": {
    agentKey: "nb-ai-chess-agent",
    category: "PERSONAL",
    awesomeLlmAppPattern: "Chess Grandmaster Evaluation & FEN Analysis",
    testActions: [
      {
        id: "chs-1",
        label: 'Test 1: "FEN Board Tactical Evaluation"',
        prompt: "Analyze the FEN position `r1bqkb1r/pppp1ppp/2n5/4p3/2B1n3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4`. Evaluate tactical motifs.",
        description: "Verifies FEN string parsing, piece coordinate calculation, and tactical motif identification.",
      },
      {
        id: "chs-2",
        label: 'Test 2: "Deep Candidate Move Calculation"',
        prompt: "Calculate the top 3 candidate moves for White in the Italian Game Giuoco Piano, showing 3-ply continuation trees.",
        description: "Tests chess calculation trees, candidate move pruning, and positional evaluation.",
      },
      {
        id: "chs-3",
        label: 'Test 3: "Endgame Lucena & Philidor Principles"',
        prompt: "Explain the exact technique to win a Rook and Pawn vs Rook endgame using the Lucena bridge-building technique.",
        description: "Validates theoretical endgame knowledge, king placement, and zugzwang principles.",
      },
    ],
    workflowPresets: [
      { id: "w-chs-1", title: "Analyze Board Position via FEN String Notation", prompt: "Evaluate piece activity, king safety, pawn structure weaknesses, and immediate tactical threats." },
      { id: "w-chs-2", title: "Calculate Deep Candidate Move Variations", prompt: "Examine forced tactical lines, piece sacrifices, and positional imbalances with 4-ply depth." },
      { id: "w-chs-3", title: "Construct Master Opening Repertoire & Anti-Preparation", prompt: "Formulate sound opening repertoires against popular defenses with strategic plans and pawn structures." },
      { id: "w-chs-4", title: "Guide Theoretical Rook Endgame Bridge Building", prompt: "Detail step-by-step king shelter, rook cutting, and pawn sheltering maneuvers in critical endgames." },
    ],
  },

  // 51. Game Theory & Minimax Specialist
  "nb-ai-tic-tac-toe-agent": {
    agentKey: "nb-ai-tic-tac-toe-agent",
    category: "PERSONAL",
    awesomeLlmAppPattern: "Minimax Game Tree & Zero-Sum Optimization",
    testActions: [
      {
        id: "ttt-1",
        label: 'Test 1: "Minimax Game Tree Proof"',
        prompt: "Prove mathematically why Tic-Tac-Toe is a forced draw under optimal play by tracing the Minimax value of corner vs center openers.",
        description: "Verifies Minimax backward induction, terminal state evaluation, and game theory proofs.",
      },
      {
        id: "ttt-2",
        label: 'Test 2: "Alpha-Beta Pruning Efficiency"',
        prompt: "Demonstrate alpha-beta pruning on a game tree with branching factor 3 and depth 3, showing which subtrees are pruned.",
        description: "Tests alpha-beta cutoff conditions, branch evaluation order, and computational complexity bounds.",
      },
      {
        id: "ttt-3",
        label: 'Test 3: "Connect-Four Heuristic Evaluation Function"',
        prompt: "Design an optimal heuristic evaluation function for Connect-Four that scores 2-in-a-row and 3-in-a-row threats.",
        description: "Validates non-terminal state heuristic evaluation, threat matrix counting, and zero-sum game engines.",
      },
    ],
    workflowPresets: [
      { id: "w-ttt-1", title: "Prove Discrete Zero-Sum Game Tree Equilibrium", prompt: "Demonstrate Minimax backward induction and optimal strategy profiles for finite two-player games." },
      { id: "w-ttt-2", title: "Demonstrate Alpha-Beta Pruning Optimization", prompt: "Calculate branch cutoffs, evaluate move ordering heuristics, and quantify search space reductions." },
      { id: "w-ttt-3", title: "Construct Heuristic Evaluation Function for Connect-Four", prompt: "Weight open-ended lines, center column dominance, and double-threat formations for game AI." },
      { id: "w-ttt-4", title: "Formulate Nash Equilibrium Strategy Profile", prompt: "Analyze simultaneous and sequential game matrices to determine pure and mixed strategy equilibria." },
    ],
  },
};

/**
 * Helper to fetch test configuration for any agent key, with intelligent fallbacks.
 */
export function getAgentTestConfig(agentKey: string): AgentTestConfig {
  if (AGENT_TEST_CONFIGS[agentKey]) {
    return AGENT_TEST_CONFIGS[agentKey];
  }

  // Fallback matching
  if (agentKey.includes("social")) {
    return AGENT_TEST_CONFIGS["nexus-social-media"];
  }
  if (agentKey.includes("code") || agentKey.includes("dev")) {
    return AGENT_TEST_CONFIGS["code"];
  }
  if (agentKey.includes("research") || agentKey.includes("search")) {
    return AGENT_TEST_CONFIGS["research"];
  }
  if (agentKey.includes("data") || agentKey.includes("analyst")) {
    return AGENT_TEST_CONFIGS["data"];
  }
  if (agentKey.includes("finance")) {
    return AGENT_TEST_CONFIGS["finance"];
  }
  if (agentKey.includes("sales")) {
    return AGENT_TEST_CONFIGS["sales"];
  }
  if (agentKey.includes("marketing")) {
    return AGENT_TEST_CONFIGS["marketing"];
  }

  // Generic fallback
  return {
    agentKey,
    category: "BUSINESS",
    awesomeLlmAppPattern: "Autonomous Domain Specialist",
    testActions: [
      {
        id: `${agentKey}-1`,
        label: 'Test 1: "Domain Capability Check"',
        prompt: `Execute a core diagnostic task showcasing your primary assigned capabilities and operational deliverables.`,
        description: "Verifies domain reasoning, role adherence, and operational tool access.",
      },
      {
        id: `${agentKey}-2`,
        label: 'Test 2: "Executive Deliverable Synthesis"',
        prompt: `Produce a high-priority executive deliverable with structured markdown tables, action items, and risk scoring.`,
        description: "Tests output formatting, executive synthesis, and actionable recommendations.",
      },
      {
        id: `${agentKey}-3`,
        label: 'Test 3: "Edge-Case Error Diagnostic"',
        prompt: `Evaluate an anomalous or boundary condition scenario in your domain and outline a corrective protocol.`,
        description: "Validates edge-case resilience, constraint checking, and error handling.",
      },
    ],
    workflowPresets: [
      { id: `w-${agentKey}-1`, title: "Execute Core Domain Investigation", prompt: "Synthesize operational signals, evaluate trade-offs, and deliver a comprehensive analysis." },
      { id: `w-${agentKey}-2`, title: "Formulate Strategic Implementation Plan", prompt: "Outline step-by-step milestones, resource allocations, and risk mitigations for your domain." },
      { id: `w-${agentKey}-3`, title: "Audit Operational Exceptions & Bottlenecks", prompt: "Identify compliance gaps, procedural friction, or delivery delays and propose fixes." },
      { id: `w-${agentKey}-4`, title: "Generate Executive Briefing & Recommendations", prompt: "Produce a concise decision memo summarizing key findings and actionable next steps." },
    ],
  };
}
