import {
  handle,
  bounded,
  uploadSession,
  limit,
} from "@/lib/nexus/immigration/http";
import { checkSession, upload } from "@/lib/nexus/immigration/intake";
import { ensure } from "@/lib/nexus/immigration/policy";
import { MAX_EVIDENCE_BYTES } from "@/lib/nexus/immigration/evidence";
import { prisma } from "@/lib/prisma";
export const runtime = "nodejs";
export const POST = (req: Request) =>
  handle(req, async () => {
    limit("uploads", 120);
    const session = await uploadSession();
    const { g, items } = await checkSession(prisma, session);
    limit("upload-" + g.id, 24);
    const itemId = new URL(req.url).searchParams.get("itemId") || "";
    ensure(itemId === "auto" ? items.length > 0 : items.some((i) => i.id === itemId));
    const filename = decodeURIComponent(req.headers.get("x-file-name") || "");
    return upload(
      session,
      itemId,
      req.headers.get("idempotency-key") || "",
      await bounded(req, MAX_EVIDENCE_BYTES),
      filename,
      req.headers.get("content-type") || "",
      req.headers.get("x-restore-token") || undefined,
    );
  });
