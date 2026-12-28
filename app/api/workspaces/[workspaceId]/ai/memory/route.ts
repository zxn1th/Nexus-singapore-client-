import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { memoryService } from "@/lib/ai/memory/memory.service";
import { MemoryScope, MemoryType, MemoryImportance } from "@prisma/client";
import { z } from "zod";
import { containsSecretCredential } from "@/lib/ai/crypto";

const memoryText = z.string().trim().min(1).refine((value) => !containsSecretCredential(value), {
  message: "Remove credentials and API keys before saving a memory.",
});
const memoryInput = z.object({
  content: memoryText,
  summary: memoryText.optional(),
  scope: z.enum(["USER", "WORKSPACE"]).default("WORKSPACE"),
  type: z.enum(MemoryType).default("BUSINESS_CONTEXT"),
  importance: z.enum(MemoryImportance).default("NORMAL"),
});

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
    const scope = z.enum(MemoryScope).optional().parse(searchParams.get("scope") ?? undefined);
    const limit = z.coerce.number().int().positive().max(50).parse(searchParams.get("limit") ?? 20);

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

    const body = memoryInput.parse(await readJson(request));
    const memory = await memoryService.writeMemory({
      userId: user.id,
      workspaceId: body.scope === "WORKSPACE" ? workspaceId : undefined,
      ...body,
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
    if (!id) return json({ error: "Memory record ID is required." }, 400);
    if (!(await memoryService.deleteMemory(id, user.id, workspaceId))) {
      return json({ error: "Memory not found." }, 404);
    }
    return json({ success: true, deletedId: id });
  } catch (error) {
    return failure(error);
  }
}
