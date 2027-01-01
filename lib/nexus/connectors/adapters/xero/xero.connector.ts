import { createHash } from "node:crypto";
import { z } from "zod";
import {
  NexusConnector,
  ConnectorToolDefinition,
  ConnectorExecutionContext,
  ConnectorToolResult,
  ConnectorConnectionTestResult,
  OAuthTokenResult,
} from "../../core/types";
import { confirmedReceipt, connectorFetch, ConnectorHttpError } from "../../core/http-client";
import { errorMessage } from "@/lib/error-message";
import { errorNumber, errorString } from "@/lib/error-details";

const listInvoicesInput = z.object({
  statuses: z.array(z.string()).optional().describe("Invoice statuses e.g. ['AUTHORISED', 'PAID']"),
  type: z.enum(["ACCREC", "ACCPAY"]).optional().describe("ACCREC for sales invoices, ACCPAY for bills"),
  page: z.number().int().min(1).default(1),
});
const getInvoiceInput = z.object({
  invoiceId: z.string().describe("Xero Invoice UUID or Invoice Number"),
});
const listContactsInput = z.object({
  page: z.number().int().min(1).default(1),
});
const xeroId = z.uuid().transform(id => id.toLowerCase());
const paymentAmount = z.number().positive().max(Number.MAX_SAFE_INTEGER / 100).multipleOf(0.01);
const recordPaymentInput = z.object({
  invoiceId: xeroId.describe("Xero ID of the approved supplier bill"),
  accountId: xeroId.describe("Xero ID of the bank account used for the existing payment"),
  amount: paymentAmount.describe("Amount already paid in SGD"),
  date: z.iso.date().describe("Actual payment date in YYYY-MM-DD format"),
  reference: z.string().trim().min(1).max(80).regex(/^[^\p{Cc}\p{Cf}]+$/u)
    .describe("Bank transaction reference for the existing payment"),
});
const paymentTerms = z.object({
  tenantId: xeroId,
  invoiceNumber: z.string().trim().min(1).max(120),
  contactId: xeroId,
  supplier: z.string().trim().min(1).max(160),
  bankAccount: z.string().trim().min(1).max(160),
  amountDue: paymentAmount,
});
const paymentReceipt = z.object({
  Payments: z.tuple([z.object({
    PaymentID: xeroId,
    Invoice: z.object({ InvoiceID: xeroId }),
    Account: z.object({ AccountID: xeroId }),
    Amount: paymentAmount,
    Date: z.string(),
    Reference: z.string(),
    Status: z.literal("AUTHORISED"),
    HasErrors: z.literal(false).optional(),
    ValidationErrors: z.array(z.unknown()).length(0).optional(),
  })]),
});

interface XeroToken {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
}

interface XeroTenant {
  tenantId: string;
  tenantName?: string;
}

interface XeroOrganization {
  Name?: string;
  LegalName?: string;
  BaseCurrency?: string;
  CountryCode?: string;
  TaxNumber?: string;
  FinancialYearEndDay?: number;
  FinancialYearEndMonth?: number;
}

interface XeroInvoice {
  InvoiceID: string;
  InvoiceNumber?: string;
  Type?: string;
  Contact?: { Name?: string; ContactID?: string };
  Status?: string;
  DateString?: string;
  DueDateString?: string;
  SubTotal?: number;
  TotalTax?: number;
  Total?: number;
  AmountDue?: number;
  AmountPaid?: number;
  CurrencyCode?: string;
  LineItems?: {
    Description?: string;
    Quantity?: number;
    UnitAmount?: number;
    LineAmount?: number;
    TaxType?: string;
  }[];
}

interface XeroAccount {
  AccountID: string;
  Code?: string;
  Name?: string;
  Type?: string;
  Status?: string;
  CurrencyCode?: string;
}

interface XeroContact {
  ContactID: string;
  Name?: string;
  EmailAddress?: string;
  Phones?: { PhoneNumber?: string }[];
  IsCustomer?: boolean;
  IsSupplier?: boolean;
}

