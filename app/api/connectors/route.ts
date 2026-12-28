import { apiUserWithSubscription, failure, json } from "@/lib/auth/http";
import { prisma } from "@/lib/prisma";
import { connectorRegistry } from "@/lib/nexus/connectors/registry";
import { connectorAvailable } from "@/lib/nexus/product-profile";

export const runtime = "nodejs";

export async function GET() {
  try {
    await apiUserWithSubscription();

    // Ensure database definitions are seeded
    await connectorRegistry.ensureDefinitions();

    const definitions = await prisma.connectorDefinition.findMany({
      orderBy: [{ status: "asc" }, { name: "asc" }],
    });

    return json({
      definitions: definitions.filter((d) => connectorAvailable(d.key)).map((d) => {
        const adapter = connectorRegistry.get(d.key);
        const tools = adapter ? adapter.listTools() : [];
        return {
          ...d,
          // Catalogue cards with no adapter behind them cannot do anything yet.
          status: adapter ? d.status : "COMING_SOON",
          toolsCount: tools.length,
          tools: tools.map((t) => ({
            key: t.key,
            name: t.name,
            description: t.description,
            actionClass: t.actionClass,
            riskLevel: t.riskLevel,
            requiredScopes: t.requiredScopes,
          })),
        };
      }),
    });
  } catch (error) {
    return failure(error);
  }
}
