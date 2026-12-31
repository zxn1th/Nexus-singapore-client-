import { z } from "zod";
import {
  NexusConnector,
  ConnectorToolDefinition,
  ConnectorExecutionContext,
  ConnectorToolResult,
  ConnectorConnectionTestResult,
} from "../../core/types";
import { confirmedReceipt, connectorFetch, ConnectorHttpError } from "../../core/http-client";
import { errorMessage } from "@/lib/error-message";
import { errorNumber, errorString } from "@/lib/error-details";

const listContactsInput = z.object({
  limit: z.number().int().min(1).max(50).default(15),
});

const searchContactsInput = z.object({
  query: z.string().describe("Search term or email address"),
  limit: z.number().int().min(1).max(20).default(10),
});

const listCompaniesInput = z.object({
  limit: z.number().int().min(1).max(30).default(15),
});

const listDealsInput = z.object({
  limit: z.number().int().min(1).max(30).default(15),
});

const createNoteInput = z.object({
  contactId: z.string().optional().describe("Associated HubSpot contact ID"),
  dealId: z.string().optional().describe("Associated HubSpot deal ID"),
  noteContent: z.string().describe("The note text content to log"),
});

const hubspotRecord = z.object({
  id: z.string(),
  properties: z.record(z.string(), z.string().nullable()).optional(),
});
const hubspotRecords = z.object({ results: z.array(hubspotRecord).optional(), total: z.number().optional() });

export class HubSpotConnector implements NexusConnector {
  readonly key = "hubspot";
  readonly name = "HubSpot CRM";
  readonly category = "CRM" as const;
  readonly authType = "API_KEY" as const;
  readonly status = "ACTIVE" as const;
  readonly description =
    "Customer relationship management intelligence. Search contacts, inspect sales deal pipelines, query companies, and log CRM notes.";
  readonly docsUrl = "https://developers.hubspot.com/docs/api/overview";
  readonly iconKey = "hubspot";
  readonly supportsWebhooks = true;

  private static BASE_URL = "https://api.hubapi.com/crm/v3";

  private getAuthHeader(credentials: Record<string, unknown>): string {
    const token = credentials.apiKey || credentials.accessToken || credentials.token;
    if (typeof token !== "string" || !token.trim()) throw new Error("No HubSpot private app token provided.");
    return `Bearer ${token}`;
  }

  async testConnection(
    credentials: Record<string, unknown>
  ): Promise<ConnectorConnectionTestResult> {
    const startTime = Date.now();
    try {
      const authHeader = this.getAuthHeader(credentials);
      const res = await connectorFetch(`${HubSpotConnector.BASE_URL}/objects/contacts?limit=1`, {
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
      });

      if (!res.ok) {
        return {
          success: false,
          status: res.status === 401 ? "EXPIRED" : "ERROR",
          latencyMs: Date.now() - startTime,
          error: `HubSpot verification returned HTTP ${res.status}`,
        };
      }

      return {
        success: true,
        status: "CONNECTED",
        accountIdentifier: "HubSpot Connected Portal",
        latencyMs: Date.now() - startTime,
        message: "Verified HubSpot CRM integration.",
      };
    } catch (err) {
      return {
        success: false,
        status: "ERROR",
        latencyMs: Date.now() - startTime,
        error: errorMessage(err, ""),
      };
    }
  }

  listTools(): ConnectorToolDefinition[] {
    return [
      {
        key: "hubspot.list_contacts",
        name: "List CRM Contacts",
        description: "Retrieve contacts from HubSpot CRM with email, name, phone, and lifecycle stage.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: listContactsInput,
      },
      {
        key: "hubspot.search_contacts",
        name: "Search CRM Contacts",
        description: "Search contacts matching a name, email query, or company name.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: searchContactsInput,
      },
      {
        key: "hubspot.list_companies",
        name: "List CRM Companies",
        description: "Query company records with corporate domain, industry, and city.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: listCompaniesInput,
      },
      {
        key: "hubspot.list_deals",
        name: "List CRM Deals",
        description: "Inspect sales pipeline deals, revenue amounts, close dates, and pipeline stages.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: listDealsInput,
      },
      {
        key: "hubspot.create_note",
        name: "Log Engagement Note",
        description: "Add a meeting note or activity log to a CRM contact or deal. WRITE action.",
        actionClass: "WRITE_EXTERNAL",
        riskLevel: "MEDIUM",
        requiredScopes: [],
        inputSchema: createNoteInput,
      },
    ];
  }

