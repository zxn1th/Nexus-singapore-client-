import { friendlyError, keyLooksLike, type FriendlyError } from "./setup-guide";
import { prisma } from "../prisma";
import type { Prisma, LLMProviderType, LLMConnectionStatus, LLMProviderConnection } from "@prisma/client";
import { encryptApiKey, decryptApiKey, maskApiKey } from "./crypto";
import { validateAndNormalizeBaseUrl } from "./security";
import { trackUsage } from "../nexus/telemetry/client";
import { universalProviderRegistry } from "./universal-registry";
import type {
  AdapterConfig,
  ConnectionTestResult,
  ModelDescriptor,
  UniversalLLMAdapter,
} from "./types";
import { getStoredSettings } from "./store";
import { GEMINI_DEFAULT_MODEL, NVIDIA_DEFAULT_MODEL } from "./starter-models";
import {
  AI_NOT_CONFIGURED_MESSAGE,
  AiNotConfiguredError,
  deterministicFallbackAllowed,
  isAiNotConfigured,
} from "./fallback-policy";

export interface SafeConnectionViewModel {
  id: string;
  name: string;
  providerType: LLMProviderType;
  baseUrl?: string | null;
  hasKey: boolean;
  maskedKey: string;
  status: LLMConnectionStatus;
  isDefault: boolean;
  priority: number;
  lastTestedAt?: string | null;
  lastSuccessfulAt?: string | null;
  lastErrorCode?: string | null;
  lastErrorMessage?: string | null;
  models: Array<{
    id: string;
    modelId: string;
    displayName?: string | null;
    temperature: number;
    maxOutputTokens?: number | null;
    supportsTools: boolean;
    supportsStreaming: boolean;
    enabled: boolean;
  }>;
}

export interface SaveConnectionInput {
  id?: string;
  name: string;
  providerType: LLMProviderType;
  baseUrl?: string;
  apiKey?: string; // Raw user key to be encrypted
  defaultModel?: string;
  verifyBeforeSave?: boolean;
  isDefault?: boolean;
  priority?: number;
  models?: Array<{
    modelId: string;
    displayName?: string;
    temperature?: number;
    maxOutputTokens?: number;
    supportsTools?: boolean;
    supportsStreaming?: boolean;
    enabled?: boolean;
  }>;
}

export interface ResolvedProviderRuntime {
  adapter: UniversalLLMAdapter;
  config: AdapterConfig;
  model: string;
  connectionId?: string;
  providerType: LLMProviderType | "DETERMINISTIC";
  supportsTools: boolean;
  source: "AGENT_OVERRIDE" | "WORKSPACE_DEFAULT" | "USER_DEFAULT" | "SYSTEM_ENV";
}

export class ProviderVerificationError extends Error {
  readonly friendly: FriendlyError;

  constructor(result: ConnectionTestResult, providerType: LLMProviderType) {
    const friendly = providerType === "GEMINI" &&
      (result.status === "UNREACHABLE" || /HTTP 5\d\d\b/.test(result.error ?? ""))
      ? { kind: "network" as const, title: "Google did not complete the model test", nextStep: "Choose another model or try again later. Your saved connection is unchanged." }
      : friendlyError(result, providerType);
    super(friendly.title);
    this.friendly = friendly;
  }
}

export class ConnectionService {
  /**
   * List connections accessible to the workspace
   */
  async listConnections(workspaceId: string, userId?: string): Promise<SafeConnectionViewModel[]> {
    const whereConditions: Prisma.LLMProviderConnectionWhereInput[] = [{ workspaceId }];
    if (userId) {
      whereConditions.push({ userId, workspaceId: null });
    }

    const connections = await prisma.lLMProviderConnection.findMany({
      where: { OR: whereConditions },
      include: {
        models: {
          orderBy: { createdAt: "asc" },
        },
      },
      orderBy: [{ isDefault: "desc" }, { priority: "desc" }, { createdAt: "desc" }],
    });

    return connections.map((conn) => {
      const decrypted = conn.encryptedApiKey ? decryptApiKey(conn.encryptedApiKey) : "";
      return {
        id: conn.id,
        name: conn.name,
        providerType: conn.providerType,
        baseUrl: conn.baseUrl,
        hasKey: Boolean(conn.encryptedApiKey),
        maskedKey: maskApiKey(decrypted),
        status: conn.status,
        isDefault: conn.isDefault,
        priority: conn.priority,
        lastTestedAt: conn.lastTestedAt?.toISOString() || null,
        lastSuccessfulAt: conn.lastSuccessfulAt?.toISOString() || null,
        lastErrorCode: conn.lastErrorCode,
        lastErrorMessage: conn.lastErrorMessage,
        models: conn.models.map((m) => ({
          id: m.id,
          modelId: m.modelId,
          displayName: m.displayName,
          temperature: m.temperature,
          maxOutputTokens: m.maxOutputTokens,
          supportsTools: m.supportsTools,
          supportsStreaming: m.supportsStreaming,
          enabled: m.enabled,
        })),
      };
    });
  }

