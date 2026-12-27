import { prisma } from "../prisma";
import type {
  LLMProviderType,
  LLMConnectionStatus,
  LLMProviderConnection,
  LLMModelProfile,
} from "@prisma/client";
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
  providerType: LLMProviderType;
  supportsTools: boolean;
  source: "AGENT_OVERRIDE" | "WORKSPACE_DEFAULT" | "USER_DEFAULT" | "SYSTEM_ENV";
}

export class ConnectionService {
  /**
   * List connections accessible to the workspace
   */
  async listConnections(workspaceId: string, userId?: string): Promise<SafeConnectionViewModel[]> {
    const whereConditions: any[] = [{ workspaceId }];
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
          allowLocalhost: input.providerType === "OLLAMA" || input.providerType === "OPENAI_COMPATIBLE",
        })
      : null;

    if (input.isDefault) {
      await prisma.lLMProviderConnection.updateMany({
        where: { workspaceId },
        data: { isDefault: false },
      });
    }

    let connection: LLMProviderConnection;

    if (input.id) {
      // Tenant check: ensure connection belongs to this workspace
      const existing = await prisma.lLMProviderConnection.findFirst({
        where: { id: input.id, workspaceId },
      });
      if (!existing) {
        throw new Error("Connection not found or unauthorized for this workspace.");
      }

      let encryptedApiKey = existing.encryptedApiKey;
      if (input.apiKey !== undefined) {
        encryptedApiKey = input.apiKey.trim().length > 0 ? encryptApiKey(input.apiKey.trim()) : null;
      }

      connection = await prisma.lLMProviderConnection.update({
        where: { id: input.id },
        data: {
          name: input.name,
          providerType: input.providerType,
          baseUrl: normalizedBaseUrl,
          encryptedApiKey,
          isDefault: input.isDefault ?? existing.isDefault,
          priority: input.priority ?? existing.priority,
          updatedAt: new Date(),
        },
      });
    } else {
      const encryptedApiKey =
        input.apiKey && input.apiKey.trim().length > 0 ? encryptApiKey(input.apiKey.trim()) : null;

      connection = await prisma.lLMProviderConnection.create({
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
        },
      });
    }

    // Save or update model profiles if supplied
    if (input.models && input.models.length > 0) {
      for (const m of input.models) {
        const existingModel = await prisma.lLMModelProfile.findFirst({
          where: { providerConnectionId: connection.id, modelId: m.modelId },
        });

        if (existingModel) {
          await prisma.lLMModelProfile.update({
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
          await prisma.lLMModelProfile.create({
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
      await prisma.lLMModelProfile.deleteMany({
        where: { providerConnectionId: connection.id, modelId: { not: input.defaultModel } },
      });
      const existingModel = await prisma.lLMModelProfile.findFirst({
        where: { providerConnectionId: connection.id, modelId: input.defaultModel },
      });
      if (!existingModel) {
        await prisma.lLMModelProfile.create({
          data: {
            providerConnectionId: connection.id,
            modelId: input.defaultModel,
            displayName: input.defaultModel,
            supportsTools: true,
            supportsStreaming: true,
          },
        });
      }
    }

    const full = await prisma.lLMProviderConnection.findUniqueOrThrow({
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
      await prisma.lLMProviderConnection.update({
        where: { id: connectionId },
        data: {
          status: result.status,
          lastTestedAt: new Date(),
          lastSuccessfulAt: result.success ? new Date() : undefined,
          lastErrorCode: result.status !== "CONNECTED" ? result.status : null,
          lastErrorMessage: result.error || result.message || null,
        },
      });
      if (result.status === "CONNECTED") trackUsage("ai_ready");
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
        providerType: "DETERMINISTIC" as any,
        supportsTools: true,
        source: "SYSTEM_ENV",
      };
    }

    // Check workspace privacy policy if configured
    const workspace = await prisma.workspace.findUnique({
      where: { id: workspaceId },
    });
    const isLocalOnly = ((workspace as any)?.settings as any)?.aiPolicy === "LOCAL_ONLY";

    // 1. Check Agent Deployment override
    if (options?.agentDeploymentId) {
      const deployment = await prisma.agentDeployment.findFirst({
        where: { id: options.agentDeploymentId, workspaceId },
      });

      const rawConfig = (deployment as any)?.configuration;
      if (rawConfig) {
        const cfg = typeof rawConfig === "string" ? JSON.parse(rawConfig) : rawConfig;
        if (cfg.providerConnectionId) {
          const conn = await prisma.lLMProviderConnection.findFirst({
            where: { id: cfg.providerConnectionId, workspaceId },
            include: { models: true },
          });
          if (conn) {
            if (isLocalOnly && conn.providerType !== "OLLAMA") {
              throw new Error("Workspace is configured as LOCAL_ONLY. Cloud AI provider is rejected.");
            }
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
    const stored = getStoredSettings(workspaceId) || getStoredSettings();
    if (stored?.apiKey && stored.apiKey.trim().length > 0) {
      let provType: LLMProviderType = "OPENAI";
      const key = stored.apiKey.trim();
      const rawUrl = stored.baseUrl?.trim();
      const baseUrl = rawUrl && rawUrl.length > 0 ? rawUrl : undefined;

      if (stored.provider === "gemini" || key.startsWith("AIzaSy")) {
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

    // 2. Check Workspace Default Connection (excluding UNREACHABLE or INVALID)
    const wsDefault = await prisma.lLMProviderConnection.findFirst({
      where: { workspaceId, isDefault: true, status: { notIn: ["UNREACHABLE", "INVALID_KEY", "ERROR"] } },
      include: { models: true },
    });

    if (wsDefault) {
      if (isLocalOnly && wsDefault.providerType !== "OLLAMA") {
        throw new Error("Workspace is configured as LOCAL_ONLY. Cloud AI provider is rejected.");
      }
      const adapter = universalProviderRegistry.getAdapter(wsDefault.providerType);
      const apiKey = wsDefault.encryptedApiKey ? decryptApiKey(wsDefault.encryptedApiKey) : "";
      const model = wsDefault.models.find((m) => m.enabled)?.modelId || wsDefault.models[0]?.modelId || "default";
      const supportsTools = await adapter.supportsTools(model, { apiKey, baseUrl: wsDefault.baseUrl || undefined });

      return {
        adapter,
        config: { apiKey, baseUrl: wsDefault.baseUrl || undefined, defaultModel: model },
        model,
        connectionId: wsDefault.id,
        providerType: wsDefault.providerType,
        supportsTools: Boolean(supportsTools),
        source: "WORKSPACE_DEFAULT",
      };
    }

    // 3. Check any configured connection in this workspace
    const anyWsConn = await prisma.lLMProviderConnection.findFirst({
      where: { workspaceId },
      include: { models: true },
      orderBy: { priority: "desc" },
    });

    if (anyWsConn) {
      if (isLocalOnly && anyWsConn.providerType !== "OLLAMA") {
        throw new Error("Workspace is configured as LOCAL_ONLY. Cloud AI provider is rejected.");
      }
      const adapter = universalProviderRegistry.getAdapter(anyWsConn.providerType);
      const apiKey = anyWsConn.encryptedApiKey ? decryptApiKey(anyWsConn.encryptedApiKey) : "";
      const model = anyWsConn.models[0]?.modelId || "default";
      const supportsTools = await adapter.supportsTools(model, { apiKey, baseUrl: anyWsConn.baseUrl || undefined });

      return {
        adapter,
        config: { apiKey, baseUrl: anyWsConn.baseUrl || undefined, defaultModel: model },
        model,
        connectionId: anyWsConn.id,
        providerType: anyWsConn.providerType,
        supportsTools: Boolean(supportsTools),
        source: "WORKSPACE_DEFAULT",
      };
    }

    // 3b. Check user-accessible workspaces for any active connection
    if (options?.userId) {
      const userWorkspaces = await prisma.workspaceMember.findMany({
        where: { userId: options.userId },
        select: { workspaceId: true },
      });
      const wsIds = userWorkspaces.map((m: { workspaceId: string }) => m.workspaceId);
      if (wsIds.length > 0) {
        const userWsConn = await prisma.lLMProviderConnection.findFirst({
          where: { workspaceId: { in: wsIds } },
          include: { models: true },
          orderBy: [{ isDefault: "desc" }, { priority: "desc" }],
        });
        if (userWsConn) {
          const adapter = universalProviderRegistry.getAdapter(userWsConn.providerType);
          const apiKey = userWsConn.encryptedApiKey ? decryptApiKey(userWsConn.encryptedApiKey) : "";
          const model = userWsConn.models.find((m) => m.enabled)?.modelId || userWsConn.models[0]?.modelId || "default";
          const supportsTools = await adapter.supportsTools(model, { apiKey, baseUrl: userWsConn.baseUrl || undefined });

          return {
            adapter,
            config: { apiKey, baseUrl: userWsConn.baseUrl || undefined, defaultModel: model },
            model,
            connectionId: userWsConn.id,
            providerType: userWsConn.providerType,
            supportsTools: Boolean(supportsTools),
            source: "USER_DEFAULT",
          };
        }
      }
    }

    // 3c. Check ANY configured database connection with an active encrypted API key
    const anyActiveDbConn = await prisma.lLMProviderConnection.findFirst({
      where: { encryptedApiKey: { not: null } },
      include: { models: true },
      orderBy: [{ isDefault: "desc" }, { priority: "desc" }],
    });
    if (anyActiveDbConn) {
      const adapter = universalProviderRegistry.getAdapter(anyActiveDbConn.providerType);
      const apiKey = anyActiveDbConn.encryptedApiKey ? decryptApiKey(anyActiveDbConn.encryptedApiKey) : "";
      const model = anyActiveDbConn.models.find((m) => m.enabled)?.modelId || anyActiveDbConn.models[0]?.modelId || "default";
      const supportsTools = await adapter.supportsTools(model, { apiKey, baseUrl: anyActiveDbConn.baseUrl || undefined });

      return {
        adapter,
        config: { apiKey, baseUrl: anyActiveDbConn.baseUrl || undefined, defaultModel: model },
        model,
        connectionId: anyActiveDbConn.id,
        providerType: anyActiveDbConn.providerType,
        supportsTools: Boolean(supportsTools),
        source: "USER_DEFAULT",
      };
    }

    // 4. System ENV Provider Fallback (unless LOCAL_ONLY)
    if (!isLocalOnly) {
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
      providerType: "DETERMINISTIC" as any,
      supportsTools: true,
      source: "SYSTEM_ENV",
    };
  }
}

export { AI_NOT_CONFIGURED_MESSAGE, AiNotConfiguredError, isAiNotConfigured, deterministicFallbackAllowed };

export const connectionService = new ConnectionService();
