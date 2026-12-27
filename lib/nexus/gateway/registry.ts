import { connectorAvailable } from "../product-profile";
import {
  GatewayIntegration,
  ConnectorType,
  IntegrationCategory,
  IntegrationScope,
  ConnectorCapability,
  ApprovalRiskLevel,
} from "./types";

/**
 * Authoritative Gateway Integration Registry
 * Implements the 9 categories, 4 connector types, capability registry,
 * universal actions, and agent permission matrix.
 */
export const GATEWAY_INTEGRATIONS: GatewayIntegration[] = [
  // =========================================================================
  // 1. PRODUCTIVITY
  // =========================================================================
  {
    key: "google_calendar",
    name: "Google Calendar",
    category: "PRODUCTIVITY",
    connectorType: "OAUTH",
    description: "Calendar scheduling, event creation, availability checks, and multi-attendee invitations.",
    iconKey: "calendar",
    supportedScopes: ["PERSONAL", "ORGANIZATION"],
    usedByAgents: ["personal_assistant", "travel_planning", "operations", "marketing"],
    capabilities: [
      {
        action: "read_events",
        displayName: "Read Calendar Events",
        description: "Retrieve scheduled events and meetings within a date range.",
        supported: true,
        riskLevel: "LEVEL_0_READ",
        requiredScopes: ["https://www.googleapis.com/auth/calendar.readonly"],
      },
      {
        action: "check_availability",
        displayName: "Check Availability",
        description: "Query free/busy slots across personal and team calendars.",
        supported: true,
        riskLevel: "LEVEL_0_READ",
        requiredScopes: ["https://www.googleapis.com/auth/calendar.readonly"],
      },
      {
        action: "create_event",
        displayName: "Create Calendar Event",
        description: "Schedule a confirmed event, meeting, or reminder.",
        supported: true,
        riskLevel: "LEVEL_1_LOW_RISK_WRITE",
        requiredScopes: ["https://www.googleapis.com/auth/calendar.events"],
      },
      {
        action: "update_event",
        displayName: "Update Calendar Event",
        description: "Reschedule or modify attendees of an existing calendar event.",
        supported: true,
        riskLevel: "LEVEL_1_LOW_RISK_WRITE",
        requiredScopes: ["https://www.googleapis.com/auth/calendar.events"],
      },
      {
        action: "delete_event",
        displayName: "Delete Calendar Event",
        description: "Remove a scheduled appointment or meeting.",
        supported: true,
        // Deleting is not undoable and cancels the meeting for every attendee, so it needs approval.
        riskLevel: "LEVEL_2_EXTERNAL_COMMUNICATION",
        requiredScopes: ["https://www.googleapis.com/auth/calendar.events"],
      },
    ],
  },
  {
    key: "google_gmail",
    name: "Gmail (Google Workspace)",
    category: "PRODUCTIVITY",
    connectorType: "OAUTH",
    description: "Email search, unread inbox summaries, draft preparation, and authorized communications.",
    iconKey: "mail",
    supportedScopes: ["PERSONAL", "ORGANIZATION"],
    usedByAgents: ["personal_assistant", "operations", "sales", "finance"],
    capabilities: [
      {
        action: "search_messages",
        displayName: "Search Email Messages",
        description: "Query messages by sender, subject, date, or query string.",
        supported: true,
        riskLevel: "LEVEL_0_READ",
        requiredScopes: ["https://www.googleapis.com/auth/gmail.readonly"],
      },
      {
        action: "get_unread_summary",
        displayName: "Summarize Unread Emails",
        description: "Retrieve prioritized briefings of unread correspondence.",
        supported: true,
        riskLevel: "LEVEL_0_READ",
        requiredScopes: ["https://www.googleapis.com/auth/gmail.readonly"],
      },
      {
        action: "create_draft",
        displayName: "Create Email Draft",
        description: "Prepare an email draft without sending to external recipients.",
        supported: true,
        riskLevel: "LEVEL_1_LOW_RISK_WRITE",
        requiredScopes: ["https://www.googleapis.com/auth/gmail.compose"],
      },
      {
        action: "send_message",
        displayName: "Send Email Message",
        description: "Dispatch email directly to external recipients.",
        supported: true,
        riskLevel: "LEVEL_2_EXTERNAL_COMMUNICATION",
        requiredScopes: ["https://www.googleapis.com/auth/gmail.send"],
      },
    ],
  },
  {
    key: "google_drive",
    name: "Google Drive",
    category: "PRODUCTIVITY",
    connectorType: "OAUTH",
    description: "Cloud document repository, file search, spreadsheet reading, and folder management.",
    iconKey: "folder",
    supportedScopes: ["PERSONAL", "ORGANIZATION", "PROJECT"],
    usedByAgents: ["operations", "finance", "marketing", "personal_assistant"],
    capabilities: [
      {
        action: "search_files",
        displayName: "Search Drive Files",
        description: "Locate documents, spreadsheets, and presentations.",
        supported: true,
        riskLevel: "LEVEL_0_READ",
      },
      {
        action: "read_file_content",
        displayName: "Read Document Content",
        description: "Extract text and structured tabular data from cloud files.",
        supported: true,
        riskLevel: "LEVEL_0_READ",
      },
      {
        action: "upload_file",
        displayName: "Upload Generated Deliverable",
        description: "Save AI deliverables and presentations into Google Drive.",
        supported: true,
        riskLevel: "LEVEL_1_LOW_RISK_WRITE",
      },
    ],
  },
  {
    key: "microsoft_365",
    name: "Microsoft 365 & Graph",
    category: "PRODUCTIVITY",
    connectorType: "ENTERPRISE",
    description: "Enterprise Outlook emails, Teams messaging, OneDrive corporate documents, and Entra ID.",
    iconKey: "microsoft",
    supportedScopes: ["ORGANIZATION", "PROJECT"],
    usedByAgents: ["operations", "wsh_officer", "finance"],
    capabilities: [
      {
        action: "search_emails",
        displayName: "Search Outlook Emails",
        description: "Enterprise email search via Microsoft Graph API.",
        supported: true,
        riskLevel: "LEVEL_0_READ",
      },
      {
        action: "send_teams_message",
        displayName: "Send Teams Message",
        description: "Post operational notifications to Teams channels.",
        supported: true,
        riskLevel: "LEVEL_2_EXTERNAL_COMMUNICATION",
      },
    ],
  },

  // =========================================================================
  // 2. TRAVEL
  // =========================================================================
  {
    key: "transit_rail_maps",
    name: "Rail, Transit & Maps (ÖBB / Google Maps)",
    category: "TRAVEL",
    connectorType: "API_CREDENTIALS",
    description: "European Federal Railways (ÖBB Railjet), transit timetables, ferry connections, and GPS mapping.",
    iconKey: "map-pin",
    supportedScopes: ["PERSONAL", "ORGANIZATION"],
    usedByAgents: ["travel_planning"],
    capabilities: [
      {
        action: "get_transit_directions",
        displayName: "Get Rail & Ferry Transit Directions",
        description: "Compute train schedules (e.g. Vienna to Hallstatt via Attnang-Puchheim and ferry).",
        supported: true,
        riskLevel: "LEVEL_0_READ",
      },
    ],
  },

  // =========================================================================
  // 3. FINANCE
  // =========================================================================
  {
    key: "xero",
    name: "Xero Accounting",
    category: "FINANCE",
    connectorType: "OAUTH",
    description: "Invoicing, accounts receivable, balance sheets, bank reconciliation, and cash flow reporting.",
    iconKey: "file-text",
    supportedScopes: ["ORGANIZATION"],
    usedByAgents: ["finance", "operations"],
    capabilities: [
      {
        action: "get_financial_summary",
        displayName: "Get Financial Summary",
        description: "Read revenue, expenses, and current bank balances.",
        supported: true,
        riskLevel: "LEVEL_0_READ",
      },
      {
        action: "list_invoices",
        displayName: "List Outstanding Invoices",
        description: "Retrieve unpaid and overdue customer invoices.",
        supported: true,
        riskLevel: "LEVEL_0_READ",
      },
      {
        action: "create_invoice_draft",
        displayName: "Create Invoice Draft",
        description: "Prepare an invoice draft for review without sending.",
        supported: true,
        riskLevel: "LEVEL_1_LOW_RISK_WRITE",
      },
      {
        action: "record_supplier_payment",
        displayName: "Record Supplier Payment",
        description: "Process financial disbursement to a verified supplier account.",
        supported: true,
        riskLevel: "LEVEL_3_FINANCIAL", // Explicit approval required!
      },
    ],
  },
  {
    key: "stripe",
    name: "Stripe Payments",
    category: "FINANCE",
    connectorType: "API_CREDENTIALS",
    description: "Payment processing, customer subscriptions, dispute tracking, and transaction payouts.",
    iconKey: "credit-card",
    supportedScopes: ["ORGANIZATION"],
    usedByAgents: ["finance", "sales"],
    capabilities: [
      {
        action: "get_balance",
        displayName: "Get Stripe Balance",
        description: "Read available and pending transaction balances.",
        supported: true,
        riskLevel: "LEVEL_0_READ",
      },
      {
        action: "list_charges",
        displayName: "List Recent Charges",
        description: "Query customer payment history and status.",
        supported: true,
        riskLevel: "LEVEL_0_READ",
      },
      {
        action: "process_refund",
        displayName: "Process Customer Refund",
        description: "Refund funds to customer credit card.",
        supported: true,
        riskLevel: "LEVEL_3_FINANCIAL", // Explicit approval required!
      },
    ],
  },

  // =========================================================================
  // 4. COMMUNICATION
  // =========================================================================
  {
    key: "slack",
    name: "Slack",
    category: "COMMUNICATION",
    connectorType: "OAUTH",
    description: "Team channels, direct alerts, operational standup summaries, and incident dispatch.",
    iconKey: "message-square",
    supportedScopes: ["ORGANIZATION", "PROJECT"],
    usedByAgents: ["operations", "marketing", "sales"],
    capabilities: [
      {
        action: "read_channel_messages",
        displayName: "Read Slack Channels",
        description: "Summarize recent team discussions.",
        supported: true,
        riskLevel: "LEVEL_0_READ",
      },
      {
        action: "post_channel_message",
        displayName: "Post Message to Channel",
        description: "Send operational update to an internal Slack channel.",
        supported: true,
        riskLevel: "LEVEL_2_EXTERNAL_COMMUNICATION",
      },
    ],
  },
  {
    key: "telegram",
    name: "Telegram Bot",
    category: "COMMUNICATION",
    connectorType: "API_CREDENTIALS",
    description: "Instant mobile push alerts, executive priority channels, and automated reports.",
    iconKey: "send",
    supportedScopes: ["PERSONAL", "ORGANIZATION"],
    usedByAgents: ["personal_assistant", "operations"],
    capabilities: [
      {
        action: "send_alert",
        displayName: "Send Telegram Alert",
        description: "Send mobile push notification to verified chat ID.",
        supported: true,
        riskLevel: "LEVEL_2_EXTERNAL_COMMUNICATION",
      },
    ],
  },
  {
    key: "twilio",
    name: "Twilio Communications",
    category: "COMMUNICATION",
    connectorType: "API_CREDENTIALS",
    description: "Global SMS delivery, automated voice alerts, and critical operational broadcasts.",
    iconKey: "phone",
    supportedScopes: ["ORGANIZATION", "PROJECT"],
    usedByAgents: ["operations", "sales"],
    capabilities: [
      {
        action: "send_sms",
        displayName: "Send SMS Message",
        description: "Send text message to mobile number.",
        supported: true,
        riskLevel: "LEVEL_2_EXTERNAL_COMMUNICATION",
      },
    ],
  },
  {
    key: "whatsapp_business",
    name: "WhatsApp Business Cloud",
    category: "COMMUNICATION",
    connectorType: "API_CREDENTIALS",
    description: "Meta WhatsApp Cloud API for verified corporate notifications and client messaging.",
    iconKey: "message-circle",
    supportedScopes: ["ORGANIZATION"],
    usedByAgents: ["sales", "operations"],
    capabilities: [
      {
        action: "send_template_message",
        displayName: "Send WhatsApp Template",
        description: "Send pre-approved WhatsApp notification to customer.",
        supported: true,
        riskLevel: "LEVEL_2_EXTERNAL_COMMUNICATION",
      },
    ],
  },

  // =========================================================================
  // 5. FOOD & LIFESTYLE (HANDOFF CONNECTORS)
  // =========================================================================
  {
    key: "grab_food",
    name: "GrabFood / Food Delivery",
    category: "FOOD_LIFESTYLE",
    connectorType: "HANDOFF",
    description: "Corporate lunch catering, executive meal orders, and lifestyle food delivery handoff.",
    iconKey: "utensils",
    supportedScopes: ["PERSONAL", "ORGANIZATION"],
    usedByAgents: ["personal_assistant"],
    capabilities: [
      {
        action: "search_restaurants",
        displayName: "Search Nearby Restaurants",
        description: "Find catering and restaurant options matching dietary preferences.",
        supported: true,
        riskLevel: "LEVEL_0_READ",
      },
      {
        action: "order_food",
        displayName: "Place Food Delivery Order",
        description: "Handoff to GrabFood official application for payment and dispatch.",
        supported: false, // Handoff connector!
        riskLevel: "LEVEL_3_FINANCIAL",
        handoffUrlTemplate: "https://food.grab.com/sg/en/restaurants?search={query}",
        handoffLabel: "Continue in GrabFood App",
      },
    ],
  },
  {
    key: "lifestyle_shopping",
    name: "Groceries (FairPrice & Amazon.sg links)",
    category: "FOOD_LIFESTYLE",
    connectorType: "HANDOFF",
    description: "Search links for your grocery items on FairPrice and Amazon.sg. You check out on the store's own site.",
    iconKey: "shopping-bag",
    supportedScopes: ["PERSONAL", "ORGANIZATION"],
    usedByAgents: ["personal_assistant", "operations"],
    capabilities: [
      {
        action: "search_items",
        displayName: "Search Supplies & Groceries",
        description: "Open a store search for each item on your list.",
        supported: true,
        riskLevel: "LEVEL_0_READ",
      },
    ],
  },

  // =========================================================================
  // 6. TRANSPORT
  // =========================================================================
  {
    key: "grab_ride",
    name: "Grab / Mobility Handoff",
    category: "TRANSPORT",
    connectorType: "HANDOFF",
    description: "Corporate rides, airport transfers, and on-demand mobility dispatch.",
    iconKey: "car",
    supportedScopes: ["PERSONAL", "ORGANIZATION"],
    usedByAgents: ["personal_assistant", "travel_planning"],
    capabilities: [
      {
        action: "estimate_fare",
        displayName: "Estimate Ride Fare",
        description: "Calculate approximate transit time and vehicle pricing.",
        supported: true,
        riskLevel: "LEVEL_0_READ",
      },
      {
        action: "book_ride",
        displayName: "Book Ride Service",
        description: "Open Grab mobile application with destination pre-filled.",
        supported: false, // Handoff connector!
        riskLevel: "LEVEL_3_FINANCIAL",
        handoffUrlTemplate: "https://r.grab.com/pickup?dest={destination}",
        handoffLabel: "Continue in Grab App",
      },
    ],
  },

  // =========================================================================
  // 7. SHOPPING
  // =========================================================================
  {
    key: "shopify",
    name: "Shopify Commerce",
    category: "SHOPPING",
    connectorType: "API_CREDENTIALS",
    description: "Storefront products, inventory counts, customer order fulfillment, and sales reports.",
    iconKey: "shopping-cart",
    supportedScopes: ["ORGANIZATION"],
    usedByAgents: ["sales", "operations", "marketing"],
    capabilities: [
      {
        action: "get_orders",
        displayName: "Get Customer Orders",
        description: "Read recent e-commerce orders and shipping states.",
        supported: true,
        riskLevel: "LEVEL_0_READ",
      },
      {
        action: "update_inventory",
        displayName: "Update Product Inventory",
        description: "Adjust stock levels across fulfillment locations.",
        supported: true,
        riskLevel: "LEVEL_1_LOW_RISK_WRITE",
      },
    ],
  },

  // =========================================================================
  // 8. CONSTRUCTION & PROJECT SYSTEMS (ENTERPRISE CONNECTORS)
  // =========================================================================
  {
    key: "autodesk",
    name: "Autodesk Construction Cloud (BIM 360)",
    category: "CONSTRUCTION",
    connectorType: "ENTERPRISE",
    description: "Building Information Modeling (BIM), 3D architectural models, issue tracking, and construction drawings.",
    iconKey: "hard-hat",
    supportedScopes: ["PROJECT", "ORGANIZATION"],
    usedByAgents: ["wsh_officer", "operations"],
    capabilities: [
      {
        action: "query_project_documents",
        displayName: "Query Construction Drawings & Specs",
        description: "Search architectural blueprints, structural drawings, and safety plans for your project.",
        supported: true,
        riskLevel: "LEVEL_0_READ",
      },
      {
        action: "inspect_bim_model",
        displayName: "Inspect BIM 3D Clash & Safety Model",
        description: "Check spatial clashes and site perimeter hazard definitions.",
        supported: true,
        riskLevel: "LEVEL_0_READ",
      },
      {
        action: "create_safety_issue",
        displayName: "File Workplace Safety Observation (WSH)",
        description: "Log an official site inspection issue with photographic attachments.",
        supported: true,
        riskLevel: "LEVEL_1_LOW_RISK_WRITE",
      },
    ],
  },
  {
    key: "sharepoint_project",
    name: "Microsoft SharePoint (Project Docs)",
    category: "CONSTRUCTION",
    connectorType: "ENTERPRISE",
    description: "Site safety permits, structural inspection reports, progress claims, and project repository.",
    iconKey: "layers",
    supportedScopes: ["PROJECT", "ORGANIZATION"],
    usedByAgents: ["wsh_officer", "operations", "finance"],
    capabilities: [
      {
        action: "search_project_library",
        displayName: "Search Project Document Library",
        description: "Query project specifications, subcontractor filings, and regulatory submissions.",
        supported: true,
        riskLevel: "LEVEL_0_READ",
      },
      {
        action: "submit_permit_document",
        displayName: "Submit Regulatory Permit Document",
        description: "Transmit formal statutory compliance document to government authority.",
        supported: true,
        riskLevel: "LEVEL_2_EXTERNAL_COMMUNICATION", // Approval required!
      },
    ],
  },
  {
    key: "procore",
    name: "Procore Project Management",
    category: "CONSTRUCTION",
    connectorType: "ENTERPRISE",
    description: "Daily site logs, RFIs, submittals, safety inspection checklists, and subcontractor rosters.",
    iconKey: "briefcase",
    supportedScopes: ["PROJECT", "ORGANIZATION"],
    usedByAgents: ["wsh_officer", "operations"],
    capabilities: [
      {
        action: "get_daily_log",
        displayName: "Get Site Daily Logs",
        description: "Retrieve workforce headcount, weather conditions, and site events.",
        supported: true,
        riskLevel: "LEVEL_0_READ",
      },
      {
        action: "submit_rfi",
        displayName: "Submit Request for Information (RFI)",
        description: "Formal technical query to consulting engineers.",
        supported: true,
        riskLevel: "LEVEL_2_EXTERNAL_COMMUNICATION",
      },
    ],
  },

  // =========================================================================
  // 9. DEVELOPER & CUSTOM INTEGRATIONS
  // =========================================================================
  {
    key: "custom_rest_api",
    name: "Custom REST API Endpoint",
    category: "DEVELOPER",
    connectorType: "API_CREDENTIALS",
    description: "Connect proprietary internal corporate microservices, bespoke database endpoints, or private clouds.",
    iconKey: "code",
    supportedScopes: ["ORGANIZATION", "PROJECT"],
    usedByAgents: ["operations"],
    capabilities: [
      {
        action: "invoke_endpoint",
        displayName: "Invoke Custom API Endpoint",
        description: "Execute validated HTTPS GET/POST requests with mTLS or bearer authentication.",
        supported: true,
        riskLevel: "LEVEL_1_LOW_RISK_WRITE",
      },
    ],
  },
  {
    key: "mcp_server",
    name: "Model Context Protocol (MCP) Server",
    category: "DEVELOPER",
    connectorType: "API_CREDENTIALS",
    description: "Open MCP standard gateway connecting local filesystems, PostgreSQL databases, and custom tools.",
    iconKey: "cpu",
    supportedScopes: ["PERSONAL", "ORGANIZATION", "PROJECT"],
    usedByAgents: ["operations", "marketing", "personal_assistant"],
    capabilities: [
      {
        action: "query_mcp_tools",
        displayName: "Query MCP Dynamic Tools",
        description: "Discover and execute dynamic tool schemas advertised by remote MCP server.",
        supported: true,
        riskLevel: "LEVEL_0_READ",
      },
    ],
  },

  // =========================================================================
  // FREE PUBLIC INTELLIGENCE CONNECTORS (Zero-Auth / Zero-Key)
  // =========================================================================
  {
    key: "public_weather",
    name: "Global Weather Intelligence (Open-Meteo)",
    category: "TRAVEL",
    connectorType: "API_CREDENTIALS",
    description: "Real-time meteorological telemetry, rain radar, and 7-day temperature forecasts.",
    iconKey: "cloud-sun",
    isPublic: true,
    supportedScopes: ["PERSONAL", "ORGANIZATION", "PROJECT"],
    usedByAgents: ["travel_planning", "wsh_officer", "personal_assistant"],
    capabilities: [
      {
        action: "get_current_weather",
        displayName: "Get Live Weather",
        description: "Current temperature, humidity, and atmospheric conditions.",
        supported: true,
        riskLevel: "LEVEL_0_READ",
      },
    ],
  },
  {
    key: "public_fx",
    name: "Foreign Exchange Rates (ECB / Frankfurter)",
    category: "FINANCE",
    connectorType: "API_CREDENTIALS",
    description: "Live foreign exchange rates published by European Central Bank with EUR/SGD/USD parity.",
    iconKey: "dollar-sign",
    isPublic: true,
    supportedScopes: ["PERSONAL", "ORGANIZATION"],
    usedByAgents: ["travel_planning", "finance"],
    capabilities: [
      {
        action: "convert_currency",
        displayName: "Convert Currency",
        description: "Real-time exchange rate calculation with zero spread.",
        supported: true,
        riskLevel: "LEVEL_0_READ",
      },
    ],
  },
  {
    key: "public_browser",
    name: "DuckDuckGo Web Browser & Research",
    category: "DEVELOPER",
    connectorType: "API_CREDENTIALS",
    description: "Privacy-focused web search, fact verification, and official URL discovery.",
    iconKey: "globe",
    isPublic: true,
    supportedScopes: ["PERSONAL", "ORGANIZATION", "PROJECT"],
    usedByAgents: ["travel_planning", "marketing", "operations", "wsh_officer"],
    capabilities: [
      {
        action: "search_web",
        displayName: "Live Web Search",
        description: "Search web for verified facts, schedules, and official portals.",
        supported: true,
        riskLevel: "LEVEL_0_READ",
      },
    ],
  },
];