  /**
   * Create or update a provider connection with encrypted API key
   */
  async saveConnection(
    workspaceId: string,
    userId: string | undefined,
    input: SaveConnectionInput
  ): Promise<SafeConnectionViewModel> {
    const normalizedBaseUrl = input.baseUrl
      ? validateAndNormalizeBaseUrl(input.baseUrl, {
          allowLocalhost: input.providerType === "OLLAMA" || input.providerType === "OPENAI_COMPATIBLE" || input.providerType === "CUSTOM",
        })
      : null;

    // Validate the proposed key and model together, before touching any saved
    // credentials. Never hold a database transaction open during provider I/O.
    let verifiedAt: Date | undefined;
    let expectedVersion: Date | undefined;
    if (input.verifyBeforeSave) {
      const apiKey = input.apiKey?.trim();
      const defaultModel = input.defaultModel?.trim();
      if (!apiKey || !defaultModel || input.models?.length) {
        throw new Error("Verification requires a key and one selected model.");
      }
      if (input.id) {
        const current = await prisma.lLMProviderConnection.findFirstOrThrow({
          where: { id: input.id, workspaceId },
          select: { updatedAt: true },
        });
        expectedVersion = current.updatedAt;
      }
      const result = await this.testConnection(workspaceId, {
        providerType: input.providerType,
        apiKey,
        defaultModel,
        baseUrl: normalizedBaseUrl ?? undefined,
      });
      if (!result.success || result.status !== "CONNECTED") {
        throw new ProviderVerificationError(result, input.providerType);
      }
      input = { ...input, defaultModel };
      verifiedAt = new Date();
    }

    const saved = await prisma.$transaction((tx) =>
      this.persistConnection(tx, workspaceId, userId, input, normalizedBaseUrl, verifiedAt, expectedVersion)
    );
    if (verifiedAt) trackUsage("ai_ready");
    return saved;
  }

