import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { requireActiveSubscription, SubscriptionAccessError } from "@/lib/auth/subscription";
import { executeNexusCommand } from "@/lib/nexus/orchestration/service";
import { checkCommandRateLimit } from "@/lib/nexus/rate-limit";
import { NexusLifecycleEvent } from "@/lib/nexus/events/types";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    // 1. Authenticate user from session (Section 32)
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // 1.5 Enforce active subscription
    await requireActiveSubscription(user.id);

    // 2. Rate limit protection (Section 66)
    const rateCheck = checkCommandRateLimit(user.id);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: "Please wait a moment before sending another command." },
        { status: 429 }
      );
    }

    // 3. Parse and validate input payload
    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const { conversationId, workspaceId, contextType, message } = body;

    if (!message || typeof message !== "string" || !message.trim()) {
      return NextResponse.json({ error: "Message cannot be empty" }, { status: 400 });
    }

    if (message.length > 2000) {
      return NextResponse.json({ error: "Message exceeds 2000 character limit" }, { status: 400 });
    }

    if (contextType !== "GLOBAL" && contextType !== "WORKSPACE") {
      return NextResponse.json({ error: "Invalid contextType. Must be GLOBAL or WORKSPACE" }, { status: 400 });
    }

    if (contextType === "WORKSPACE" && (!workspaceId || typeof workspaceId !== "string")) {
      return NextResponse.json({ error: "workspaceId is required for WORKSPACE context" }, { status: 400 });
    }

    const wantsStream =
      req.headers.get("accept")?.includes("text/event-stream") ||
      req.nextUrl.searchParams.get("stream") === "true";

    if (wantsStream) {
      // Streaming SSE response (Sections 34 & 35)
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          const sendEvent = (event: NexusLifecycleEvent) => {
            const data = `data: ${JSON.stringify(event)}\n\n`;
            controller.enqueue(encoder.encode(data));
          };

          try {
            const result = await executeNexusCommand({
              userId: user.id,
              workspaceId,
              contextType,
              command: message.trim(),
              conversationId,
              onEvent: sendEvent,
            });

            // Send final result event
            const finalEvent = `data: ${JSON.stringify({ type: "command.result", result })}\n\n`;
            controller.enqueue(encoder.encode(finalEvent));
            controller.close();
          } catch (execError: any) {
            const errorEvent = `data: ${JSON.stringify({
              type: "command.failed",
              error: execError.message || "Execution error",
            })}\n\n`;
            controller.enqueue(encoder.encode(errorEvent));
            controller.close();
          }
        },
      });

      return new Response(stream, {
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        },
      });
    }

    // Standard JSON response
    const result = await executeNexusCommand({
      userId: user.id,
      workspaceId,
      contextType,
      command: message.trim(),
      conversationId,
    });

    return NextResponse.json(result);
  } catch (error: any) {
    if (error instanceof SubscriptionAccessError) {
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
          reason: error.reason,
          subscriptionStatus: error.subscriptionStatus,
          accessStatus: error.accessStatus,
        },
        { status: error.status }
      );
    }
    console.error("[NEXUS Command API] Error:", error);
    const statusCode = error.statusCode || error.status || 500;
    return NextResponse.json(
      { error: error.message || "Internal server error" },
      { status: statusCode }
    );
  }
}
