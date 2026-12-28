export interface ConnectorDocStep {
  title: string;
  description: string;
  codeSnippet?: string;
}

export interface ConnectorDocumentation {
  key: string;
  name: string;
  category: string;
  authType: "OAUTH2" | "API_KEY" | "BEARER_TOKEN" | "BASIC_AUTH" | "NO_AUTH";
  portalName: string;
  portalUrl: string;
  overview: string;
  quickSteps: ConnectorDocStep[];
  requiredScopes: string[];
  redirectUriDev?: string;
  redirectUriProd?: string;
  credentialFields: Array<{
    fieldKey: string;
    label: string;
    placeholder: string;
    secret?: boolean;
    optional?: boolean;
    helpText: string;
  }>;
  testingTip: string;
  supportedTools: Array<{
    key: string;
    name: string;
    description: string;
  }>;
}

export const CONNECTOR_DOCS: Record<string, ConnectorDocumentation> = {
  mcp_server: {
    key: "mcp_server",
    name: "Model Context Protocol (MCP) Server",
    category: "DEVELOPMENT",
    authType: "BEARER_TOKEN",
    portalName: "MCP transport specification",
    portalUrl: "https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http",
    overview: "Connect a trusted Streamable HTTP server. Your workspace chooses which agents can list its tools and request calls. Each call waits for your approval.",
    quickSteps: [
      {
        title: "Get the server endpoint",
        description: "Copy the server’s Streamable HTTP URL and a bearer token if your server requires one.",
      },
      {
        title: "Verify the connection",
        description: "Open Integrations and connect the MCP server. Enter its endpoint and the optional token.",
      },
      {
        title: "Grant agent access",
        description: "Open Permissions on the connection and enable the tools each agent needs. Review the target tool and arguments in Approvals before allowing a call.",
      },
    ],
    requiredScopes: [],
    credentialFields: [
      {
        fieldKey: "endpoint",
        label: "MCP server URL",
        placeholder: "https://tools.example.com/mcp",
        helpText: "Enter the HTTPS Streamable HTTP endpoint. For a local server, an operator can set NEXUS_MCP_LOCAL_ENDPOINT to its exact HTTP loopback URL.",
      },
      {
        fieldKey: "accessToken",
        label: "Bearer token",
        placeholder: "Paste a token if your server requires one",
        secret: true,
        optional: true,
        helpText: "Use an access token issued by the MCP server. NEXUS stores it encrypted.",
      },
    ],
    testingTip: "Verify and connect checks server access and reads its tool list. It leaves tool execution for the Approvals screen.",
    supportedTools: [
      { key: "mcp.list_tools", name: "List MCP tools", description: "Read the tool names and input schemas." },
      { key: "mcp.call_tool", name: "Request MCP tool call", description: "Review a specific tool and its arguments before allowing it to run." },
    ],
  },
  google_gmail: {
    key: "google_gmail",
    name: "Gmail (Google Workspace)",
    category: "COMMUNICATION",
    authType: "OAUTH2",
    portalName: "Google Cloud Console",
    portalUrl: "https://console.cloud.google.com/apis/credentials",
    overview:
      "In the NEXUS desktop app, just press Connect and sign in with Google: no keys needed. The steps below are only for people running their own NEXUS server with their own Google app. NEXUS can search and read emails and write drafts; sending always needs your approval.",
    quickSteps: [
      {
        title: "1. Create or Select a Google Cloud Project",
        description: "Navigate to the Google Cloud Console and select or create a project dedicated to NEXUS AI Operating System.",
      },
      {
        title: "2. Enable the Gmail API",
        description: "Go to 'APIs & Services' > 'Library', search for 'Gmail API', and click 'Enable'.",
      },
      {
        title: "3. Configure OAuth Consent Screen",
        description: "Under 'OAuth consent screen', select User Type (Internal for Google Workspace or External for standard Google accounts). Add the required Gmail scopes.",
      },
      {
        title: "4. Create OAuth 2.0 Web Application Credentials",
        description: "Go to 'Credentials' > 'Create Credentials' > 'OAuth client ID'. Select 'Web application' as the Application type.",
      },
      {
        title: "5. Add Authorized Redirect URIs",
        description: "Add both development and production redirect URIs to the Authorized redirect URIs list in your Google Cloud credential.",
        codeSnippet: "http://localhost:3000/api/nexus/connectors/oauth/callback\nhttps://nexusaios.space/api/nexus/connectors/oauth/callback",
      },
      {
        title: "6. Save Client ID and Client Secret",
        description: "Copy your Client ID and Client Secret into your NEXUS environment variables (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET) or enter them in the connection modal.",
      },
    ],
    requiredScopes: [
      "https://www.googleapis.com/auth/gmail.readonly",
      "https://www.googleapis.com/auth/gmail.compose",
    ],
    redirectUriDev: "http://localhost:3000/api/nexus/connectors/oauth/callback",
    redirectUriProd: "https://nexusaios.space/api/nexus/connectors/oauth/callback",
    credentialFields: [
      {
        fieldKey: "clientId",
        label: "Client ID",
        placeholder: "123456789-xxxxxx.apps.googleusercontent.com",
        helpText: "Found in Google Cloud Console > Credentials > OAuth 2.0 Client IDs",
      },
      {
        fieldKey: "clientSecret",
        label: "Client Secret",
        placeholder: "GOCSPX-xxxxxxxxxxxxxxxxxxxx",
        secret: true,
        helpText: "Encrypted server-side using AES-256-GCM before storage.",
      },
    ],
    testingTip: "Click 'Test Connection' in the card. NEXUS will call `gmail.users.getProfile` with user 'me' to verify active token validity.",
    supportedTools: [
      { key: "gmail_list_messages", name: "List Messages", description: "Query inbox with standard Gmail filters (e.g. is:unread label:important)." },
      { key: "gmail_get_message", name: "Get Message", description: "Fetch email subject, body, sender, and thread metadata." },
      { key: "gmail_send_message", name: "Send Message", description: "Send an email directly from your connected address (requires Tier 3 confirmation)." },
      { key: "gmail_create_draft", name: "Create Draft", description: "Prepare a draft email without sending it immediately." },
      { key: "gmail_list_threads", name: "List Threads", description: "Search conversation threads for multi-turn email contexts." },
      { key: "gmail_get_profile", name: "Get Profile", description: "Verify email address and message count statistics." },
    ],
  },

  google_calendar: {
    key: "google_calendar",
    name: "Google Calendar",
    category: "PRODUCTIVITY",
    authType: "OAUTH2",
    portalName: "Google Cloud Console",
    portalUrl: "https://console.cloud.google.com/apis/credentials",
    overview:
      "Empowers Executive Assistant and Operations agents to check your availability, schedule meetings, resolve scheduling conflicts, and create Google Meet invites.",
    quickSteps: [
      {
        title: "1. Enable Google Calendar API",
        description: "In Google Cloud Console > APIs & Services > Library, enable 'Google Calendar API'.",
      },
      {
        title: "2. Authorize Scopes",
        description: "Add `https://www.googleapis.com/auth/calendar` and `https://www.googleapis.com/auth/calendar.events` to your OAuth consent screen.",
      },
      {
        title: "3. Configure Redirect URIs",
        description: "Ensure the NEXUS redirect URIs are configured in the OAuth Web application client.",
        codeSnippet: "http://localhost:3000/api/nexus/connectors/oauth/callback\nhttps://nexusaios.space/api/nexus/connectors/oauth/callback",
      },
    ],
    requiredScopes: [
      "https://www.googleapis.com/auth/calendar.readonly",
      "https://www.googleapis.com/auth/calendar.events",
    ],
    redirectUriDev: "http://localhost:3000/api/nexus/connectors/oauth/callback",
    redirectUriProd: "https://nexusaios.space/api/nexus/connectors/oauth/callback",
    credentialFields: [
      {
        fieldKey: "clientId",
        label: "Client ID",
        placeholder: "123456789-xxxxxx.apps.googleusercontent.com",
        helpText: "Client ID from your Google Cloud Console OAuth 2.0 configuration.",
      },
      {
        fieldKey: "clientSecret",
        label: "Client Secret",
        placeholder: "GOCSPX-xxxxxxxxxxxxxxxxxxxx",
        secret: true,
        helpText: "OAuth Client Secret stored with AES-256-GCM encryption.",
      },
    ],
    testingTip: "NEXUS verifies the connection by listing the primary calendar's upcoming 10 events.",
    supportedTools: [
      { key: "calendar_list_events", name: "List Events", description: "Search scheduled meetings and events within a time window." },
      { key: "calendar_create_event", name: "Create Event", description: "Schedule a calendar event with attendees, location, and Google Meet link." },
      { key: "calendar_get_event", name: "Get Event", description: "Retrieve complete details for a specific calendar event." },
      { key: "calendar_delete_event", name: "Delete Event", description: "Cancel or remove an event from the calendar." },
      { key: "calendar_check_freebusy", name: "Check Availability", description: "Query free/busy slots across team schedules." },
    ],
  },

  google_drive: {
    key: "google_drive",
    name: "Google Drive",
    category: "STORAGE",
    authType: "OAUTH2",
    portalName: "Google Cloud Console",
    portalUrl: "https://console.cloud.google.com/apis/credentials",
    overview:
      "Allows AI agents to locate documents, read shared company spreadsheets and proposals, and organize workspace folders.",
    quickSteps: [
      {
        title: "1. Enable Google Drive API",
        description: "In Google Cloud Console > APIs & Services > Library, enable 'Google Drive API'.",
      },
      {
        title: "2. Add Drive Scopes",
        description: "Add `https://www.googleapis.com/auth/drive.readonly` or `https://www.googleapis.com/auth/drive.file`.",
      },
    ],
    requiredScopes: [
      "https://www.googleapis.com/auth/drive.readonly",
      "https://www.googleapis.com/auth/drive.file",
    ],
    redirectUriDev: "http://localhost:3000/api/nexus/connectors/oauth/callback",
    redirectUriProd: "https://nexusaios.space/api/nexus/connectors/oauth/callback",
    credentialFields: [
      {
        fieldKey: "clientId",
        label: "Client ID",
        placeholder: "123456789-xxxxxx.apps.googleusercontent.com",
        helpText: "OAuth Client ID from Google Cloud Console.",
      },
      {
        fieldKey: "clientSecret",
        label: "Client Secret",
        placeholder: "GOCSPX-xxxxxxxxxxxxxxxxxxxx",
        secret: true,
        helpText: "Encrypted securely.",
      },
    ],
    testingTip: "NEXUS queries `drive.about.get` to test storage quota and user identity.",
    supportedTools: [
      { key: "drive_search_files", name: "Search Files", description: "Query files by name, type, and modified dates." },
      { key: "drive_get_file_metadata", name: "Get File Metadata", description: "Inspect permissions, owner, and web view links." },
      { key: "drive_read_file_content", name: "Read File Content", description: "Read exported text or PDF content for neural synthesis." },
      { key: "drive_create_folder", name: "Create Folder", description: "Create structured organizational directories in Drive." },
    ],
  },

  github: {
    key: "github",
    name: "GitHub",
    category: "DEVELOPMENT",
    authType: "OAUTH2",
    portalName: "GitHub Developer Settings",
    portalUrl: "https://github.com/settings/developers",
    overview:
      "Integrates with your GitHub repositories, pull requests, issues, and commits. Agents can inspect code, review PRs, triage bug reports, and create tracking issues.",
    quickSteps: [
      {
        title: "1. Register a new OAuth App or Personal Access Token",
        description: "Go to GitHub Settings > Developer settings > OAuth Apps > 'New OAuth App' (or create a Fine-grained PAT under Personal access tokens).",
      },
      {
        title: "2. Set Application Name & Homepage",
        description: "Application name: 'NEXUS AI Workforce', Homepage URL: 'https://nexusaios.space'.",
      },
      {
        title: "3. Set Authorization Callback URL",
        description: "Set the Authorization callback URL matching your active environment.",
        codeSnippet: "http://localhost:3000/api/nexus/connectors/oauth/callback\nhttps://nexusaios.space/api/nexus/connectors/oauth/callback",
      },
      {
        title: "4. Generate Client Secret",
        description: "Generate a client secret and configure GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET.",
      },
    ],
    requiredScopes: ["repo", "read:user", "read:org"],
    redirectUriDev: "http://localhost:3000/api/nexus/connectors/oauth/callback",
    redirectUriProd: "https://nexusaios.space/api/nexus/connectors/oauth/callback",
    credentialFields: [
      {
        fieldKey: "clientId",
        label: "Client ID / Personal Token",
        placeholder: "Iv1.xxxxxxxxxxxx or ghp_xxxxxxxxxxxxxxxxxxxx",
        helpText: "OAuth Client ID or GitHub Personal Access Token (classic or fine-grained).",
      },
      {
        fieldKey: "clientSecret",
        label: "Client Secret (OAuth only)",
        placeholder: "GITHUB_TOKEN_PLACEHOLDER",
        secret: true,
        helpText: "Leave blank if using a Personal Access Token directly.",
      },
    ],
    testingTip: "Verified by requesting GitHub's `/user` endpoint to confirm authenticated username and organization scopes.",
    supportedTools: [
      { key: "github_list_repos", name: "List Repositories", description: "List accessible user and organization repositories." },
      { key: "github_list_issues", name: "List Issues", description: "Filter repository issues by state, label, and assignee." },
      { key: "github_create_issue", name: "Create Issue", description: "File a structured bug report or task with markdown description." },
      { key: "github_list_pull_requests", name: "List Pull Requests", description: "View open pull requests and code review requests." },
      { key: "github_get_pull_request", name: "Get Pull Request", description: "Fetch PR diff summary, comments, and CI/CD status." },
      { key: "github_get_file_contents", name: "Get File Contents", description: "Read repository source code for agent code audits." },
      { key: "github_search_code", name: "Search Code", description: "Search across codebases for function signatures and patterns." },
    ],
  },

  slack: {
    key: "slack",
    name: "Slack",
    category: "COMMUNICATION",
    authType: "OAUTH2",
    portalName: "Slack API App Management",
    portalUrl: "https://api.slack.com/apps",
    overview:
      "Connects NEXUS agents directly to Slack channels. Agents can summarize discussions, answer teammate inquiries, and post automated status briefs.",
    quickSteps: [
      {
        title: "1. Create a New Slack App",
        description: "Navigate to api.slack.com/apps > 'Create New App' > 'From scratch'. Name your app 'NEXUS Assistant' and select your workspace.",
      },
      {
        title: "2. Configure Bot Scopes",
        description: "Navigate to 'OAuth & Permissions' > 'Scopes' > 'Bot Token Scopes'. Add: channels:read, chat:write, channels:history, users:read.",
      },
      {
        title: "3. Configure Redirect URL",
        description: "In 'OAuth & Permissions' > 'Redirect URLs', add your callback URL.",
        codeSnippet: "http://localhost:3000/api/nexus/connectors/oauth/callback\nhttps://nexusaios.space/api/nexus/connectors/oauth/callback",
      },
      {
        title: "4. Install to Workspace or Copy Bot Token",
        description: "Install the app to your workspace and copy the Bot User OAuth Token (`xoxb-...`) or Client Secret.",
      },
    ],
    requiredScopes: [
      "channels:read",
      "channels:history",
      "chat:write",
      "users:read",
      "team:read",
    ],
    redirectUriDev: "http://localhost:3000/api/nexus/connectors/oauth/callback",
    redirectUriProd: "https://nexusaios.space/api/nexus/connectors/oauth/callback",
    credentialFields: [
      {
        fieldKey: "botToken",
        label: "Bot User OAuth Token (xoxb-...) or Token",
        placeholder: "xoxb-123456789-xxxxxxxxxxxxxxxxxxxx",
        secret: true,
        helpText: "Found under OAuth & Permissions in your Slack App Dashboard.",
      },
    ],
    testingTip: "NEXUS calls `auth.test` to verify workspace domain, team ID, and bot identity.",
    supportedTools: [
      { key: "slack_send_message", name: "Send Message", description: "Post formatted messages to Slack public or private channels." },
      { key: "slack_list_channels", name: "List Channels", description: "List accessible channels and discussion rooms." },
      { key: "slack_get_channel_history", name: "Get Channel History", description: "Summarize recent team conversations and decisions." },
      { key: "slack_get_users", name: "Get Users", description: "Look up workspace members and contact emails." },
    ],
  },

  notion: {
    key: "notion",
    name: "Notion",
    category: "PRODUCTIVITY",
    authType: "BEARER_TOKEN",
    portalName: "Notion Integrations Dashboard",
    portalUrl: "https://www.notion.so/my-integrations",
    overview:
      "Allows agents to query company wikis, read product specs, create database entries, and publish meeting summaries into your Notion workspace.",
    quickSteps: [
      {
        title: "1. Create an Internal Integration",
        description: "Go to notion.so/my-integrations and click '+ New integration'. Select your Associated workspace and choose 'Internal'.",
      },
      {
        title: "2. Configure Capabilities",
        description: "Ensure 'Read content', 'Update content', and 'Insert content' capabilities are checked.",
      },
      {
        title: "3. Copy Internal Integration Secret",
        description: "Copy the Secret token starting with `secret_...` (or `ntn_...`).",
      },
      {
        title: "4. Connect Pages to Integration",
        description: "In Notion, open the parent pages or databases you want NEXUS to access. Click '...' (top right) > 'Connect to' > select your integration name.",
      },
    ],
    requiredScopes: ["read_content", "insert_content", "update_content"],
    credentialFields: [
      {
        fieldKey: "token",
        label: "Internal Integration Secret",
        placeholder: "secret_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
        secret: true,
        helpText: "Paste your Notion integration token. It will be encrypted with AES-256-GCM.",
      },
    ],
    testingTip: "NEXUS queries Notion's `/v1/users/me` endpoint to confirm token authorization.",
    supportedTools: [
      { key: "notion_search", name: "Search Pages & Databases", description: "Search across all connected Notion documents and databases." },
      { key: "notion_get_page", name: "Get Page Content", description: "Read page blocks, headers, and markdown-formatted text." },
      { key: "notion_create_page", name: "Create Page", description: "Create a new page in a database or parent page." },
      { key: "notion_query_database", name: "Query Database", description: "Filter and sort rows in Notion tables, boards, and lists." },
    ],
  },

  stripe: {
    key: "stripe",
    name: "Stripe",
    category: "FINANCE",
    authType: "API_KEY",
    portalName: "Stripe Developer Dashboard",
    portalUrl: "https://dashboard.stripe.com/apikeys",
    overview:
      "Empowers Finance and Sales agents to review customer subscriptions, inspect invoices, verify payment statuses, and retrieve balance summaries.",
    quickSteps: [
      {
        title: "1. Open Stripe Dashboard",
        description: "Sign in to dashboard.stripe.com and choose Test Mode (recommended for staging) or Live Mode.",
      },
      {
        title: "2. Generate a Restricted API Key",
        description: "Navigate to Developers > API Keys. Click 'Create restricted key'.",
      },
      {
        title: "3. Grant Specific Permissions",
        description: "Set Charges: Read, Customers: Read, Invoices: Read, Subscriptions: Read, Balance: Read.",
      },
      {
        title: "4. Copy Secret Key",
        description: "Copy the key starting with `rk_live_...` or `rk_test_...` (or standard secret key `sk_...`).",
      },
    ],
    requiredScopes: ["charges.read", "customers.read", "invoices.read", "balance.read"],
    credentialFields: [
      {
        fieldKey: "apiKey",
        label: "Stripe Secret / Restricted Key",
        placeholder: "rk_live_... or sk_test_...",
        secret: true,
        helpText: "Restricted keys with read-only access are strongly recommended for safety.",
      },
    ],
    testingTip: "NEXUS verifies credentials by querying `/v1/balance` to confirm account identity and active currency.",
    supportedTools: [
      { key: "stripe_get_balance", name: "Get Account Balance", description: "Retrieve available and pending balances across supported currencies." },
      { key: "stripe_list_charges", name: "List Charges", description: "Review recent credit card charges, refunds, and payment statuses." },
      { key: "stripe_list_customers", name: "List Customers", description: "Search customer records by email or name." },
      { key: "stripe_list_invoices", name: "List Invoices", description: "Review unpaid, paid, or past due customer invoices." },
    ],
  },

  hubspot: {
    key: "hubspot",
    name: "HubSpot CRM",
    category: "CRM",
    authType: "BEARER_TOKEN",
    portalName: "HubSpot Private Apps",
    portalUrl: "https://app.hubspot.com/settings-private-apps",
    overview:
      "Equips Sales and Marketing agents with live CRM access to search contacts, view company deals, update pipeline stages, and create leads.",
    quickSteps: [
      {
        title: "1. Open HubSpot Settings",
        description: "In your HubSpot portal, click the Settings gear icon in the main navigation bar.",
      },
      {
        title: "2. Create a Private App",
        description: "In the left sidebar, navigate to Integrations > 'Private Apps', then click 'Create a private app'.",
      },
      {
        title: "3. Name the App & Set Scopes",
        description: "Name it 'NEXUS CRM Bridge'. In Scopes tab, enable: crm.objects.contacts.read, crm.objects.contacts.write, crm.objects.deals.read, crm.objects.companies.read.",
      },
      {
        title: "4. Generate Access Token",
        description: "Click 'Create app', then 'Continue creating'. Copy the generated Bearer Token (`pat-na1-...`).",
      },
    ],
    requiredScopes: [
      "crm.objects.contacts.read",
      "crm.objects.contacts.write",
      "crm.objects.deals.read",
      "crm.objects.companies.read",
    ],
    credentialFields: [
      {
        fieldKey: "token",
        label: "HubSpot Private App Access Token",
        placeholder: "pat-na1-xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
        secret: true,
        helpText: "Private App token generated in your HubSpot portal settings.",
      },
    ],
    testingTip: "NEXUS tests your token against `/crm/v3/objects/contacts?limit=1` to ensure valid CRM authentication.",
    supportedTools: [
      { key: "hubspot_list_contacts", name: "List Contacts", description: "Fetch CRM contacts with emails, phone numbers, and lifecycles." },
      { key: "hubspot_get_contact", name: "Get Contact", description: "Fetch complete timeline and custom properties for a contact." },
      { key: "hubspot_create_contact", name: "Create Contact", description: "Add a new prospective customer directly to HubSpot." },
      { key: "hubspot_list_deals", name: "List Deals", description: "Review sales pipeline deal sizes, stages, and close dates." },
      { key: "hubspot_list_companies", name: "List Companies", description: "Lookup corporate accounts and associated team members." },
    ],
  },

  shopify: {
    key: "shopify",
    name: "Shopify",
    category: "COMMERCE",
    authType: "API_KEY",
    portalName: "Shopify Admin / Apps",
    portalUrl: "https://admin.shopify.com",
    overview:
      "Connects eCommerce operations to NEXUS. Agents can inspect fulfillment status, summarize revenue and inventory, and look up customer orders.",
    quickSteps: [
      {
        title: "1. Open Shopify Admin Apps Settings",
        description: "In Shopify Admin, go to Settings > Apps and sales channels > 'Develop apps'.",
      },
      {
        title: "2. Create a Custom App",
        description: "Click 'Create an app'. Name it 'NEXUS Workforce'.",
      },
      {
        title: "3. Configure Admin API Scopes",
        description: "Select 'Configure Admin API scopes'. Select: read_orders, read_products, read_inventory, read_customers.",
      },
      {
        title: "4. Install App & Reveal Token",
        description: "Click 'Install app'. Reveal and copy the Admin API access token (`shpat_...`).",
      },
    ],
    requiredScopes: ["read_orders", "read_products", "read_inventory", "read_customers"],
    credentialFields: [
      {
        fieldKey: "shopDomain",
        label: "Store Myshopify Domain",
        placeholder: "your-store.myshopify.com",
        helpText: "Your permanent myshopify.com subdomain.",
      },
      {
        fieldKey: "accessToken",
        label: "Admin API Access Token",
        placeholder: "shpat_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
        secret: true,
        helpText: "Found in your custom app under API credentials.",
      },
    ],
    testingTip: "NEXUS calls `/admin/api/2024-01/shop.json` to verify store currency, domain, and API permission validity.",
    supportedTools: [
      { key: "shopify_get_shop_info", name: "Get Shop Info", description: "Inspect store profile, primary currency, and domain settings." },
      { key: "shopify_list_orders", name: "List Orders", description: "Review recent orders, financial status, and fulfillment states." },
      { key: "shopify_list_products", name: "List Products", description: "Query catalog items, variants, and stock status." },
      { key: "shopify_get_inventory", name: "Get Inventory", description: "Monitor stock quantities across fulfillment locations." },
    ],
  },

  flight_prices: {
    key: "flight_prices",
    name: "Travel Prices (Flights, Hotels & Transport)",
    category: "TRAVEL",
    authType: "API_KEY",
    portalName: "Firecrawl Dashboard",
    portalUrl: "https://www.firecrawl.dev/app/api-keys",
    overview:
      "Live Google Flights fares and Booking.com hotel prices for any destination, priced for your market (default Singapore, SGD), fetched through Firecrawl's Alexandria data providers. No airline or hotel partner accounts: agents compare prices and hand you a booking link.",
    quickSteps: [
      { title: "1. Get a Firecrawl API key", description: "Sign in at https://www.firecrawl.dev/app/api-keys and copy a key starting with fc-." },
      { title: "2. Paste it into NEXUS", description: "Integrations > Flight Prices (Google Flights) > Connect, paste the key, Test & Connect." },
      { title: "3. Ask a travel agent", description: "Example: \"Cheapest non-stop flights from SIN to HAN on 15 November for 2 adults\". Each search costs about 5 Firecrawl credits." },
    ],
    requiredScopes: [],
    credentialFields: [
      {
        fieldKey: "apiKey",
        label: "Firecrawl API Key",
        placeholder: "fc-...",
        secret: true,
        helpText: "From the Firecrawl dashboard, API Keys page.",
      },
    ],
    testingTip: "NEXUS runs a one-result Firecrawl web search to verify the key (about 1 credit).",
    supportedTools: [
      { key: "flights_search_prices", name: "Search Flight Prices", description: "Live Google Flights fares with airline, times, stops, duration and a booking link." },
      { key: "hotels_search_prices", name: "Search Hotel Prices", description: "Live Booking.com stays with review score, total price, cancellation flags and a booking link." },
      { key: "transport_route_options", name: "Ground Transport Options", description: "Worldwide ways to travel between two places with operators, durations and price ranges (Rome2Rio)." },
      { key: "transport_search_tickets_asia", name: "Bus, Train & Transfer Tickets (Asia)", description: "Dated bookable trips across Asia with times and prices (12Go)." },
      { key: "flights_cheapest_dates", name: "Cheapest Travel Dates", description: "Cheapest departure days or months for a route from Skyscanner's cached fare calendar." },
      { key: "activities_search", name: "Search Tours & Activities", description: "Tours, day trips and tickets from GetYourGuide, Klook, Viator, Tripadvisor and Trip.com with price hints and links." },
      { key: "activities_get_details", name: "Activity Details", description: "Price, duration, rating, inclusions and cancellation terms of one activity page." },
    ],
  },

  duffel: {
    key: "duffel",
    name: "Duffel Flights",
    category: "TRAVEL",
    authType: "API_KEY",
    portalName: "Duffel Dashboard",
    portalUrl: "https://app.duffel.com",
    overview:
      "Gives NEXUS travel agents live airline search and booking across 300+ carriers. Test tokens return sandbox Duffel Airways offers; live tokens return real fares and bookings charge your Duffel balance after explicit approval.",
    quickSteps: [
      { title: "1. Create a Duffel account", description: "Sign up at https://app.duffel.com and open the dashboard." },
      { title: "2. Create an access token", description: "Developers > Access tokens > Create token. Start with a test token (duffel_test_...). Switch to a live token only when you have topped up your balance and want real bookings." },
      { title: "3. Paste the token into NEXUS", description: "Integrations > Duffel Flights > Connect, paste the token, Test & Connect." },
      { title: "4. Ask a travel agent for flights", description: "Example: \"Find the cheapest non-stop SIN to HAN flights on 15 November for 2 adults\". Booking always pauses for your approval." },
    ],
    requiredScopes: [],
    credentialFields: [
      {
        fieldKey: "apiKey",
        label: "Duffel Access Token",
        placeholder: "duffel_test_... or duffel_live_...",
        secret: true,
        helpText: "From Duffel Dashboard > Developers > Access tokens.",
      },
    ],
    testingTip: "NEXUS calls `/air/airlines?limit=1` with your token to verify access and detect test versus live mode.",
    supportedTools: [
      { key: "duffel_search_flights", name: "Search Flights", description: "Live offers for a route and date, sorted by price." },
      { key: "duffel_get_offer", name: "Get Flight Offer", description: "Full detail of one offer: segments, baggage, conditions, expiry." },
      { key: "duffel_book_flight", name: "Book Flight", description: "Book and pay from balance. Always requires explicit approval." },
      { key: "duffel_get_order", name: "Get Booking", description: "Booking reference, itinerary and payment status for an order." },
    ],
  },

  telegram: {
    key: "telegram",
    name: "Telegram Bot",
    category: "COMMUNICATION",
    authType: "API_KEY",
    portalName: "Telegram BotFather",
    portalUrl: "https://t.me/BotFather",
    overview:
      "Connects NEXUS agents directly to Telegram chats or channels. Receive critical system alerts, send broadcast notices, and query bot updates.",
    quickSteps: [
      {
        title: "1. Open Telegram & Chat with BotFather",
        description: "Search for @BotFather in Telegram or visit https://t.me/BotFather.",
      },
      {
        title: "2. Create a New Bot",
        description: "Send `/newbot` and follow the prompts to choose a display name and username (ending in 'bot').",
      },
      {
        title: "3. Copy API Token",
        description: "BotFather will return a token formatted like `123456789:ABCdefGhIJKlmNoPQRsTUVwxyZ`.",
      },
      {
        title: "4. Obtain Your Chat ID",
        description: "Start a chat with your new bot and send a message. You can use `@userinfobot` or call `getUpdates` to get your numeric Chat ID.",
      },
    ],
    requiredScopes: ["bot:send_message", "bot:get_updates"],
    credentialFields: [
      {
        fieldKey: "botToken",
        label: "Bot Token",
        placeholder: "123456789:ABCdefGhIJKlmNoPQRsTUVwxyZ",
        secret: true,
        helpText: "The unique token provided by @BotFather upon bot creation.",
      },
      {
        fieldKey: "defaultChatId",
        label: "Default Chat / Channel ID (Optional)",
        placeholder: "987654321 or @channelname",
        helpText: "Target chat ID for automated notifications.",
      },
    ],
    testingTip: "NEXUS calls `getMe` on the Telegram Bot API to verify bot username and responsiveness.",
    supportedTools: [
      { key: "telegram_get_bot_info", name: "Get Bot Info", description: "Verify bot profile, username, and supported command list." },
      { key: "telegram_send_message", name: "Send Message", description: "Deliver rich formatted messages to designated Telegram chats." },
      { key: "telegram_get_updates", name: "Get Updates", description: "Retrieve incoming messages and commands received by the bot." },
      { key: "telegram_send_alert", name: "Send Priority Alert", description: "Send urgent operational notifications with visual indicators." },
    ],
  },

  twilio: {
    key: "twilio",
    name: "Twilio SMS & Voice",
    category: "COMMUNICATION",
    authType: "BASIC_AUTH",
    portalName: "Twilio Console",
    portalUrl: "https://console.twilio.com",
    overview:
      "Allows NEXUS agents to send SMS alerts, verify customer phone numbers, and coordinate automated telephony notifications.",
    quickSteps: [
      {
        title: "1. Open Twilio Console",
        description: "Sign in to console.twilio.com and view your Project Info dashboard.",
      },
      {
        title: "2. Locate Account SID & Auth Token",
        description: "On the dashboard, find 'Account SID' (starts with `AC...`) and click 'View Auth Token'.",
      },
      {
        title: "3. Purchase or Select a Twilio Phone Number",
        description: "Ensure you have an active Twilio phone number with SMS capabilities enabled.",
      },
    ],
    requiredScopes: ["messages:create", "messages:read"],
    credentialFields: [
      {
        fieldKey: "accountSid",
        label: "Account SID",
        placeholder: "ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
        helpText: "Found on your Twilio Console dashboard.",
      },
      {
        fieldKey: "authToken",
        label: "Auth Token",
        placeholder: "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
        secret: true,
        helpText: "Twilio primary Auth Token.",
      },
      {
        fieldKey: "fromNumber",
        label: "Twilio Phone Number (E.164)",
        placeholder: "+15005550006",
        helpText: "Your provisioned Twilio phone number in international format.",
      },
    ],
    testingTip: "NEXUS queries the Twilio Account resource endpoint to verify credentials and account status.",
    supportedTools: [
      { key: "twilio_send_sms", name: "Send SMS", description: "Send outbound SMS messages to any verified phone number." },
      { key: "twilio_list_messages", name: "List Messages", description: "Review outbound and inbound message delivery logs." },
      { key: "twilio_get_account", name: "Get Account Info", description: "Check current account balance and active status." },
    ],
  },

  microsoft_365: {
    key: "microsoft_365",
    name: "Microsoft 365 (Outlook, Calendar, OneDrive)",
    category: "PRODUCTIVITY",
    authType: "OAUTH2",
    portalName: "Microsoft account",
    portalUrl: "https://account.microsoft.com/",
    overview:
      "Reads your Outlook mail, calendar and OneDrive files so NEXUS can answer questions about them. Read-only: NEXUS cannot send, change or delete anything. No setup or developer keys needed.",
    quickSteps: [
      {
        title: "1. Press Connect",
        description: "On the Microsoft 365 card, press Connect. Microsoft's own sign-in page opens in your browser.",
      },
      {
        title: "2. Pick your account and approve",
        description: "Choose the Microsoft account you want NEXUS to read (Outlook.com, Hotmail, Live or a work account) and press Accept. Your password stays with Microsoft.",
      },
      {
        title: "3. Let your assistants use it",
        description: "Back in NEXUS the card shows Connected. Open Permissions on the card and tick the assistants that may read your mail, calendar or files.",
      },
      {
        title: "Work or school account?",
        description: "Some companies only allow apps their IT admin has approved. If Microsoft says you need admin approval, ask your IT team, or connect a personal account instead.",
      },
    ],
    requiredScopes: ["User.Read", "Mail.Read", "Calendars.Read", "Files.Read", "offline_access"],
    credentialFields: [],
    testingTip: "After connecting, press Test on the card, or ask: \"What's on my Outlook calendar tomorrow?\"",
    supportedTools: [
      { key: "microsoft.get_profile", name: "Get User Profile", description: "Your name and email from Microsoft." },
      { key: "microsoft.list_messages", name: "List Outlook Emails", description: "Recent or searched Outlook mail (read-only)." },
      { key: "microsoft.list_events", name: "List Calendar Events", description: "Upcoming events from your Outlook calendar." },
      { key: "microsoft.list_files", name: "List OneDrive Files", description: "Files in your OneDrive (read-only)." },
    ],
  },
  whatsapp_business: {
    key: "whatsapp_business",
    name: "WhatsApp Business Cloud",
    category: "COMMUNICATION",
    authType: "BEARER_TOKEN",
    portalName: "Meta for Developers",
    portalUrl: "https://developers.facebook.com/apps",
    overview:
      "Integrates WhatsApp Business Cloud API. Agents can send transactional customer updates, dispatch support notifications, and interact with customers.",
    quickSteps: [
      {
        title: "1. Create App on Meta for Developers",
        description: "Go to developers.facebook.com/apps and click 'Create App'. Select 'Business' as the app type.",
      },
      {
        title: "2. Add WhatsApp Product",
        description: "In the App Dashboard, click 'Set up' on the WhatsApp product card.",
      },
      {
        title: "3. Obtain Phone Number ID and Access Token",
        description: "Navigate to WhatsApp > 'API Setup'. Copy the temporary or system user access token and Phone Number ID.",
      },
      {
        title: "4. Create System User for Permanent Token",
        description: "In Meta Business Manager > Users > System Users, generate a permanent token with `whatsapp_business_messaging` scope.",
      },
    ],
    requiredScopes: ["whatsapp_business_messaging", "whatsapp_business_management"],
    credentialFields: [
      {
        fieldKey: "phoneNumberId",
        label: "WhatsApp Phone Number ID",
        placeholder: "109876543210987",
        helpText: "Found under WhatsApp > API Setup in Meta developer console.",
      },
      {
        fieldKey: "accessToken",
        label: "System User Access Token",
        placeholder: "EAA...",
        secret: true,
        helpText: "Permanent System User Token from Meta Business Manager.",
      },
    ],
    testingTip: "Verify and connect checks the registered phone number with Meta’s Graph API. It does not send a message.",
    supportedTools: [
      { key: "whatsapp_send_text_message", name: "Send Text Message", description: "Deliver direct messages to recipient WhatsApp numbers." },
      { key: "whatsapp_send_template", name: "Send Template Message", description: "Dispatch pre-approved transactional WhatsApp templates." },
      { key: "whatsapp_get_phone_number_info", name: "Get Phone Info", description: "Inspect display name, quality rating, and messaging limit." },
    ],
  },

  xero: {
    key: "xero",
    name: "Xero Accounting",
    category: "FINANCE",
    authType: "OAUTH2",
    portalName: "Xero Developer Portal",
    portalUrl: "https://developer.xero.com/app/manage",
    overview:
      "Empowers the Finance agent with live ledger visibility, accounts receivable status, invoice creation, and contact reconciliation in Xero.",
    quickSteps: [
      {
        title: "1. Register a Xero App",
        description: "Sign in to developer.xero.com and click 'New App'. Choose 'Web app'.",
      },
      {
        title: "2. Set Redirect URI",
        description: "Add the NEXUS OAuth callback URL to the Redirect URIs list.",
        codeSnippet: "http://localhost:3000/api/nexus/connectors/oauth/callback\nhttps://nexusaios.space/api/nexus/connectors/oauth/callback",
      },
      {
        title: "3. Copy Client ID and Secret",
        description: "Generate a Client Secret and copy both Client ID and Secret.",
      },
    ],
    requiredScopes: [
      "accounting.transactions",
      "accounting.contacts",
      "accounting.settings.read",
      "offline_access",
    ],
    redirectUriDev: "http://localhost:3000/api/nexus/connectors/oauth/callback",
    redirectUriProd: "https://nexusaios.space/api/nexus/connectors/oauth/callback",
    credentialFields: [
      {
        fieldKey: "clientId",
        label: "Xero Client ID",
        placeholder: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
        helpText: "From your Xero Developer App settings.",
      },
      {
        fieldKey: "clientSecret",
        label: "Xero Client Secret",
        placeholder: "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
        secret: true,
        helpText: "Encrypted securely.",
      },
    ],
    testingTip: "NEXUS queries `api.xero.com/connections` to verify authorized tenant IDs and organizations.",
    supportedTools: [
      { key: "xero_list_invoices", name: "List Invoices", description: "Fetch accounts receivable/payable invoices with status and totals." },
      { key: "xero_create_invoice", name: "Create Invoice", description: "Generate a draft or authorized invoice for client billing." },
      { key: "xero_list_contacts", name: "List Contacts", description: "Search suppliers, customers, and payment terms." },
      { key: "xero_get_organisation", name: "Get Organisation", description: "Retrieve business legal name, currency, and tax numbers." },
      { key: "xero_get_bank_summary", name: "Get Bank Summary", description: "Inspect bank balance summaries and unreconciled items." },
    ],
  },

  public_weather: {
    key: "public_weather",
    name: "Weather (Open-Meteo)",
    category: "PUBLIC_DATA",
    authType: "NO_AUTH",
    portalName: "Open-Meteo Public API",
    portalUrl: "https://open-meteo.com",
    overview:
      "Public meteorological service requiring zero API keys. Agents use this for travel itineraries, logistics scheduling, and regional briefings.",
    quickSteps: [
      {
        title: "Zero Setup Required",
        description: "Open-Meteo is an open-source, non-commercial meteorological engine. This connector is automatically active and ready to serve all workspace agents.",
      },
    ],
    requiredScopes: [],
    credentialFields: [],
    testingTip: "NEXUS verifies connectivity by executing a live forecast query for Singapore (1.3521, 103.8198).",
    supportedTools: [
      { key: "weather_get_current", name: "Get Current Weather", description: "Real-time temperature, wind speed, precipitation, and conditions." },
      { key: "weather_get_forecast", name: "Get 7-Day Forecast", description: "Daily maximums, minimums, and precipitation probability." },
    ],
  },

  public_fx: {
    key: "public_fx",
    name: "Foreign Exchange Rates (Frankfurter)",
    category: "PUBLIC_DATA",
    authType: "NO_AUTH",
    portalName: "Frankfurter API (European Central Bank)",
    portalUrl: "https://www.frankfurter.app",
    overview:
      "Real-time currency rates from the European Central Bank. Finance and Sales agents use this for SGD, USD, EUR, and multi-currency quotes.",
    quickSteps: [
      {
        title: "Zero Setup Required",
        description: "Frankfurter tracks official European Central Bank reference exchange rates. It is globally available and requires no credentials or tokens.",
      },
    ],
    requiredScopes: [],
    credentialFields: [],
    testingTip: "NEXUS performs an automated rate request for SGD against USD, EUR, and GBP.",
    supportedTools: [
      { key: "fx_get_latest_rate", name: "Get Latest Rate", description: "Real-time exchange rate between any two currency pairs (e.g., SGD to USD)." },
      { key: "fx_convert_amount", name: "Convert Amount", description: "Calculate currency conversion with exact amounts and rates." },
    ],
  },

  public_browser: {
    key: "public_browser",
    name: "DuckDuckGo Web Browser & Research",
    category: "PUBLIC_DATA",
    authType: "NO_AUTH",
    portalName: "DuckDuckGo Privacy Browser Engine",
    portalUrl: "https://duckduckgo.com",
    overview:
      "Enterprise-grade live web search, factual zero-click answers, and webpage content extraction powered by DuckDuckGo and the NEXUS browser engine. 100% free with zero credentials or API keys required.",
    quickSteps: [
      {
        title: "Zero API Key / Instant Activation",
        description: "The DuckDuckGo Web Browser connector is active by default across all workspaces. It requires no API tokens, accounts, or rate subscriptions.",
      },
      {
        title: "Web Search & Organic Results",
        description: "Enables agents to query the live web for breaking news, documentation, research articles, competitor intelligence, and online facts.",
      },
      {
        title: "Full Webpage Content Reading",
        description: "Allows agents to visit any public HTTP/HTTPS URL, stripping away advertising and clutter to extract clean markdown text for analysis.",
      },
    ],
    requiredScopes: [],
    credentialFields: [],
    testingTip: "Click 'Test Connection'. NEXUS executes a live test query through DuckDuckGo's public search engine to verify live HTTP latency and availability.",
    supportedTools: [
      { key: "browser.search", name: "DuckDuckGo Web Search", description: "Search the live web for organic results with titles, source links, and snippets." },
      { key: "browser.quick_answer", name: "Quick Factual Answer", description: "Retrieve instant zero-click factual answers and definitions directly from DuckDuckGo Knowledge." },
      { key: "browser.fetch_page", name: "Fetch Webpage Content", description: "Download and extract clean text/markdown from any public web page URL for AI analysis." },
    ],
  },

  public_wikipedia: {
    key: "public_wikipedia",
    name: "Wikipedia Knowledge Engine",
    category: "PUBLIC_DATA",
    authType: "NO_AUTH",
    portalName: "Wikimedia Foundation REST API",
    portalUrl: "https://en.wikipedia.org",
    overview:
      "Global encyclopedic knowledge retrieval, topic summaries, entity intelligence, and academic research references powered by Wikipedia. 100% free with zero configuration.",
    quickSteps: [
      {
        title: "Zero Configuration Required",
        description: "Wikipedia's Wikimedia REST API is globally accessible and open. All deployed neural agents have direct access without any API keys.",
      },
      {
        title: "Encyclopedic Research",
        description: "Agents can search millions of articles and fetch accurate, objective summaries for companies, concepts, technologies, figures, and historical events.",
      },
    ],
    requiredScopes: [],
    credentialFields: [],
    testingTip: "NEXUS queries the Wikipedia REST API summary endpoint for the 'Singapore' entity to verify millisecond response times.",
    supportedTools: [
      { key: "wikipedia.search", name: "Search Wikipedia", description: "Search millions of Wikipedia articles with relevance ranking and snippet extracts." },
      { key: "wikipedia.summary", name: "Get Article Summary", description: "Retrieve the verified overview, plain-text summary, definition, and reference URL for any article." },
    ],
  },

  instagram: {
    key: "instagram",
    name: "Instagram",
    category: "MARKETING",
    authType: "OAUTH2",
    portalName: "Instagram",
    portalUrl: "https://www.instagram.com/",
    overview:
      "Posts photos, carousels and reels to your Instagram Business or Creator account on a schedule, and reads and answers comments and DMs. Every post, reply and DM waits for your approval in the Approvals tab. No developer account or token needed: you log in to Instagram and tap Allow.",
    quickSteps: [
      {
        title: "1. Make your Instagram a professional account (free)",
        description: "In the Instagram app: Settings > Account type and tools > Switch to professional account. Choose Business or Creator. Personal accounts cannot be connected.",
      },
      {
        title: "2. Click Connect Instagram",
        description: "Your browser opens Instagram's login. Log in with the account you want NEXUS to post from and tap Allow. You come straight back to NEXUS.",
      },
      {
        title: "3. Add a second account (optional)",
        description: "Click Connect Instagram again and log in with the other account. The reels planner can then post to both, for example the second account as trial reels.",
      },
      {
        title: "If Instagram says the app is in development mode",
        description: "NEXUS is waiting for Meta's review. Message us on Instagram (@nexusaios) with your username and we add you as a tester the same day; then try Connect again.",
      },
    ],
    requiredScopes: [
      "instagram_business_basic",
      "instagram_business_content_publish",
      "instagram_business_manage_comments",
      "instagram_business_manage_messages",
    ],
    credentialFields: [],
    testingTip: "After Allow, NEXUS reads your Instagram username and account type to confirm the connection. It must be a Business or Creator account. Your login stays with Instagram; NEXUS only keeps a token, encrypted on this PC, and renews it every week.",
    supportedTools: [
      { key: "instagram.get_profile", name: "Get Profile", description: "Username, bio, followers and post count." },
      { key: "instagram.list_posts", name: "List Posts", description: "Recent posts with likes and comment counts." },
      { key: "instagram.publish_post", name: "Publish Post", description: "Photo, carousel, reel or story, after your approval." },
      { key: "instagram.list_comments", name: "List Comments", description: "Comments and replies on your recent posts." },
      { key: "instagram.reply_comment", name: "Reply to Comment", description: "Public reply, after your approval." },
      { key: "instagram.list_conversations", name: "List DMs", description: "Recent direct messages." },
      { key: "instagram.send_message", name: "Send DM", description: "Reply within 24 hours of their message, after your approval." },
    ],
  },

  transit_rail_maps: {
    key: "transit_rail_maps",
    name: "Transit & Maps",
    category: "TRAVEL",
    authType: "NO_AUTH",
    portalName: "Transport for London Unified API",
    portalUrl: "https://api-portal.tfl.gov.uk/",
    overview:
      "Public transport directions for agents. In London and Great Britain it returns live journeys with each leg, times and the fare from Transport for London. Everywhere else it returns Google Maps and Citymapper route links.",
    quickSteps: [
      {
        title: "No setup needed",
        description: "Transport for London's journey planner is open data and needs no key. Places are matched with OpenStreetMap (Photon), and London airports are pinned to their rail stations.",
      },
    ],
    requiredScopes: [],
    credentialFields: [],
    testingTip: "Ask: \"How do I get from Heathrow to Big Ben on 10 Dec at 3pm?\" The answer should list Heathrow Express and Elizabeth line options with GBP fares.",
    supportedTools: [
      { key: "transit.directions", name: "Get Public Transport Directions", description: "Live London and Great Britain journeys with fares, plus Google Maps and Citymapper links anywhere." },
    ],
  },

  hdb_flat: {
    key: "hdb_flat",
    name: "HDB Flat Value (data.gov.sg)",
    category: "COMMERCE",
    authType: "NO_AUTH",
    portalName: "nexusaios.space/flat-worth",
    portalUrl: "https://nexusaios.space/flat-worth",
    overview:
      "Ask \"what is my 4-room at Blk 512 Woodlands Dr 14 worth?\" and NEXUS answers with the value range from the last 12 months of HDB resale sales on that street, the latest sales, the 3-year trend and typical rent. Say \"watch my flat\" and the daily brief reports when the value moves. Indicative only; NEXUS is not a property agent. Data: HDB resale and rental transactions on data.gov.sg (Singapore Open Data Licence).",
    quickSteps: [
      {
        title: "No setup needed",
        description: "Describe the flat the way you would say it: flat type, block, street. An asking price (\"is $620k fair\") gets a plain above/below line.",
      },
    ],
    requiredScopes: [],
    credentialFields: [],
    testingTip: "Ask: \"Watch my flat: 5 room at blk 487A choa chu kang ave 5.\" Tomorrow's brief has a 'Your flats' line.",
    supportedTools: [
      { key: "flat.value", name: "What's This HDB Flat Worth", description: "Value range, comparables, trend and rent for a flat described in plain words." },
      { key: "flat.watch", name: "Watch an HDB Flat", description: "Save a flat; the daily brief reports value moves." },
      { key: "flat.list", name: "List Watched Flats", description: "Watched flats with today's value." },
      { key: "flat.unwatch", name: "Stop Watching a Flat", description: "Remove a watched flat." },
      { key: "flat.sell_start", name: "Start Selling My HDB Flat", description: "Step-by-step HDB resale journey with deadlines and listing text." },
      { key: "flat.sale_status", name: "Where Am I With My Flat Sale", description: "Stage, next step, deadlines, checklist." },
      { key: "flat.sale_update", name: "Update My Flat Sale", description: "Record intent, listing, offer, OTP, application, completion." },
      { key: "flat.check_agent", name: "Check a Property Agent (CEA)", description: "Registration and agency from the CEA Public Register." },
    ],
  },

  paynow_invoices: {
    key: "paynow_invoices",
    name: "Invoices with PayNow QR",
    category: "FINANCE",
    authType: "NO_AUTH",
    portalName: "PayNow (your bank)",
    portalUrl: "https://www.abs.org.sg/consumer-banking/pay-now",
    overview:
      "Make invoices with a PayNow QR code. Your customer scans it in their bank app and the money goes straight to your PayNow (your mobile number or business UEN). NEXUS keeps the list, makes the Word invoice and the QR, and reminds you in the morning brief and on Telegram who hasn't paid. NEXUS does not send invoices for you and never touches the money.",
    quickSteps: [
      { title: "Add your PayNow details", description: "Integrations, Invoices with PayNow QR, Open. Enter your name or business name and the mobile number or UEN registered for PayNow." },
      { title: "Make an invoice", description: "Press New invoice, or ask NEXUS: \"make an invoice for Tan Bakery, 2 cakes at $45, due in 7 days\"." },
      { title: "Send it yourself", description: "Download the Word file or just the QR, and send it by email or WhatsApp. Press Mark paid when the money comes in." },
    ],
    requiredScopes: [],
    credentialFields: [],
    testingTip: "Make a $1 invoice to yourself, download the QR and scan it with your banking app: it should show your name, $1.00 and the invoice number. You don't need to pay it.",
    supportedTools: [
      { key: "invoice.create", name: "Make an Invoice with PayNow QR", description: "Customer, items and due date; QR for the exact amount." },
      { key: "invoice.list", name: "List Invoices", description: "Newest first, by status." },
      { key: "invoice.unpaid", name: "Who Hasn't Paid", description: "Unpaid invoices, days overdue and the total owed." },
      { key: "invoice.mark_paid", name: "Mark an Invoice Paid", description: "Stops the reminders for it." },
      { key: "invoice.cancel", name: "Cancel an Invoice", description: "Keeps it in the list as cancelled." },
    ],
  },

  real_estate_automator: {
    key: "real_estate_automator",
    name: "Real Estate Automator",
    category: "CRM",
    authType: "NO_AUTH",
    portalName: "PDPC: Do Not Call Registry and PDPA",
    portalUrl: "https://www.pdpc.gov.sg",
    overview:
      "Part of the Property Agent Pack. These tools let the Property Agent Assistant read your leads, listings, site visits and follow-ups, draft the next WhatsApp message for your approval, and ask to add a lead or book a visit. Nothing is sent by NEXUS, and a lead or visit asked for in the chat is saved only after the owner or an admin presses Approve. Records stay on this computer. NEXUS does not pass phone numbers or emails from the lead record to the AI. Anything typed in the chat or in a buyer's message is seen by it.",
    quickSteps: [
      { title: "Switch on the pack", description: "Open Trade packs in the menu and switch on the Property Agent Pack. Real Estate Automator then shows in the menu." },
      { title: "Add the helper", description: "On the Real Estate Automator Dashboard, press Add Property Agent Assistant to my team. Then ask it in the chat, for example: Which of my leads are hot?" },
    ],
    requiredScopes: [],
    credentialFields: [],
    testingTip: "Load the demo leads on the Real Estate Automator Dashboard, then ask in the chat: \"Which of my leads are hot?\"",
    supportedTools: [
      { key: "realestate.overview", name: "Real Estate Overview", description: "Lead counts, visits this week, follow-ups due and drafts waiting." },
      { key: "realestate.leads", name: "List Leads", description: "Leads with score, band and status." },
      { key: "realestate.lead", name: "Open a Lead", description: "Answers, score breakdown, matching listings, chat, visits and follow-ups." },
      { key: "realestate.listings", name: "My Listings", description: "Your own listings and the prices you typed." },
      { key: "realestate.draft_message", name: "Draft the Next Message", description: "Puts a draft on the Real Estate Automator page for your approval." },
      { key: "realestate.add_lead", name: "Ask to Add a Lead", description: "Saved only after the owner or an admin approves." },
      { key: "realestate.book_visit", name: "Ask to Book a Site Visit", description: "Saved only after the owner or an admin approves." },
    ],
  },

  site_safety: {
    key: "site_safety",
    name: "Site Safety Pack",
    category: "PRODUCTIVITY",
    authType: "NO_AUTH",
    portalName: "MOM: Workplace safety and health",
    portalUrl: "https://www.mom.gov.sg/workplace-safety-and-health",
    overview:
      "Safety paperwork for small contractors in Singapore. Ask \"do a risk assessment for erecting scaffold\" and NEXUS drafts it with a 5 x 5 risk score. It also records toolbox talks, tracks permits to work, drafts incident reports with the MOM reporting date, and reminds you before worker certificates and equipment examinations run out. Open Site Safety in the menu to edit records and download them as Word or Excel. NEXUS only drafts and reminds: your WSH officer checks the paperwork, and you file MOM reports yourself. Records stay on this computer.",
    quickSteps: [
      {
        title: "No setup needed",
        description: "Open Site Safety in the menu, or just ask NEXUS in plain words. The first record you add switches the pack on.",
      },
      {
        title: "Get reminders",
        description: "Reminders show in your daily brief. Turn on \"Send to Telegram\" on the Today page to get them on your phone too.",
      },
    ],
    requiredScopes: [],
    credentialFields: [],
    testingTip: "Ask: \"Add a hot work permit for welding at Basement 1 today from 9am to 5pm.\" Then open Site Safety, Permits to work, and download it as Word.",
    supportedTools: [
      { key: "safety.ra_create", name: "Create a Risk Assessment", description: "Work steps, hazards, controls and a 5 x 5 risk score, saved as a draft." },
      { key: "safety.talk_log", name: "Log a Toolbox Talk", description: "Topic, points covered and attendance, with a WhatsApp-ready summary." },
      { key: "safety.permit_add", name: "Add a Permit to Work", description: "Tracks validity; reminds before the permit ends." },
      { key: "safety.incident_draft", name: "Draft an Incident Report", description: "Saves the facts and says whether MOM must be told and by when." },
      { key: "safety.cert_add", name: "Track a Certificate or Equipment Check", description: "Reminds 30 and 7 days before expiry." },
      { key: "safety.list", name: "List Safety Records", description: "Records in a register with what needs attention." },
      { key: "safety.due", name: "What Safety Items Are Due", description: "Everything overdue or due soon." },
      { key: "safety.update", name: "Update a Safety Record", description: "Close a permit, mark an incident reported, approve an RA, change a date." },
    ],
  },

  shop_cart: {
    key: "shop_cart",
    name: "Online Shops (Shopify & WooCommerce carts)",
    category: "COMMERCE",
    authType: "NO_AUTH",
    portalName: "The shop's own website",
    portalUrl: "https://www.shopify.com/",
    overview:
      "Turns \"buy two bags of the house blend from example-shop.com\" into a link that opens that shop with the cart already filled. Works for shops built on Shopify or WooCommerce, which publish their catalogue and accept filled-cart links. You sign in, check the price and pay on the shop's site; NEXUS never logs in or pays. Delivery apps and big marketplaces are not supported, because their terms do not allow automated ordering.",
    quickSteps: [
      {
        title: "No setup needed",
        description: "Name the shop and what you want. NEXUS checks whether the shop is Shopify or WooCommerce, finds the products in its public catalogue and gives you the cart link.",
      },
    ],
    requiredScopes: [],
    credentialFields: [],
    testingTip: "Ask: \"Find oat milk on https://example-shop.com and put two in my cart.\" The answer should list matching products and give one link that opens the shop's cart.",
    supportedTools: [
      { key: "shop.find_products", name: "Find Products in an Online Shop", description: "Search a Shopify or WooCommerce shop's public catalogue." },
      { key: "shop.cart_link", name: "Build a Filled-Cart Link", description: "A link that opens the shop with the items in the cart. Nothing is ordered or paid." },
    ],
  },

  grab_food: {
    key: "grab_food",
    name: "Food Delivery (GrabFood, foodpanda, Deliveroo)",
    category: "COMMERCE",
    authType: "NO_AUTH",
    portalName: "GrabFood",
    portalUrl: "https://food.grab.com/sg/en/",
    overview:
      "Turns \"order a McSpicy for lunch\" into links that open GrabFood search results, foodpanda, Deliveroo and McDelivery, plus nearby outlets on Google Maps. NEXUS cannot place the order or pay; you finish in the app.",
    quickSteps: [
      {
        title: "No setup needed",
        description: "The delivery apps do not offer public ordering APIs, so this connector hands off with links. Delivery apps are set up for Singapore; other countries get a Google Maps link.",
      },
    ],
    requiredScopes: [],
    credentialFields: [],
    testingTip: "Ask: \"I want to order McSpicy for lunch in Tampines.\" The answer should give McDelivery, GrabFood, foodpanda and Deliveroo links.",
    supportedTools: [
      { key: "food.find_delivery", name: "Find Food Delivery Options", description: "Links into food delivery apps for a dish or restaurant." },
    ],
  },

  travel_links: {
    key: "travel_links",
    name: "Hotels & Activities (Agoda, Booking.com, Trip.com, Klook)",
    category: "TRAVEL",
    authType: "NO_AUTH",
    portalName: "The partner's own site",
    portalUrl: "https://www.agoda.com/",
    overview:
      "Turns \"find me a hotel in Bangkok 10 to 13 December\" into links that open Agoda, Booking.com and Trip.com with the city and dates filled in, and \"things to do in Kyoto\" into Klook and Trip.com. You compare, book and pay on their site; NEXUS never books. Some links are affiliate links (NEXUS may earn a commission at no cost to you) and are labelled.",
    quickSteps: [
      {
        title: "No setup needed",
        description: "Ask for a hotel or an activity with a place and dates. For live prices use the credit-based hotel price search; these links are free.",
      },
    ],
    requiredScopes: [],
    credentialFields: [],
    testingTip: "Ask: \"Hotel in Bangkok 10 to 13 Dec for 2.\" The answer should give Agoda, Booking.com and Trip.com links with those dates.",
    supportedTools: [
      { key: "travel.booking_links", name: "Get Hotel or Activity Booking Links", description: "Links into Agoda, Booking.com, Trip.com and Klook for a destination and dates." },
    ],
  },

  grab_ride: {
    key: "grab_ride",
    name: "Rides & Taxis (Grab, Gojek, Uber)",
    category: "TRAVEL",
    authType: "NO_AUTH",
    portalName: "Grab Transport",
    portalUrl: "https://www.grab.com/sg/transport/",
    overview:
      "Links to book a ride: Grab across South-East Asia, Gojek in Singapore, Uber elsewhere, plus a Google Maps driving route. NEXUS cannot book or pay; the fare is shown in the app.",
    quickSteps: [
      {
        title: "No setup needed",
        description: "Ride apps do not offer public booking APIs to third parties, so this connector hands off with links.",
      },
    ],
    requiredScopes: [],
    credentialFields: [],
    testingTip: "Ask: \"Get me a Grab to Changi Airport Terminal 3.\"",
    supportedTools: [
      { key: "rides.get_ride_links", name: "Get Ride Booking Links", description: "Ride app links and a driving route for a destination." },
    ],
  },

  lifestyle_shopping: {
    key: "lifestyle_shopping",
    name: "Groceries (FairPrice, Amazon.sg)",
    category: "COMMERCE",
    authType: "NO_AUTH",
    portalName: "FairPrice Online",
    portalUrl: "https://www.fairprice.com.sg/",
    overview:
      "Keeps your shopping list and opens a FairPrice search for each item. NEXUS cannot see prices or stock, fill a cart or pay: you buy on FairPrice.",
    quickSteps: [
      {
        title: "No setup needed",
        description: "Say \"add milk, eggs and bread to my shopping list\". The list is saved on this PC.",
      },
      {
        title: "Shop on FairPrice",
        description: "Say \"open my list on FairPrice\" for one FairPrice search link per item. Tick items off as you go: \"bought the milk\".",
      },
      {
        title: "Weekly reminder (optional)",
        description: "Say \"remind me every Saturday at 9am\". The reminder comes on Telegram (when the daily brief sends to Telegram) and shows in the daily brief.",
      },
    ],
    requiredScopes: [],
    credentialFields: [],
    testingTip: "Ask: \"Add eggs and 2 cartons of milk to my shopping list\", then \"open my list on FairPrice\".",
    supportedTools: [
      { key: "groceries.list_add", name: "Add to Shopping List", description: "Add items, with a quantity if you like." },
      { key: "groceries.list_show", name: "Show Shopping List", description: "What is still to buy and what is ticked off." },
      { key: "groceries.list_tick", name: "Tick Off Items", description: "Mark items bought, or put them back." },
      { key: "groceries.list_remove", name: "Remove Items", description: "Delete items from the list." },
      { key: "groceries.list_clear", name: "Clear the List", description: "Remove ticked-off items, or empty the list." },
      { key: "groceries.list_fairprice", name: "Open on FairPrice", description: "One FairPrice search link per item still to buy." },
      { key: "groceries.list_reminder", name: "Weekly Reminder", description: "A reminder on a set day and time, or off." },
      { key: "groceries.search_links", name: "Get Grocery Search Links", description: "FairPrice and Amazon.sg search links for any items, without saving them." },
    ],
  },
};

