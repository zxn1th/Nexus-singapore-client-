import type { NextRequest } from "next/server";
import { apiUserWithSubscription, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { WorkspaceAccessError } from "@/lib/workspaces/authorization";
import { executeNexusCommand } from "@/lib/nexus/orchestration/service";
import { checkCommandRateLimit } from "@/lib/nexus/rate-limit";
import { z } from "zod";

export const runtime = "nodejs";

const commandInput = z.object({
  conversationId: z.string().trim().min(1).max(200).nullish(),
  workspaceId: z.string().trim().min(1).max(200).nullish(),
  contextType: z.enum(["GLOBAL", "WORKSPACE"]),
  message: z.string().trim().min(1, "Message cannot be empty").max(2000, "Message exceeds 2000 character limit"),
});

export async function POST(req: NextRequest) {
  try {
    assertOrigin(req);
    const user = await apiUserWithSubscription();
    const { workspaceId, conversationId, contextType, message } = commandInput.parse(await readJson(req));
    if (contextType === "WORKSPACE" && !workspaceId) {
      return json({ error: "workspaceId is required for WORKSPACE context" }, 400);
    }
    if (contextType === "GLOBAL" && workspaceId) {
      return json({ error: "Use workspace context to select a workspace." }, 400);
    }
    if (!checkCommandRateLimit(user.id).allowed) {
      return json({ error: "Please wait a moment before sending another command." }, 429);
    }
    const command = {
      userId: user.id,
      workspaceId: workspaceId ?? undefined,
      contextType,
      command: message,
      signal: req.signal,
      conversationId: conversationId ?? undefined,
    };

    const wantsStream = req.headers.get("accept")?.includes("text/event-stream") ||
      req.nextUrl.searchParams.get("stream") === "true";
    if (!wantsStream) return json(await executeNexusCommand(command));

    // A disconnect and a downstream reader cancellation can arrive independently.
    const readerAbort = new AbortController();
    const signal = AbortSignal.any([req.signal, readerAbort.signal]);
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      cancel() { readerAbort.abort(); },
      async start(controller) {
        const send = (event: unknown) => {
          if (signal.aborted) return;
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        };
        try {
          const result = await executeNexusCommand({ ...command, signal, onEvent: send });
          send({ type: "command.result", result });
        } catch (error) {
          send({
            type: "command.failed",
            error: error instanceof WorkspaceAccessError ? error.message : "NEXUS could not complete this command. Please try again.",
          });
        } finally {
          if (!readerAbort.signal.aborted) controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