  private async persistConnection(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    userId: string | undefined,
    input: SaveConnectionInput,
    normalizedBaseUrl: string | null,
    verifiedAt?: Date,
    expectedVersion?: Date
  ): Promise<SafeConnectionViewModel> {
    const verified = verifiedAt ? {
      status: "CONNECTED" as const,
      lastTestedAt: verifiedAt,
      lastSuccessfulAt: verifiedAt,
      lastErrorCode: null,
      lastErrorMessage: null,
    } : {};
    if (input.isDefault) {
      await tx.lLMProviderConnection.updateMany({
        where: { workspaceId, isDefault: true, id: input.id ? { not: input.id } : undefined },
        data: { isDefault: false },
      });
    }

    let connection: LLMProviderConnection;

    if (input.id) {
      // Tenant check: ensure connection belongs to this workspace
      const existing = await tx.lLMProviderConnection.findFirst({
        where: { id: input.id, workspaceId, updatedAt: expectedVersion },
      });
      if (!existing) {
        throw new Error("Connection not found or unauthorized for this workspace.");
      }

      const changedEndpoint = existing.providerType !== input.providerType || existing.baseUrl !== normalizedBaseUrl;
      if (changedEndpoint && existing.encryptedApiKey && input.apiKey === undefined) {
        throw Object.assign(new Error("Enter a new key or clear the old key when changing AI endpoints."), { statusCode: 400 });
      }
      let encryptedApiKey = existing.encryptedApiKey;
      if (input.apiKey !== undefined) {
        encryptedApiKey = input.apiKey.trim().length > 0 ? encryptApiKey(input.apiKey.trim()) : null;
      }

      connection = await tx.lLMProviderConnection.update({
        where: { id: input.id },
        data: {
          name: input.name,
          providerType: input.providerType,
          baseUrl: normalizedBaseUrl,
          encryptedApiKey,
          isDefault: input.isDefault ?? existing.isDefault,
          priority: input.priority ?? existing.priority,
          ...((changedEndpoint || input.apiKey !== undefined) && !verifiedAt ? {
            status: "NOT_CONFIGURED" as const, lastTestedAt: null, lastSuccessfulAt: null,
            lastErrorCode: null, lastErrorMessage: null,
          } : {}),
          ...verified,
          updatedAt: new Date(),
        },
      });
    } else {
      const encryptedApiKey =
        input.apiKey && input.apiKey.trim().length > 0 ? encryptApiKey(input.apiKey.trim()) : null;

      connection = await tx.lLMProviderConnection.create({
        data: {
          workspaceId,
          userId: userId || null,
          name: input.name,
          providerType: input.providerType,
          baseUrl: normalizedBaseUrl,
          encryptedApiKey,
          isDefault: input.isDefault ?? false,
          priority: input.priority ?? 0,
          status: "NOT_CONFIGURED",
          ...verified,
        },
      });
    }

    // Save or update model profiles if supplied
    if (input.models && input.models.length > 0) {
      for (const m of input.models) {
        const existingModel = await tx.lLMModelProfile.findFirst({
          where: { providerConnectionId: connection.id, modelId: m.modelId },
        });

        if (existingModel) {
          await tx.lLMModelProfile.update({
            where: { id: existingModel.id },
            data: {
              displayName: m.displayName || m.modelId,
              temperature: m.temperature ?? 0.2,
              maxOutputTokens: m.maxOutputTokens,
              supportsTools: m.supportsTools ?? false,
              supportsStreaming: m.supportsStreaming ?? true,
              enabled: m.enabled ?? true,
            },
          });
        } else {
          await tx.lLMModelProfile.create({
            data: {
              providerConnectionId: connection.id,
              modelId: m.modelId,
              displayName: m.displayName || m.modelId,
              temperature: m.temperature ?? 0.2,
              maxOutputTokens: m.maxOutputTokens,
              supportsTools: m.supportsTools ?? false,
              supportsStreaming: m.supportsStreaming ?? true,
              enabled: m.enabled ?? true,
            },
          });
        }
      }
    } else if (input.defaultModel) {
      // The chosen default becomes the connection's only model, so re-saving with a different
      // model (the setup wizard does) can't leave an older profile that callers read as models[0].
      await tx.lLMModelProfile.deleteMany({
        where: { providerConnectionId: connection.id, modelId: { not: input.defaultModel } },
      });
      const existingModel = await tx.lLMModelProfile.findFirst({
        where: { providerConnectionId: connection.id, modelId: input.defaultModel },
      });
      if (existingModel && verifiedAt && !existingModel.enabled) {
        await tx.lLMModelProfile.update({ where: { id: existingModel.id }, data: { enabled: true } });
      } else if (!existingModel) {
        await tx.lLMModelProfile.create({
          data: {
            providerConnectionId: connection.id,
            modelId: input.defaultModel,
            displayName: input.defaultModel,
            supportsTools: input.providerType !== "GEMINI",
            supportsStreaming: input.providerType !== "GEMINI",
          },
        });
      }
    }

    const full = await tx.lLMProviderConnection.findUniqueOrThrow({
      where: { id: connection.id },
      include: { models: true },
    });

    const decrypted = full.encryptedApiKey ? decryptApiKey(full.encryptedApiKey) : "";
    return {
      id: full.id,
      name: full.name,
      providerType: full.providerType,
      baseUrl: full.baseUrl,
      hasKey: Boolean(full.encryptedApiKey),
      maskedKey: maskApiKey(decrypted),
      status: full.status,
      isDefault: full.isDefault,
      priority: full.priority,
      lastTestedAt: full.lastTestedAt?.toISOString() || null,
      lastSuccessfulAt: full.lastSuccessfulAt?.toISOString() || null,
      lastErrorCode: full.lastErrorCode,
      lastErrorMessage: full.lastErrorMessage,
      models: full.models.map((m) => ({
        id: m.id,
        modelId: m.modelId,
        displayName: m.displayName,
        temperature: m.temperature,
        maxOutputTokens: m.maxOutputTokens,
        supportsTools: m.supportsTools,
        supportsStreaming: m.supportsStreaming,
        enabled: m.enabled,
      })),
    };
  }

