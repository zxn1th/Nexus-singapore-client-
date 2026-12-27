import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { connectorRegistry } from "@/lib/nexus/connectors/registry";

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
    let payload: any = {};
    try {
      payload = JSON.parse(rawBody);
    } catch {
      payload = { raw: rawBody.slice(0, 500) };
    }

    // Extract headers for signature verification
    const githubDelivery = request.headers.get("x-github-delivery");
    const githubEvent = request.headers.get("x-github-event");
    const slackEventId = payload?.event_id;

    const externalEventId =
      githubDelivery ||
      slackEventId ||
      payload?.id ||
      `evt_${Date.now()}_${Math.random().toString(36).substring(7)}`;

    const eventType =
      githubEvent ||
      payload?.type ||
      payload?.event?.type ||
      "generic.notification";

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
          summary: typeof payload === "object" ? Object.keys(payload) : "text",
        }),
      },
    });

    // Slack URL verification challenge support
    if (payload.type === "url_verification" && payload.challenge) {
      return NextResponse.json({ challenge: payload.challenge });
    }

    return NextResponse.json({ success: true, eventId: event.id, status: "PROCESSED" }, { status: 200 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Webhook processing error" }, { status: 500 });
  }
}
