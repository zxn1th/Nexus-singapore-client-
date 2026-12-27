import { prisma } from "../../prisma";

/** Instagram usernames (without @) connected in a workspace. */
export async function connectedInstagramAccounts(workspaceId: string): Promise<string[]> {
  const connections = await prisma.connectorConnection.findMany({
    where: { workspaceId, status: "CONNECTED", connectorDefinition: { key: "instagram" } },
    select: { accountIdentifier: true },
  });
  const names = connections.flatMap((c) =>
    (c.accountIdentifier || "").split(",").map((a) => a.trim().replace(/^@/, "").toLowerCase())
  );
  return Array.from(new Set(names.filter(Boolean)));
}