  /**
   * Delete a connection securely with workspace isolation
   */
  async deleteConnection(connectionId: string, workspaceId: string): Promise<boolean> {
    const existing = await prisma.lLMProviderConnection.findFirst({
      where: { id: connectionId, workspaceId },
    });
    if (!existing) {
      throw new Error("Connection not found or unauthorized.");
    }

    await prisma.lLMProviderConnection.delete({
      where: { id: connectionId },
    });
    return true;
  }

  /**
   * Real connection test (either on an existing DB connection or in-flight preview)
   */
  async testConnection(
    workspaceId: string,
    connectionIdOrConfig:
      | string
      | {
          providerType: LLMProviderType;
          apiKey?: string;
          baseUrl?: string;
          defaultModel?: string;
        }
  ): Promise<ConnectionTestResult> {
    let providerType: LLMProviderType;
    let apiKey = "";
    let baseUrl: string | undefined;
    let defaultModel: string | undefined;
    let connectionId: string | undefined;
    let testedVersion: Date | undefined;

    if (typeof connectionIdOrConfig === "string") {
      connectionId = connectionIdOrConfig;
      const conn = await prisma.lLMProviderConnection.findFirst({
        where: { id: connectionId, workspaceId },
        include: { models: true },
      });
      if (!conn) {
        throw new Error("Connection not found.");
      }
      providerType = conn.providerType;
      apiKey = conn.encryptedApiKey ? decryptApiKey(conn.encryptedApiKey) : "";
      baseUrl = conn.baseUrl || undefined;
      defaultModel = conn.models[0]?.modelId;
      testedVersion = conn.updatedAt;
    } else {
      providerType = connectionIdOrConfig.providerType;
      apiKey = connectionIdOrConfig.apiKey || "";
      baseUrl = connectionIdOrConfig.baseUrl;
      defaultModel = connectionIdOrConfig.defaultModel;
    }

    const adapter = universalProviderRegistry.getAdapter(providerType);
    const testConfig: AdapterConfig = {
      apiKey,
      baseUrl,
      defaultModel,
    };

    const result = await adapter.testConnection(testConfig);

    // If connection exists in DB, update status and timestamps
    if (connectionId) {
      const updated = await prisma.lLMProviderConnection.updateMany({
        where: { id: connectionId, workspaceId, updatedAt: testedVersion },
        data: {
          status: result.status,
          lastTestedAt: new Date(),
          lastSuccessfulAt: result.success ? new Date() : undefined,
          lastErrorCode: result.status !== "CONNECTED" ? result.status : null,
          lastErrorMessage: result.success ? null : result.error || result.message || null,
        },
      });
      if (updated.count && result.status === "CONNECTED") trackUsage("ai_ready");
    }

    return result;
  }

  /**
   * Discover available models dynamically from provider
   */
  async listModelsForConnection(
    workspaceId: string,
    connectionIdOrConfig:
      | string
      | {
          providerType: LLMProviderType;
          apiKey?: string;
          baseUrl?: string;
        }
  ): Promise<ModelDescriptor[]> {
    let providerType: LLMProviderType;
    let apiKey = "";
    let baseUrl: string | undefined;

    if (typeof connectionIdOrConfig === "string") {
      const conn = await prisma.lLMProviderConnection.findFirst({
        where: { id: connectionIdOrConfig, workspaceId },
      });
      if (!conn) throw new Error("Connection not found.");
      providerType = conn.providerType;
      apiKey = conn.encryptedApiKey ? decryptApiKey(conn.encryptedApiKey) : "";
      baseUrl = conn.baseUrl || undefined;
    } else {
      providerType = connectionIdOrConfig.providerType;
      apiKey = connectionIdOrConfig.apiKey || "";
      baseUrl = connectionIdOrConfig.baseUrl;
    }

    const adapter = universalProviderRegistry.getAdapter(providerType);
    return adapter.listModels({ apiKey, baseUrl });
  }

