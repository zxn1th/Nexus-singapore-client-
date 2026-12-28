import fs from "node:fs/promises";
import { getCurrentUser } from "@/lib/auth/server";
import { artifactPath } from "@/lib/nexus/artifact-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TEXT_TYPES: Record<string, string> = {
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

function plain(message: string, status: number) {
  return new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}

/**
 * Hands a file made by NEXUS to the signed-in person as a download. Nothing here is ever shown as a
 * page inside NEXUS: a file the AI wrote must not be able to run with the person's session.
 */
export async function GET(_request: Request, props: { params: Promise<{ name: string }> }) {
  const user = await getCurrentUser();
  if (!user) return plain("Sign in to NEXUS to open this file.", 401);

  const { name } = await props.params;
  const file = artifactPath(user.id, name);
  if (!file) return plain("That file isn't here any more.", 404);
  const ext = file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".")).toLowerCase() : "";
  const body = await fs.readFile(file.full).catch(() => null);
  if (!body) return plain("That file isn't here any more.", 404);
  return new Response(new Uint8Array(body), {
    status: 200,
    headers: {
      "Content-Type": TEXT_TYPES[ext] || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${file.name}"`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'",
      "Cache-Control": "no-store",
    },
  });
}
