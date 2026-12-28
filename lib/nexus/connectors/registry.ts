import type { ConnectorAuthType, ConnectorCategory, NexusConnector, ConnectorToolDefinition } from "./core/types";
import { GoogleGmailConnector } from "./adapters/google/gmail.connector";
import { GoogleCalendarConnector } from "./adapters/google/calendar.connector";
import { GoogleDriveConnector } from "./adapters/google/drive.connector";
import { GitHubConnector } from "./adapters/github/github.connector";
import { McpConnector } from "./adapters/mcp/mcp.connector";
import { SlackConnector } from "./adapters/slack/slack.connector";
import { NotionConnector } from "./adapters/notion/notion.connector";
import { XeroConnector } from "./adapters/xero/xero.connector";
import { WeatherConnector } from "./adapters/public/weather.connector";
import { FxCurrencyConnector } from "./adapters/public/fx.connector";
import { DuckDuckGoBrowserConnector } from "./adapters/public/browser.connector";
import { WikipediaConnector } from "./adapters/public/wikipedia.connector";
import { Microsoft365Connector } from "./adapters/microsoft/microsoft.connector";
import { StripeConnector } from "./adapters/stripe/stripe.connector";
import { HubSpotConnector } from "./adapters/hubspot/hubspot.connector";
import { ShopifyConnector } from "./adapters/shopify/shopify.connector";
import { WhatsAppBusinessConnector } from "./adapters/whatsapp/whatsapp.connector";
import { TelegramConnector } from "./adapters/telegram/telegram.connector";
import { TwilioConnector } from "./adapters/twilio/twilio.connector";
import { DuffelFlightsConnector } from "./adapters/duffel/duffel.connector";
import { FlightPricesConnector } from "./adapters/flights/flight-prices.connector";
import { TransitConnector } from "./adapters/transit/transit.connector";
import { InstagramConnector } from "./adapters/instagram/instagram.connector";
import { TikTokConnector } from "./adapters/tiktok/tiktok.connector";
import {
  FoodDeliveryHandoffConnector,
  RideHandoffConnector,
  GroceryHandoffConnector,
  TravelHandoffConnector,
} from "./adapters/handoff/handoff.connectors";
import { ShopCartConnector } from "./adapters/shop/shop-cart.connector";
import { HdbFlatConnector } from "./adapters/flats/hdb-flat.connector";
import { featureAvailable, connectorAvailable } from "../product-profile";
import { SiteSafetyConnector } from "./adapters/safety/site-safety.connector";
import { RealEstateConnector } from "./adapters/real-estate/real-estate.connector";
import { PayNowInvoicesConnector } from "./adapters/invoices/paynow-invoices.connector";
import { prisma } from "../../prisma";


export class ConnectorRegistry {
  private adapters = new Map<string, NexusConnector>();
  private definitionsReady: Promise<void> | undefined;

  constructor() {
    this.registerBuiltIns();
  }

  private registerBuiltIns(): void {
    // 1. Google Workspace
    this.register(new GoogleGmailConnector());
    this.register(new GoogleCalendarConnector());
    this.register(new GoogleDriveConnector());

    // 2. Developer & Team Operations
    this.register(new GitHubConnector());
    this.register(new McpConnector());
    this.register(new SlackConnector());
    this.register(new NotionConnector());

    // 3. Finance & Accounting
    this.register(new XeroConnector());
    this.register(new StripeConnector());

    // 4. CRM & Customer Success
    this.register(new HubSpotConnector());

    // 5. Commerce & Sales
    this.register(new ShopifyConnector());

    // 5b. Social
    this.register(new InstagramConnector());
    // Shiok Gadgets SG videos only (brand rule); inbox drafts until TikTok audits the app.
    if (connectorAvailable("tiktok")) this.register(new TikTokConnector());

    // 6. Communication & Messaging
    this.register(new TelegramConnector());
    this.register(new TwilioConnector());
    this.register(new WhatsAppBusinessConnector());
    this.register(new Microsoft365Connector());

    // 6b. Travel
    this.register(new DuffelFlightsConnector());
    this.register(new FlightPricesConnector());
    this.register(new TransitConnector());

    // 6c. Everyday handoffs (links into the provider's own app; no ordering or payment)
    this.register(new FoodDeliveryHandoffConnector());
    this.register(new RideHandoffConnector());
    this.register(new GroceryHandoffConnector());
    this.register(new TravelHandoffConnector());
    this.register(new ShopCartConnector());
    this.register(new HdbFlatConnector());
    if (featureAvailable("safety")) this.register(new SiteSafetyConnector());
    if (featureAvailable("real-estate")) this.register(new RealEstateConnector());
    this.register(new PayNowInvoicesConnector());

    // 7. Verified Public APIs (Free & Zero-Auth)
    this.register(new DuckDuckGoBrowserConnector());
    this.register(new WikipediaConnector());
    this.register(new WeatherConnector());
    this.register(new FxCurrencyConnector());
  }

