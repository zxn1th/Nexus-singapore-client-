import { prisma } from "../../prisma";
import type {
  MemoryScope,
  MemoryType,
  MemorySourceType,
  MemoryImportance,
  MemoryRecord,
} from "@prisma/client";
import { containsSecretCredential } from "../crypto";

export interface WriteMemoryInput {
  userId: string;
  workspaceId?: string;
  agentDeploymentId?: string;
  conversationId?: string;
  scope: MemoryScope;
  type: MemoryType;
  content: string;
  summary?: string;
  importance?: MemoryImportance;
  confidence?: number;
  sourceType?: MemorySourceType;
  sourceId?: string;
  expiresAt?: Date;
}

export interface SearchMemoryQuery {
  userId: string;
  workspaceId?: string;
  agentDeploymentId?: string;
  conversationId?: string;
  scopes?: MemoryScope[];
  types?: MemoryType[];
  query?: string;
  limit?: number;
}

export interface ScoredMemoryResult {
  record: MemoryRecord;
  relevanceScore: number;
}

export class MemoryService {
  /**
   * Save a memory record with scope validation, secret filtering, and deduplication
   */
  async writeMemory(input: WriteMemoryInput): Promise<MemoryRecord> {
    const trimmedContent = input.content.trim();
    if (trimmedContent.length === 0) {
      throw new Error("Memory content cannot be empty.");
    }

    // Security: Filter out credentials and API keys
    if (containsSecretCredential(trimmedContent)) {
      throw new Error("Security Alert: Memory cannot store credentials, API keys, or secrets.");
    }

    // Tenant safety: WORKSPACE scope requires workspaceId
    if (input.scope === "WORKSPACE" && !input.workspaceId) {
      throw new Error("Workspace-scoped memory requires a valid workspaceId.");
    }

    // Deduplication check: check if a very similar memory already exists in this scope
    const existing = await prisma.memoryRecord.findFirst({
      where: {
        ownerUserId: input.userId,
        workspaceId: input.workspaceId || null,
        scope: input.scope,
        type: input.type,
        archivedAt: null,
        content: trimmedContent,
      },
    });

    if (existing) {
      // Update existing record
      return prisma.memoryRecord.update({
        where: { id: existing.id },
        data: {
          summary: input.summary || existing.summary,
          importance: input.importance || existing.importance,
          confidence: input.confidence ?? existing.confidence,
          updatedAt: new Date(),
          lastAccessedAt: new Date(),
        },
      });
    }

    return prisma.memoryRecord.create({
      data: {
        ownerUserId: input.userId,
        workspaceId: input.workspaceId || null,
        agentDeploymentId: input.agentDeploymentId || null,
        conversationId: input.conversationId || null,
        scope: input.scope,
        type: input.type,
        content: trimmedContent,
        summary: input.summary,
        importance: input.importance || "NORMAL",
        confidence: input.confidence ?? 1.0,
        sourceType: input.sourceType || "USER_EXPLICIT",
        sourceId: input.sourceId,
        expiresAt: input.expiresAt,
      },
    });
  }