export class XeroConnector implements NexusConnector {
  readonly key = "xero";
  readonly name = "Xero";
  readonly category = "FINANCE" as const;
  readonly authType = "OAUTH2" as const;
  readonly status = "ACTIVE" as const;
  readonly description =
    "Cloud accounting intelligence for Singapore SMEs. Invoices, cashflow, contacts, accounts, and financial overviews.";
  readonly docsUrl = "https://developer.xero.com";
  readonly iconKey = "xero";
  readonly supportsWebhooks = true;

  private static BASE_URL = "https://api.xero.com/api.xro/2.0";
  private static CONNECTIONS_URL = "https://api.xero.com/connections";
  private static AUTH_URL = "https://login.xero.com/identity/connect/authorize";
  private static TOKEN_URL = "https://identity.xero.com/connect/token";

  private static SCOPES = [
    "accounting.invoices.read",
    "accounting.payments",
    "accounting.contacts.read",
    "accounting.settings.read",
    "offline_access",
  ];

  static getClientId(): string {
    return process.env.XERO_CLIENT_ID || "";
  }

  static getClientSecret(): string {
    return process.env.XERO_CLIENT_SECRET || "";
  }

  async getAuthorizationUrl(params: {
    state: string;
    redirectUri: string;
    scopes?: string[];
  }): Promise<string> {
    const clientId = XeroConnector.getClientId();
    if (!clientId) throw new Error("XERO_CLIENT_ID is not configured in environment.");

    const url = new URL(XeroConnector.AUTH_URL);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("redirect_uri", params.redirectUri);
    url.searchParams.set("scope", (params.scopes || XeroConnector.SCOPES).join(" "));
    url.searchParams.set("state", params.state);

    return url.toString();
  }