  async executeTool(
    toolKey: string,
    context: ConnectorExecutionContext,
    input: Record<string, unknown>
  ): Promise<ConnectorToolResult> {
    try {
      const authHeader = this.getAuthHeader(context.credentials);
      const headers = {
        Authorization: authHeader,
        "Content-Type": "application/json",
      };

      switch (toolKey) {
        case "hubspot.list_contacts": {
          const { limit } = listContactsInput.parse(input);
          const res = await connectorFetch(
            `${HubSpotConnector.BASE_URL}/objects/contacts?limit=${limit}&properties=firstname,lastname,email,phone,company,lifecyclestage`,
            { headers }
          );
          if (!res.ok) throw new ConnectorHttpError(res.status, "HUBSPOT_CONTACTS_FAILED", "Failed to list contacts.");

          const data = hubspotRecords.parse(await res.json());
          const contacts = (data.results || []).map((c) => ({
            id: c.id,
            firstName: c.properties?.firstname,
            lastName: c.properties?.lastname,
            email: c.properties?.email,
            phone: c.properties?.phone,
            company: c.properties?.company,
            lifecycleStage: c.properties?.lifecyclestage,
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { count: contacts.length, contacts },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "hubspot.search_contacts": {
          const { limit, query } = searchContactsInput.parse(input);
          const body = {
            query,
            limit,
            properties: ["firstname", "lastname", "email", "phone", "company"],
          };
          const res = await connectorFetch(`${HubSpotConnector.BASE_URL}/objects/contacts/search`, {
            method: "POST",
            headers,
            body: JSON.stringify(body),
          });
          if (!res.ok) throw new ConnectorHttpError(res.status, "SEARCH_FAILED", "Failed to search contacts.");

          const data = hubspotRecords.parse(await res.json());
          const items = (data.results || []).map((c) => ({
            id: c.id,
            firstName: c.properties?.firstname,
            lastName: c.properties?.lastname,
            email: c.properties?.email,
            company: c.properties?.company,
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { total: data.total, results: items },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "hubspot.list_companies": {
          const { limit } = listCompaniesInput.parse(input);
          const res = await connectorFetch(
            `${HubSpotConnector.BASE_URL}/objects/companies?limit=${limit}&properties=name,domain,city,industry`,
            { headers }
          );
          if (!res.ok) throw new ConnectorHttpError(res.status, "COMPANIES_FAILED", "Failed to list companies.");

          const data = hubspotRecords.parse(await res.json());
          const companies = (data.results || []).map((c) => ({
            id: c.id,
            name: c.properties?.name,
            domain: c.properties?.domain,
            city: c.properties?.city,
            industry: c.properties?.industry,
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { count: companies.length, companies },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "hubspot.list_deals": {
          const { limit } = listDealsInput.parse(input);
          const res = await connectorFetch(
            `${HubSpotConnector.BASE_URL}/objects/deals?limit=${limit}&properties=dealname,amount,dealstage,closedate,pipeline`,
            { headers }
          );
          if (!res.ok) throw new ConnectorHttpError(res.status, "DEALS_FAILED", "Failed to list deals.");

          const data = hubspotRecords.parse(await res.json());
          const deals = (data.results || []).map((d) => ({
            id: d.id,
            dealName: d.properties?.dealname,
            amount: d.properties?.amount ? parseFloat(d.properties.amount) : 0,
            stage: d.properties?.dealstage,
            closeDate: d.properties?.closedate,
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { count: deals.length, deals },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "hubspot.create_note": {
          const { contactId, dealId, noteContent } = createNoteInput.parse(input);
          if (input.__nexus_approved !== true) {
            return {
              success: false,
              status: "APPROVAL_REQUIRED",
              preparedPayload: {
                action: "CREATE_HUBSPOT_NOTE",
                contactId,
                dealId,
                noteContent,
                connectionId: context.connectionId,
              },
              data: {
                message: "Ready to log note in HubSpot CRM. Awaiting user approval.",
              },
              fetchedAt: new Date().toISOString(),
              isLive: true,
            };
          }

          const body = {
            properties: {
              hs_note_body: noteContent,
              hs_timestamp: new Date().toISOString(),
            },
          };

          const res = await connectorFetch(`${HubSpotConnector.BASE_URL}/objects/notes`, {
            method: "POST",
            headers,
            body: JSON.stringify(body),
          });

          if (!res.ok) throw new ConnectorHttpError(res.status, "NOTE_CREATE_FAILED", "Failed to create note.");

          const created = await confirmedReceipt(res, z.object({ id: z.string().trim().min(1) }), "HubSpot");
          return {
            success: true,
            status: "SUCCESS",
            data: { id: created.id, status: "NOTE_CREATED" },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        default:
          return {
            success: false,
            status: "FAILED",
            error: { code: "UNKNOWN_TOOL", message: `Tool ${toolKey} not supported by HubSpot connector.` },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
      }
    } catch (err) {
      return {
        success: false,
        status: "FAILED",
        error: {
          code: errorString(err, "code") || "CONNECTOR_ERROR",
          message: errorMessage(err, "HubSpot error."),
          retryAfterMs: errorNumber(err, "retryAfterMs"),
        },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }
  }
}