export class GatewayRegistry {
  private integrations = new Map<string, GatewayIntegration>();

  constructor() {
    for (const item of GATEWAY_INTEGRATIONS.filter((entry) => connectorAvailable(entry.key))) {
      this.integrations.set(item.key, item);
    }
  }

  get(key: string): GatewayIntegration | undefined {
    return this.integrations.get(key);
  }

  list(): GatewayIntegration[] {
    return Array.from(this.integrations.values());
  }

  listByCategory(category: IntegrationCategory): GatewayIntegration[] {
    return this.list().filter((i) => i.category === category);
  }

  listByScope(scope: IntegrationScope): GatewayIntegration[] {
    return this.list().filter((i) => i.supportedScopes.includes(scope));
  }

  getCapability(connectorKey: string, action: string): ConnectorCapability | undefined {
    const integration = this.get(connectorKey);
    return integration?.capabilities.find((c) => c.action === action);
  }

  /**
   * Universal Action Router: finds which connector handles a universal action
   */
  resolveConnectorForAction(action: string, preferredConnector?: string): GatewayIntegration | undefined {
    if (preferredConnector) {
      const direct = this.get(preferredConnector);
      if (direct?.capabilities.some((c) => c.action === action)) {
        return direct;
      }
    }
    return this.list().find((i) => i.capabilities.some((c) => c.action === action));
  }
}

export const gatewayRegistry = new GatewayRegistry();
