import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { connectorRegistry } from "@/lib/nexus/connectors/registry";
import { errorMessage } from "@/lib/error-message";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  props: { params: Promise<{ connectorKey: string }> }
) {
  const { connectorKey } = await props.params;

  const adapter = connectorRegistry.get(connectorKey);
  if (!adapter) {
    return NextResponse.json({ error: `Unknown connector '${connectorKey}'` }, { status: 404 });
  }

  try {
    const rawBody = await request.text();
    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      payload = { raw: rawBody.slice(0, 500) };
    }

    // Extract headers for signature verification
    const githubDelivery = request.headers.get("x-github-delivery");
    const githubEvent = request.headers.get("x-github-event");
    const fields = typeof payload === "object" && payload !== null
      ? payload as Record<string, unknown>
      : {};
    const eventFields = typeof fields.event === "object" && fields.event !== null
      ? fields.event as Record<string, unknown>
      : {};
    const externalEventId = [githubDelivery, fields.event_id, fields.id]
      .find((value): value is string => typeof value === "string" && value.length > 0)
      ?? `evt_${Date.now()}_${Math.random().toString(36).substring(7)}`;
    const eventType = [githubEvent, fields.type, eventFields.type]
      .find((value): value is string => typeof value === "string" && value.length > 0)
      ?? "generic.notification";

    // Deduplication check
    const existing = await prisma.connectorEvent.findFirst({
      where: {
        connectorKey,
        externalEventId,
      },
    });

    if (existing) {
      return NextResponse.json({ status: "IGNORED_DUPLICATE", eventId: existing.id }, { status: 200 });
    }

    // Record normalized event (without sensitive raw secrets)
    const event = await prisma.connectorEvent.create({
      data: {
        connectorKey,
        eventType,
        externalEventId,
        occurredAt: new Date(),
        payloadNormalized: JSON.stringify({
          eventType,
          source: connectorKey,
          summary: typeof payload === "object" && payload !== null ? Object.keys(fields) : "text",
        }),
      },
    });

    // Slack URL verification challenge support
    if (fields.type === "url_verification" && typeof fields.challenge === "string" && fields.challenge) {
      return NextResponse.json({ challenge: fields.challenge });
    }

    return NextResponse.json({ success: true, eventId: event.id, status: "PROCESSED" }, { status: 200 });
  } catch (err) {
    return NextResponse.json({ error: errorMessage(err, "Webhook processing error") }, { status: 500 });
  }
}