  async handleOAuthCallback(params: {
    code: string;
    redirectUri: string;
  }): Promise<OAuthTokenResult> {
    const clientId = XeroConnector.getClientId();
    const clientSecret = XeroConnector.getClientSecret();
    if (!clientId || !clientSecret) throw new Error("Xero OAuth credentials not configured.");

    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code: params.code,
      redirect_uri: params.redirectUri,
    });

    const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
    const res = await connectorFetch(XeroConnector.TOKEN_URL, {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
    });

    if (!res.ok) {
      const err = await res.text().catch(() => "");
      throw new Error(`Xero token exchange failed (HTTP ${res.status}): ${err}`);
    }

    const data = (await res.json()) as XeroToken;

    // Discover tenants / organization
    let accountIdentifier = "Xero Organization";
    let tenantId = "";
    try {
      const connRes = await connectorFetch(XeroConnector.CONNECTIONS_URL, {
        headers: { Authorization: `Bearer ${data.access_token}` },
      });
      if (connRes.ok) {
        const tenants = (await connRes.json()) as XeroTenant[];
        if (tenants.length > 0) {
          tenantId = tenants[0].tenantId;
          accountIdentifier = tenants[0].tenantName || tenants[0].tenantId;
        }
      }
    } catch {
      // Fallback
    }

    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: data.expires_in || 1800,
      scopes: (data.scope || "").split(" "),
      accountIdentifier,
      metadata: { tenantId },
    };
  }

  async refreshCredentials(credentials: Record<string, unknown>): Promise<OAuthTokenResult> {
    const clientId = XeroConnector.getClientId();
    const clientSecret = XeroConnector.getClientSecret();
    if (typeof credentials.refreshToken !== "string" || !credentials.refreshToken) throw new Error("No refresh token available for Xero.");

    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: credentials.refreshToken,
    });

    const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
    const res = await connectorFetch(XeroConnector.TOKEN_URL, {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
    });

    if (!res.ok) throw new Error(`Xero token refresh failed: HTTP ${res.status}`);

    const data = (await res.json()) as XeroToken;
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: data.expires_in || 1800,
    };
  }

  async testConnection(
    credentials: Record<string, unknown>,
    config?: Record<string, unknown>
  ): Promise<ConnectorConnectionTestResult> {
    const startTime = Date.now();
    try {
      const res = await connectorFetch(XeroConnector.CONNECTIONS_URL, {
        headers: { Authorization: `Bearer ${credentials.accessToken}` },
      });

      if (!res.ok) {
        return {
          success: false,
          status: res.status === 401 ? "EXPIRED" : "ERROR",
          latencyMs: Date.now() - startTime,
          error: `Xero connection verification returned HTTP ${res.status}`,
        };
      }

      const tenants = (await res.json()) as XeroTenant[];
      if (tenants.length === 0) {
        return {
          success: false,
          status: "CONFIGURATION_REQUIRED",
          latencyMs: Date.now() - startTime,
          error: "No active Xero organizations/tenants authorized.",
        };
      }

      const selectedTenant =
        tenants.find((t) => t.tenantId === config?.tenantId) || tenants[0];

      return {
        success: true,
        status: "CONNECTED",
        accountIdentifier: selectedTenant.tenantName,
        latencyMs: Date.now() - startTime,
        message: `Verified Xero organization '${selectedTenant.tenantName}' (Tenant ID: ${selectedTenant.tenantId}).`,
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
        key: "xero.get_organization",
        name: "Get Xero Organization Details",
        description: "Retrieve company legal name, base currency, tax number, and financial year end.",
        actionClass: "FINANCIAL_READ",
        riskLevel: "LOW",
        requiredScopes: ["accounting.settings.read"],
        inputSchema: z.object({}),
      },
      {
        key: "xero.list_invoices",
        name: "List Invoices",
        description: "List sales invoices and bills with status (e.g. AUTHORISED, PAID, OVERDUE), dates, and totals.",
        actionClass: "FINANCIAL_READ",
        riskLevel: "LOW",
        requiredScopes: ["accounting.invoices.read"],
        inputSchema: listInvoicesInput,
      },
      {
        key: "xero.get_invoice",
        name: "Get Invoice Details",
        description: "Fetch comprehensive line items, subtotal, taxes, and balance due for a specific invoice.",
        actionClass: "FINANCIAL_READ",
        riskLevel: "LOW",
        requiredScopes: ["accounting.invoices.read"],
        inputSchema: getInvoiceInput,
      },
      {
        key: "xero.list_accounts",
        name: "List Chart of Accounts",
        description: "List ledger bank accounts, revenue accounts, and expense categories.",
        actionClass: "FINANCIAL_READ",
        riskLevel: "LOW",
        requiredScopes: ["accounting.settings.read"],
        inputSchema: z.object({}),
      },
      {
        key: "xero.list_contacts",
        name: "List Accounting Contacts",
        description: "List customer and vendor contacts with contact details and account balances.",
        actionClass: "FINANCIAL_READ",
        riskLevel: "LOW",
        requiredScopes: ["accounting.contacts.read"],
        inputSchema: listContactsInput,
      },
      {
        key: "record_supplier_payment",
        name: "Record Supplier Bill Payment",
        description: "Record an existing SGD bank payment against an approved Xero supplier bill after human approval. Does not transfer funds.",
        actionClass: "FINANCIAL_WRITE",
        riskLevel: "HIGH",
        requiredScopes: ["accounting.invoices.read", "accounting.settings.read", "accounting.payments"],
        inputSchema: recordPaymentInput,
        executionKey: input => {
          const payment = recordPaymentInput.safeParse(input);
          const terms = paymentTerms.safeParse(input.terms);
          if (!payment.success || !terms.success) return undefined;
          const { invoiceId, accountId, reference } = payment.data;
          const identity = [terms.data.tenantId, invoiceId, accountId, reference.normalize("NFKC").toLowerCase()];
          return "xero:" + createHash("sha256").update(JSON.stringify(identity)).digest("hex");
        },
        prepareApproval: async (context, input) => {
          const payment = recordPaymentInput.parse(input);
          const terms = await this.getPaymentTerms(context, payment);
          return {
            input: { ...payment, terms },
            summary: `Record an existing SGD ${payment.amount.toFixed(2)} payment to ${terms.supplier} on bill ${terms.invoiceNumber}, using ${terms.bankAccount}. Payment date ${payment.date}. Bank reference ${payment.reference}. No funds will be transferred.`,
          };
        },
      },
    ];
  }

  private getTenantId(context: ConnectorExecutionContext): string {
    const metadata = context.credentials.metadata;
    const metadataTenantId = metadata && typeof metadata === "object" && "tenantId" in metadata
      ? metadata.tenantId
      : undefined;
    const tenantId = context.config?.tenantId || metadataTenantId || context.credentials.tenantId;
    return typeof tenantId === "string" ? tenantId : "";
  }

  private async getPaymentTerms(context: ConnectorExecutionContext, payment: z.infer<typeof recordPaymentInput>) {
    const token = context.credentials.accessToken;
    const tenantId = xeroId.safeParse(this.getTenantId(context));
    if (typeof token !== "string" || !token || !tenantId.success) {
      throw new ConnectorHttpError(400, "XERO_CONNECTION_REQUIRED", "Connect a Xero organisation using OAuth to record bill payments.");
    }
    const headers = { Authorization: `Bearer ${token}`, "xero-tenant-id": tenantId.data, Accept: "application/json" };
    const read = async (route: string) => {
      const result = await connectorFetch(XeroConnector.BASE_URL + route, { headers });
      if (!result.ok) throw new ConnectorHttpError(result.status, "XERO_TERMS_UNAVAILABLE", "Could not read the Xero bill or bank account.");
      return result.json();
    };
    const [billResponse, accountResponse] = await Promise.all([
      read(`/Invoices/${payment.invoiceId}`),
      read(`/Accounts/${payment.accountId}`),
    ]);
    const bill = z.object({ Invoices: z.tuple([z.object({
      InvoiceID: xeroId, InvoiceNumber: z.string().optional(), Type: z.literal("ACCPAY"),
      Status: z.literal("AUTHORISED"), CurrencyCode: z.literal("SGD"), AmountDue: paymentAmount,
      Contact: z.object({ ContactID: xeroId, Name: z.string() }),
    })]) }).safeParse(billResponse).data?.Invoices[0];
    const account = z.object({ Accounts: z.tuple([z.object({
      AccountID: xeroId, Name: z.string(), Type: z.literal("BANK"),
      Status: z.literal("ACTIVE"), CurrencyCode: z.literal("SGD"),
    })]) }).safeParse(accountResponse).data?.Accounts[0];
    if (bill?.InvoiceID !== payment.invoiceId || account?.AccountID !== payment.accountId) {
      throw new ConnectorHttpError(409, "XERO_TERMS_UNAVAILABLE", "Select an approved SGD supplier bill and an active SGD bank account.");
    }
    const terms = paymentTerms.parse({
      tenantId: tenantId.data, invoiceNumber: bill.InvoiceNumber || bill.InvoiceID,
      contactId: bill.Contact.ContactID, supplier: bill.Contact.Name,
      bankAccount: account.Name, amountDue: bill.AmountDue,
    });
    if (payment.amount > terms.amountDue) {
      throw new ConnectorHttpError(409, "XERO_AMOUNT_EXCEEDS_BALANCE", "The payment exceeds the outstanding bill amount.");
    }
    return terms;
  }

  async executeTool(
    toolKey: string,
    context: ConnectorExecutionContext,
    input: Record<string, unknown>
  ): Promise<ConnectorToolResult> {
    const token = context.credentials.accessToken || context.credentials.apiKey;
    const tenantId = this.getTenantId(context);

    if (typeof token !== "string" || !token) {
      return {
        success: false,
        status: "FAILED",
        error: { code: "AUTH_MISSING", message: "No access token in connection." },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }

    if (toolKey !== "record_supplier_payment" && !tenantId) {
      return {
        success: false,
        status: "FAILED",
        error: { code: "TENANT_MISSING", message: "No Xero tenantId specified for workspace connection." },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }

    const headers = {
      Authorization: `Bearer ${token}`,
      "xero-tenant-id": tenantId,
      Accept: "application/json",
    };

    try {
      switch (toolKey) {
        case "xero.get_organization": {
          const res = await connectorFetch(`${XeroConnector.BASE_URL}/Organisation`, { headers });
          if (!res.ok) throw new ConnectorHttpError(res.status, "XERO_API_FAILED", "Failed to get organisation.");

          const data = (await res.json()) as { Organisations?: XeroOrganization[] };
          const org = data.Organisations?.[0] || {};
          return {
            success: true,
            status: "SUCCESS",
            data: {
              name: org.Name,
              legalName: org.LegalName,
              baseCurrency: org.BaseCurrency || "SGD",
              countryCode: org.CountryCode,
              taxNumber: org.TaxNumber,
              financialYearEndDay: org.FinancialYearEndDay,
              financialYearEndMonth: org.FinancialYearEndMonth,
              isUntrustedExternalData: true,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "xero.list_invoices": {
          const { page, statuses, type } = listInvoicesInput.parse(input);
          let url = `${XeroConnector.BASE_URL}/Invoices?page=${page}`;
          if (statuses?.length) {
            const statusFilter = statuses.map((s) => `Status=="${s}"`).join(" OR ");
            url += `&where=${encodeURIComponent(statusFilter)}`;
          }
          if (type) {
            url += `&where=${encodeURIComponent(`Type=="${type}"`)}`;
          }

          const res = await connectorFetch(url, { headers });
          if (!res.ok) throw new ConnectorHttpError(res.status, "XERO_API_FAILED", "Failed to list invoices.");

          const data = (await res.json()) as { Invoices?: XeroInvoice[] };
          const invoices = (data.Invoices || []).map((inv) => ({
            id: inv.InvoiceID,
            invoiceNumber: inv.InvoiceNumber,
            type: inv.Type,
            contactName: inv.Contact?.Name,
            status: inv.Status,
            date: inv.DateString,
            dueDate: inv.DueDateString,
            total: inv.Total,
            amountDue: inv.AmountDue,
            amountPaid: inv.AmountPaid,
            currencyCode: inv.CurrencyCode,
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { count: invoices.length, invoices },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "xero.get_invoice": {
          const { invoiceId } = getInvoiceInput.parse(input);
          const res = await connectorFetch(`${XeroConnector.BASE_URL}/Invoices/${encodeURIComponent(invoiceId)}`, {
            headers,
          });
          if (!res.ok) throw new ConnectorHttpError(res.status, "NOT_FOUND", `Invoice ${invoiceId} not found.`);

          const data = (await res.json()) as { Invoices?: XeroInvoice[] };
          const inv = data.Invoices?.[0];
          if (!inv) throw new ConnectorHttpError(404, "NOT_FOUND", `Invoice ${invoiceId} not found.`);
          return {
            success: true,
            status: "SUCCESS",
            data: {
              id: inv.InvoiceID,
              invoiceNumber: inv.InvoiceNumber,
              type: inv.Type,
              contact: { name: inv.Contact?.Name, contactId: inv.Contact?.ContactID },
              status: inv.Status,
              date: inv.DateString,
              dueDate: inv.DueDateString,
              subTotal: inv.SubTotal,
              totalTax: inv.TotalTax,
              total: inv.Total,
              amountDue: inv.AmountDue,
              currencyCode: inv.CurrencyCode,
              lineItems: (inv.LineItems || []).map((l) => ({
                description: l.Description,
                quantity: l.Quantity,
                unitAmount: l.UnitAmount,
                lineAmount: l.LineAmount,
                taxType: l.TaxType,
              })),
              isUntrustedExternalData: true,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "xero.list_accounts": {
          const res = await connectorFetch(`${XeroConnector.BASE_URL}/Accounts`, { headers });
          if (!res.ok) throw new ConnectorHttpError(res.status, "XERO_API_FAILED", "Failed to list accounts.");

          const data = (await res.json()) as { Accounts?: XeroAccount[] };
          const accounts = (data.Accounts || []).map((a) => ({
            id: a.AccountID,
            code: a.Code,
            name: a.Name,
            type: a.Type,
            status: a.Status,
            currencyCode: a.CurrencyCode,
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { count: accounts.length, accounts },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "xero.list_contacts": {
          const { page } = listContactsInput.parse(input);
          const res = await connectorFetch(`${XeroConnector.BASE_URL}/Contacts?page=${page}`, { headers });
          if (!res.ok) throw new ConnectorHttpError(res.status, "XERO_API_FAILED", "Failed to list contacts.");

          const data = (await res.json()) as { Contacts?: XeroContact[] };
          const contacts = (data.Contacts || []).map((c) => ({
            id: c.ContactID,
            name: c.Name,
            emailAddress: c.EmailAddress,
            phones: (c.Phones || []).map((p) => p.PhoneNumber).filter(Boolean),
            isCustomer: c.IsCustomer,
            isSupplier: c.IsSupplier,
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

        case "record_supplier_payment": {
          if (!context.approvedActionId) {
            throw new ConnectorHttpError(403, "APPROVAL_REQUIRED", "Request approval in Nexus before recording a Xero bill payment.");
          }
          const payment = recordPaymentInput.safeParse(input);
          const approvedTerms = paymentTerms.safeParse(input.terms);
          if (!payment.success || !approvedTerms.success) {
            throw new ConnectorHttpError(409, "XERO_TERMS_REQUIRED", "Create a new approval with a verified Xero bill and bank account.");
          }
          if (this.getTenantId(context).toLowerCase() !== approvedTerms.data.tenantId) {
            throw new ConnectorHttpError(409, "XERO_TERMS_CHANGED", "The Xero organisation changed. Review it and request a new approval.");
          }
          const terms = await this.getPaymentTerms(context, payment.data);
          if (JSON.stringify(terms) !== JSON.stringify(approvedTerms.data)) {
            throw new ConnectorHttpError(409, "XERO_TERMS_CHANGED", "The Xero bill or account changed. Review it and request a new approval.");
          }
          const { invoiceId, accountId, amount, date, reference } = payment.data;
          const response = await connectorFetch(`${XeroConnector.BASE_URL}/Payments`, {
            method: "PUT",
            headers: {
              ...headers,
              "xero-tenant-id": terms.tenantId,
              "Content-Type": "application/json",
              "Idempotency-Key": `nexus-${context.approvedActionId}`,
            },
            body: JSON.stringify({
              Invoice: { InvoiceID: invoiceId }, Account: { AccountID: accountId },
              Amount: amount, Date: date, Reference: reference,
            }),
          });
          if (!response.ok) {
            throw new ConnectorHttpError(response.status, "XERO_PAYMENT_REJECTED", "Xero rejected the payment record. Check the bill and bank account in Xero.");
          }
          const { Payments: [receipt] } = await confirmedReceipt(response, paymentReceipt, "Xero");
          // Xero JSON also represents a calendar date as UTC milliseconds.
          const day = Date.parse(date);
          const sameDate = receipt.Date === date || receipt.Date === `/Date(${day}+0000)/` ||
            receipt.Date === `/Date(${day})/`;
          if (receipt.Invoice.InvoiceID !== invoiceId || receipt.Account.AccountID !== accountId ||
              receipt.Amount !== amount || !sameDate || receipt.Reference !== reference) {
            throw new ConnectorHttpError(502, "OUTCOME_UNKNOWN", "Xero returned different payment details. Reconcile the bill in Xero before retrying.");
          }
          return {
            success: true, status: "SUCCESS", isLive: true, fetchedAt: new Date().toISOString(),
            data: {
              paymentId: receipt.PaymentID, invoiceId, accountId, amount, currency: "SGD", date, reference,
              message: "Payment recorded in Xero. Nexus did not transfer funds.",
            },
          };
        }

        default:
          return {
            success: false,
            status: "FAILED",
            error: { code: "UNKNOWN_TOOL", message: `Tool ${toolKey} not supported by Xero connector.` },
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
          message: errorMessage(err, "Xero error."),
          retryAfterMs: errorNumber(err, "retryAfterMs"),
        },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }
  }
}