  /**
   * Resolves the active provider connection and model profile following the hierarchy:
   * 1. Agent deployment override
   * 2. Workspace default connection
   * 3. User default connection
   * 4. System ENV provider connection
   */
  async resolveActiveProvider(
    workspaceId: string,
    options?: {
      agentDeploymentId?: string;
      userId?: string;
      requireTools?: boolean;
    }
  ): Promise<ResolvedProviderRuntime> {
    // AI_PROVIDER=deterministic forces the template engine for tests. In the shipped app a stray
    // value is ignored, so users get their real AI (or the "connect an AI" message), never canned text.
    if (process.env.AI_PROVIDER === "deterministic" && deterministicFallbackAllowed()) {
      const adapter = universalProviderRegistry.getDeterministicAdapter();
      return {
        adapter,
        config: { defaultModel: "nexus-deterministic-v2" },
        model: "nexus-deterministic-v2",
        providerType: "DETERMINISTIC",
        supportsTools: true,
        source: "SYSTEM_ENV",
      };
    }

    // 1. Check Agent Deployment override
    if (options?.agentDeploymentId) {
      const deployment = await prisma.agentDeployment.findFirst({
        where: { id: options.agentDeploymentId, workspaceId },
      });

      let cfg: { providerConnectionId?: string; modelId?: string } | undefined;
      if (deployment?.configuration) {
        try {
          cfg = JSON.parse(deployment.configuration);
        } catch {
          // A legacy malformed override can still use the workspace provider.
        }
      }
      if (cfg) {
        if (cfg.providerConnectionId) {
          const conn = await prisma.lLMProviderConnection.findFirst({
            where: { id: cfg.providerConnectionId, workspaceId },
            include: { models: true },
          });
          if (conn) {
            const adapter = universalProviderRegistry.getAdapter(conn.providerType);
            const apiKey = conn.encryptedApiKey ? decryptApiKey(conn.encryptedApiKey) : "";
            const model = cfg.modelId || conn.models[0]?.modelId || "default";
            const supportsTools = await adapter.supportsTools(model, { apiKey, baseUrl: conn.baseUrl || undefined });

            return {
              adapter,
              config: { apiKey, baseUrl: conn.baseUrl || undefined, defaultModel: model },
              model,
              connectionId: conn.id,
              providerType: conn.providerType,
              supportsTools: Boolean(supportsTools),
              source: "AGENT_OVERRIDE",
            };
          }
        }
      }
    }

    // 1b. Check stored settings from file store (nexus-ai-settings.json) for this workspace first
    const stored = getStoredSettings(workspaceId);
    if (stored?.apiKey && stored.apiKey.trim().length > 0) {
      let provType: LLMProviderType = "OPENAI";
      const key = stored.apiKey.trim();
      const rawUrl = stored.baseUrl?.trim();
      const baseUrl = rawUrl && rawUrl.length > 0 ? rawUrl : undefined;

      if (stored.provider === "gemini" || keyLooksLike("GEMINI", key)) {
        provType = "GEMINI";
      } else if (baseUrl && baseUrl.includes("openrouter.ai")) {
        provType = "OPENROUTER";
      } else if (baseUrl && baseUrl.includes("api.nvidia.com")) {
        provType = "NVIDIA";
      } else if (baseUrl) {
        provType = "OPENAI_COMPATIBLE";
      } else if (stored.provider === "openai") {
        provType = "OPENAI";
      }

      const adapter = universalProviderRegistry.getAdapter(provType);
      const model = stored.model || (provType === "GEMINI" ? GEMINI_DEFAULT_MODEL : "gpt-4o-mini");
      const supportsTools = await adapter.supportsTools(model, { apiKey: key, baseUrl });

      return {
        adapter,
        config: { apiKey: key, baseUrl, defaultModel: model },
        model,
        providerType: provType,
        supportsTools: Boolean(supportsTools),
        source: "WORKSPACE_DEFAULT",
      };
    }

    // Workspace providers take priority over the actor's own unscoped connection.
    // Connections attached to a different workspace belong to that workspace.
    const usableStatus = { notIn: ["UNREACHABLE", "INVALID_KEY", "MISCONFIGURED", "ERROR"] satisfies LLMConnectionStatus[] };
    const byPreference = [{ isDefault: "desc" as const }, { priority: "desc" as const }];
    const workspaceConnection = workspaceId ? await prisma.lLMProviderConnection.findFirst({
      where: { workspaceId, status: usableStatus },
      include: { models: true },
      orderBy: byPreference,
    }) : null;
    const personalConnection = !workspaceConnection && options?.userId ? await prisma.lLMProviderConnection.findFirst({
      where: { workspaceId: null, userId: options.userId, status: usableStatus },
      include: { models: true },
      orderBy: byPreference,
    }) : null;
    const connection = workspaceConnection ?? personalConnection;
    if (connection) {
      const adapter = universalProviderRegistry.getAdapter(connection.providerType);
      const apiKey = connection.encryptedApiKey ? decryptApiKey(connection.encryptedApiKey) : "";
      const model = connection.models.find((item) => item.enabled)?.modelId || connection.models[0]?.modelId || "default";
      const baseUrl = connection.baseUrl || undefined;
      const supportsTools = await adapter.supportsTools(model, { apiKey, baseUrl });

      return {
        adapter,
        config: { apiKey, baseUrl, defaultModel: model },
        model,
        connectionId: connection.id,
        providerType: connection.providerType,
        supportsTools: Boolean(supportsTools),
        source: workspaceConnection ? "WORKSPACE_DEFAULT" : "USER_DEFAULT",
      };
    }

    // System environment credentials are explicitly shared by this deployment.
    // NVIDIA ENV
    if (process.env.NVIDIA_API_KEY && process.env.NVIDIA_API_KEY.trim().length > 0) {
      const adapter = universalProviderRegistry.getAdapter("NVIDIA");
      return {
        adapter,
        config: { apiKey: process.env.NVIDIA_API_KEY.trim(), defaultModel: NVIDIA_DEFAULT_MODEL },
        model: NVIDIA_DEFAULT_MODEL,
        providerType: "NVIDIA",
        supportsTools: true,
        source: "SYSTEM_ENV",
      };
    }

    // OpenAI ENV
    if (process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY.trim().length > 0) {
      const adapter = universalProviderRegistry.getAdapter("OPENAI");
      return {
        adapter,
        config: { apiKey: process.env.OPENAI_API_KEY.trim(), defaultModel: "gpt-4o-mini" },
        model: "gpt-4o-mini",
        providerType: "OPENAI",
        supportsTools: true,
        source: "SYSTEM_ENV",
      };
    }

    // Anthropic ENV
    if (process.env.ANTHROPIC_API_KEY && process.env.ANTHROPIC_API_KEY.trim().length > 0) {
      const adapter = universalProviderRegistry.getAdapter("ANTHROPIC");
      return {
        adapter,
        config: { apiKey: process.env.ANTHROPIC_API_KEY.trim(), defaultModel: "claude-opus-5-5" },
        model: "claude-opus-5-5",
        providerType: "ANTHROPIC",
        supportsTools: true,
        source: "SYSTEM_ENV",
      };
    }

    // OpenRouter ENV
    if (process.env.OPENROUTER_API_KEY && process.env.OPENROUTER_API_KEY.trim().length > 0) {
      const adapter = universalProviderRegistry.getAdapter("OPENROUTER");
      return {
        adapter,
        config: { apiKey: process.env.OPENROUTER_API_KEY.trim(), defaultModel: "meta-llama/llama-3.1-70b-instruct" },
        model: "meta-llama/llama-3.1-70b-instruct",
        providerType: "OPENROUTER",
        supportsTools: true,
        source: "SYSTEM_ENV",
      };
    }

    // Gemini ENV
    if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0) {
      const adapter = universalProviderRegistry.getAdapter("GEMINI");
      return {
        adapter,
        config: { apiKey: process.env.GEMINI_API_KEY.trim(), defaultModel: GEMINI_DEFAULT_MODEL },
        model: GEMINI_DEFAULT_MODEL,
        providerType: "GEMINI",
        supportsTools: true,
        source: "SYSTEM_ENV",
      };
    }

