import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { memoryService } from "@/lib/ai/memory/memory.service";
import type { MemoryScope, MemoryType, MemoryImportance } from "@prisma/client";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  props: { params: Promise<{ workspaceId: string }> }
) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);

    const { searchParams } = new URL(request.url);
    const query = searchParams.get("q") || undefined;
    const scope = searchParams.get("scope") as MemoryScope | undefined;
    const limit = parseInt(searchParams.get("limit") || "20", 10);

    const results = await memoryService.searchMemory({
      userId: user.id,
      workspaceId,
      query,
      scopes: scope ? [scope] : undefined,
      limit,
    });

    return json({
      memories: results.map((r) => ({
        id: r.record.id,
        content: r.record.content,
        summary: r.record.summary,
        scope: r.record.scope,
        type: r.record.type,
        importance: r.record.importance,
        confidence: r.record.confidence,
        sourceType: r.record.sourceType,
        createdAt: r.record.createdAt.toISOString(),
        updatedAt: r.record.updatedAt.toISOString(),
        score: r.relevanceScore,
      })),
    });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(
  request: Request,
  props: { params: Promise<{ workspaceId: string }> }
) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);

    const body = await readJson<{
      content: string;
      summary?: string;
      scope?: MemoryScope;
      type?: MemoryType;
      importance?: MemoryImportance;
    }>(request);

    const memory = await memoryService.writeMemory({
      userId: user.id,
      workspaceId,
      scope: body.scope || "WORKSPACE",
      type: body.type || "BUSINESS_CONTEXT",
      content: body.content,
      summary: body.summary,
      importance: body.importance || "NORMAL",
      sourceType: "USER_EXPLICIT",
    });

    return json({ memory, success: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(
  request: Request,
  props: { params: Promise<{ workspaceId: string }> }
) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);

    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id) throw new Error("Memory record ID is required.");

    await memoryService.deleteMemory(id, user.id, workspaceId);
    return json({ success: true, deletedId: id });
  } catch (error) {
    return failure(error);
  }
}