  register(adapter: NexusConnector): void {
    if (connectorAvailable(adapter.key)) {
      this.adapters.set(adapter.key, adapter);
      this.definitionsReady = undefined;
    }
  }

  get(connectorKey: string): NexusConnector | undefined {
    return this.adapters.get(connectorKey);
  }

  list(): NexusConnector[] {
    return Array.from(this.adapters.values());
  }

  listActive(): NexusConnector[] {
    return this.list().filter((c) => c.status === "ACTIVE" || c.status === "BETA");
  }

  getAllTools(): Array<{ connectorKey: string; tool: ConnectorToolDefinition }> {
    const list: Array<{ connectorKey: string; tool: ConnectorToolDefinition }> = [];
    for (const connector of this.adapters.values()) {
      for (const tool of connector.listTools()) {
        list.push({ connectorKey: connector.key, tool });
      }
    }
    return list;
  }

  getToolsForConnector(connectorKey: string): ConnectorToolDefinition[] {
    const adapter = this.get(connectorKey);
    return adapter ? adapter.listTools() : [];
  }

  /** The catalogue is stable for this process. Share the initial seed across requests. */
  ensureDefinitions(): Promise<void> {
    this.definitionsReady ??= this.seedDefinitions().catch((error) => {
      this.definitionsReady = undefined;
      throw error;
    });
    return this.definitionsReady;
  }

  /**
   * Idempotently seeds ConnectorDefinition records in SQLite database
   */
  async seedDefinitions(): Promise<void> {
    for (const connector of this.list()) {
      const data = {
        name: connector.name,
        description: connector.description,
        category: connector.category,
        authType: connector.authType,
        status: connector.status,
        iconKey: connector.iconKey,
        docsUrl: connector.docsUrl,
        supportsWebhooks: connector.supportsWebhooks ?? false,
      };

      await prisma.connectorDefinition.upsert({
        where: { key: connector.key },
        create: { key: connector.key, ...data },
        update: data,
      });
    }

    // Also seed all authoritative Gateway integrations (Client Spec Sections 1, 2, 3)
    try {
      const { GATEWAY_INTEGRATIONS } = await import("../gateway/registry");
      for (const gi of GATEWAY_INTEGRATIONS.filter((item) => connectorAvailable(item.key))) {
        const existing = await prisma.connectorDefinition.findUnique({
          where: { key: gi.key },
        });

        const categoryMap: Partial<Record<string, ConnectorCategory>> = {
          PRODUCTIVITY: "PRODUCTIVITY",
          TRAVEL: "TRAVEL",
          FINANCE: "FINANCE",
          COMMUNICATION: "COMMUNICATION",
          FOOD_LIFESTYLE: "COMMERCE",
          TRANSPORT: "TRAVEL",
          SHOPPING: "COMMERCE",
          CONSTRUCTION: "STORAGE",
          DEVELOPER: "DEVELOPMENT",
        };

        const authMap: Partial<Record<string, ConnectorAuthType>> = {
          OAUTH: "OAUTH2",
          API_CREDENTIALS: "API_KEY",
          ENTERPRISE: "CUSTOM",
          HANDOFF: "NO_AUTH",
        };

        const data = {
          name: gi.name,
          description: gi.description,
          category: categoryMap[gi.category] || "PRODUCTIVITY",
          authType: authMap[gi.connectorType] || "API_KEY",
          status: "ACTIVE" as const,
          iconKey: gi.iconKey,
          capabilities: JSON.stringify(gi.capabilities.map((c) => c.action)),
        };

        if (!existing) {
          await prisma.connectorDefinition.create({
            data: {
              key: gi.key,
              ...data,
            },
          });
        }
      }
    } catch (gwSeedErr) {
      console.warn("[ConnectorRegistry] Gateway integrations seeding warning:", gwSeedErr);
    }

    // Catalogue entries that will never connect are removed from older installs. Rows with a
    // saved connection are kept: deleting a definition cascades to its connections.
    try {
      await prisma.connectorDefinition.deleteMany({
        where: { key: { in: [...RETIRED_CONNECTOR_KEYS] }, connections: { none: {} } },
      });
    } catch (retireErr) {
      console.warn("[ConnectorRegistry] Could not retire old catalogue entries:", retireErr);
    }
  }
}

export const connectorRegistry = new ConnectorRegistry();

/** Removed from the catalogue: no public booking access exists; flight search covers these airlines. */
export const RETIRED_CONNECTOR_KEYS = ["singapore_airlines", "emirates"] as const;