    // Check Local Ollama fallback if running
    try {
      const ollama = universalProviderRegistry.getAdapter("OLLAMA");
      const test = await ollama.testConnection({ baseUrl: "http://127.0.0.1:11434" });
      if (test.success) {
        return {
          adapter: ollama,
          config: { baseUrl: "http://127.0.0.1:11434", defaultModel: test.model },
          model: test.model,
          providerType: "OLLAMA",
          supportsTools: Boolean(test.toolCallingVerified),
          source: "SYSTEM_ENV",
        };
      }
    } catch {
      // Ollama not running locally
    }

    // 5. No AI connected. The built-in template engine only stands in during development and
    // tests; the shipped app says so plainly instead of answering with canned text.
    if (!deterministicFallbackAllowed()) throw new AiNotConfiguredError();
    const deterministic = universalProviderRegistry.getDeterministicAdapter();
    return {
      adapter: deterministic,
      config: { defaultModel: "nexus-deterministic-v2" },
      model: "nexus-deterministic-v2",
      providerType: "DETERMINISTIC",
      supportsTools: true,
      source: "SYSTEM_ENV",
    };
  }
}

export { AI_NOT_CONFIGURED_MESSAGE, AiNotConfiguredError, isAiNotConfigured, deterministicFallbackAllowed };

export const connectionService = new ConnectionService();
