import type { z } from "zod";
import type { LLMProviderType, LLMConnectionStatus } from "@prisma/client";

export type { LLMProviderType, LLMConnectionStatus };

export type ModelRole = "system" | "user" | "assistant" | "tool";

export interface NexusToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  /** The first Gemini call carries the entire signed model turn for replay. */
  geminiParts?: Array<Record<string, unknown>>;
  geminiCallId?: string;
}

export interface NexusToolResult {
  toolCallId: string;
  toolName: string;
  success: boolean;
  data?: unknown;
  error?: {
    code: string;
    message: string;
  };
}

export interface ModelImage {
  mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
  /** Base64 of the image bytes. */
  data: string;
}

export interface ModelMessage {
  role: ModelRole;
  content: string;
  /** Photos for a user message. Only adapters that say so read them (Anthropic today); others ignore them. */
  images?: ModelImage[];
  toolCalls?: NexusToolCall[];
  toolCallId?: string;
  name?: string;
}

export interface NexusToolDefinition {
  name: string;
  description: string;
  parameters: z.core.JSONSchema.ObjectSchema;
}

export interface ModelUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface GenerateOptions {
  model?: string;
  temperature?: number;
  maxTokens?: number;
  responseFormat?: "text" | "json";
  timeoutMs?: number;
  tools?: NexusToolDefinition[];
  toolChoice?: "auto" | "none" | "required";
  signal?: AbortSignal;
}

export interface GenerateResult {
  text: string;
  toolCalls?: NexusToolCall[];
  usage?: ModelUsage;
  finishReason?: string;
  model: string;
  provider?: string;
}

export interface GenerateStructuredOptions<T> extends GenerateOptions {
  schema: z.ZodType<T>;
  schemaName?: string;
  schemaDescription?: string;
}

export interface GenerateStructuredResult<T> {
  data: T;
  rawText: string;
  usage?: ModelUsage;
  model: string;
}

export interface StreamChunk {
  text: string;
  toolCall?: NexusToolCall;
  isComplete: boolean;
  usage?: ModelUsage;
}

export interface ModelDescriptor {
  id: string;
  displayName?: string;
  contextWindow?: number;
  supportsTools?: boolean;
  supportsStreaming?: boolean;
  description?: string;
  pricing?: {
    prompt?: string;
    completion?: string;
  };
}

export interface ConnectionTestResult {
  success: boolean;
  latencyMs: number;
  status: LLMConnectionStatus;
  model: string;
  message?: string;
  error?: string;
  credentialsVerified?: boolean;
  generationVerified?: boolean;
  toolCallingVerified?: boolean;
}

/**
 * Universal Provider Adapter Interface
 * All vendor-specific communication is normalized behind this interface.
 */
export interface UniversalLLMAdapter {
  type: LLMProviderType;
  name: string;

  testConnection(config: AdapterConfig): Promise<ConnectionTestResult>;
  listModels(config: AdapterConfig): Promise<ModelDescriptor[]>;
  generate(messages: ModelMessage[], options: GenerateOptions, config: AdapterConfig): Promise<GenerateResult>;
  stream?(
    messages: ModelMessage[],
    options: GenerateOptions,
    config: AdapterConfig,
    onChunk: (chunk: StreamChunk) => void
  ): Promise<GenerateResult>;

  supportsTools(model: string, config: AdapterConfig): boolean | Promise<boolean>;
  supportsStreaming(model: string, config: AdapterConfig): boolean | Promise<boolean>;
}

export interface AdapterConfig {
  apiKey?: string;
  baseUrl?: string;
  defaultModel?: string;
  timeoutMs?: number;
  customHeaders?: Record<string, string>;
}

/**
 * Legacy compatible interface for backwards compatibility
 */
export interface AIProvider {
  name: string;
  generate(messages: ModelMessage[], options?: GenerateOptions): Promise<GenerateResult>;
  generateStructured<T>(messages: ModelMessage[], options: GenerateStructuredOptions<T>): Promise<GenerateStructuredResult<T>>;
  stream?(messages: ModelMessage[], options?: GenerateOptions, onChunk?: (chunk: StreamChunk) => void): Promise<GenerateResult>;
}