  /**
   * Search memory with strict workspace isolation and deterministic relevance scoring
   */
  async searchMemory(params: SearchMemoryQuery): Promise<ScoredMemoryResult[]> {
    const limit = Math.min(params.limit || 10, 50);

    // Build tenancy filter:
    // When inside a workspace, we allow WORKSPACE scope for this specific workspace,
    // plus USER scope belonging to this user (for personal style preferences),
    // and CONVERSATION/AGENT scope if matching.
    // CRITICAL: We NEVER match records with a different workspaceId.
    const whereOr: any[] = [];

    if (params.workspaceId) {
      whereOr.push({
        workspaceId: params.workspaceId,
        scope: { in: ["WORKSPACE", "AGENT", "CONVERSATION"] },
      });
    }

    // User scope (workspaceId is null or empty)
    whereOr.push({
      ownerUserId: params.userId,
      workspaceId: null,
      scope: "USER",
    });

    const records = await prisma.memoryRecord.findMany({
      where: {
        OR: whereOr,
        archivedAt: null,
        AND: [
          // Exclude expired memories
          {
            OR: [
              { expiresAt: null },
              { expiresAt: { gt: new Date() } },
            ],
          },
          ...(params.scopes ? [{ scope: { in: params.scopes } }] : []),
          ...(params.types ? [{ type: { in: params.types } }] : []),
          ...(params.conversationId ? [{ conversationId: params.conversationId }] : []),
        ],
      },
      orderBy: [{ importance: "desc" }, { updatedAt: "desc" }],
      take: 100, // Pre-fetch candidate window for ranking
    });

    if (!params.query || params.query.trim().length === 0) {
      return records.slice(0, limit).map((r) => ({
        record: r,
        relevanceScore: this.getImportanceWeight(r.importance),
      }));
    }

    // Deterministic keyword and token matching
    const queryTokens = this.tokenize(params.query);
    const scored: ScoredMemoryResult[] = [];

    for (const record of records) {
      const contentTokens = this.tokenize(record.content);
      const summaryTokens = record.summary ? this.tokenize(record.summary) : [];
      const combinedTokens = new Set([...contentTokens, ...summaryTokens]);

      let matchCount = 0;
      for (const qt of queryTokens) {
        if (combinedTokens.has(qt)) {
          matchCount++;
        } else {
          // Substring partial match check
          for (const ct of combinedTokens) {
            if (ct.includes(qt) || qt.includes(ct)) {
              matchCount += 0.5;
              break;
            }
          }
        }
      }

      if (matchCount > 0 || queryTokens.length === 0) {
        const tokenScore = queryTokens.length > 0 ? matchCount / queryTokens.length : 0.5;
        const importanceBonus = this.getImportanceWeight(record.importance);
        const finalScore = Number((tokenScore * 0.7 + importanceBonus * 0.3).toFixed(3));

        scored.push({
          record,
          relevanceScore: finalScore,
        });
      }
    }

    scored.sort((a, b) => b.relevanceScore - a.relevanceScore);
    const results = scored.slice(0, limit);

    // Update lastAccessedAt on retrieved records
    if (results.length > 0) {
      const ids = results.map((r) => r.record.id);
      prisma.memoryRecord
        .updateMany({
          where: { id: { in: ids } },
          data: { lastAccessedAt: new Date() },
        })
        .catch(() => {});
    }

    return results;
  }

  /**
   * Archive / soft-delete a memory record safely
   */
  async archiveMemory(id: string, userId: string, workspaceId?: string): Promise<boolean> {
    const existing = await prisma.memoryRecord.findUnique({ where: { id } });
    if (!existing) return false;

    // Security check: User must own the record or it must belong to their workspace
    if (existing.ownerUserId !== userId && existing.workspaceId !== workspaceId) {
      throw new Error("Unauthorized to archive this memory record.");
    }

    await prisma.memoryRecord.update({
      where: { id },
      data: { archivedAt: new Date() },
    });
    return true;
  }

  /**
   * Delete a memory record permanently
   */
  async deleteMemory(id: string, userId: string, workspaceId?: string): Promise<boolean> {
    const existing = await prisma.memoryRecord.findUnique({ where: { id } });
    if (!existing) return false;

    if (existing.ownerUserId !== userId && existing.workspaceId !== workspaceId) {
      throw new Error("Unauthorized to delete this memory record.");
    }

    await prisma.memoryRecord.delete({ where: { id } });
    return true;
  }

  /**
   * Build memory context for agent prompts with a token budget
   */
  async buildMemoryContext(params: {
    userId: string;
    workspaceId: string;
    query?: string;
    maxTokens?: number;
  }): Promise<string> {
    const maxTokens = params.maxTokens || 1000;
    const memories = await this.searchMemory({
      userId: params.userId,
      workspaceId: params.workspaceId,
      query: params.query,
      limit: 8,
    });

    if (memories.length === 0) return "";

    const lines: string[] = ["## Retrieved Workspace & User Memories:"];
    let estimatedTokens = 15;

    for (const { record } of memories) {
      const line = `- [${record.scope}:${record.type}] ${record.content}`;
      const lineTokens = Math.ceil(line.length / 4);
      if (estimatedTokens + lineTokens > maxTokens) break;
      lines.push(line);
      estimatedTokens += lineTokens;
    }

    return lines.length > 1 ? lines.join("\n") : "";
  }

  private tokenize(text: string): string[] {
    return text
      .toLowerCase()
      .replace(/[^\w\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 1);
  }

  private getImportanceWeight(importance: MemoryImportance): number {
    switch (importance) {
      case "CRITICAL":
        return 1.0;
      case "HIGH":
        return 0.8;
      case "NORMAL":
        return 0.5;
      case "LOW":
        return 0.2;
      default:
        return 0.5;
    }
  }
}

export const memoryService = new MemoryService();
