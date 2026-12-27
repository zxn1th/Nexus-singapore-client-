import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { connectorService } from "@/lib/nexus/connectors/service";
import { SupplierSend } from "@/lib/nexus/product-finder/rules";
import {
  draftSupplierMessage,
  getProduct,
  queueSupplierEmail,
  sendToSystems,
  setSaved,
  writeReelBrief,
} from "@/lib/nexus/product-finder/service";
import { exportForShopee } from "@/lib/nexus/shop/export";
import { pendingActions } from "@/lib/nexus/connectors/pending-actions";
import { draftSupplierOrder, saveEnquiryForDailyRun, sendEnquiryAutomatically, sendOrderForApproval } from "@/lib/nexus/product-finder/automation";

export const runtime = "nodejs";

type Props = { params: Promise<{ workspaceId: string; productId: string }> };

/** One product: score breakdown, verdict, prices with sources, suppliers, angles and hooks. */
export async function GET(_request: Request, props: Props) {
  try {
    const user = await apiUser();
    const { workspaceId, productId } = await props.params;
    return json(await getProduct(user, workspaceId, productId));
  } catch (error) {
    return failure(error);
  }
}

const Post = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), saved: z.boolean() }),
  z.object({ action: z.literal("draftSupplier") }),
  z.object({ action: z.literal("sendSupplier"), message: SupplierSend }),
  z.object({ action: z.literal("sendToSystems") }),
  z.object({ action: z.literal("makeVideos") }),
  z.object({ action: z.literal("exportShopee") }),
  z.object({ action: z.literal("sendEnquiryNow"), message: SupplierSend }),
  z.object({ action: z.literal("saveEnquiry"), message: SupplierSend }),
  z.object({ action: z.literal("draftOrder"), supplierIndex: z.number().int().min(0).max(50), quantity: z.number().int().min(1).max(100000) }),
  z.object({ action: z.literal("sendOrder"), orderId: z.string().min(1).max(40), to: z.string().trim().email().max(254) }),
]);

/**
 * Save, draft the supplier message, "Send for approval" (queued in Approvals as a Gmail send; it is
 * only sent when the Owner presses Approve), "Send to Business Systems" and "Make videos" (a brief
 * for Ravi; no video is made here).
 */
export async function POST(request: Request, props: Props) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId, productId } = await props.params;
    const body = Post.parse(await readJson(request));
    switch (body.action) {
      case "save":
        return json(await setSaved(user, workspaceId, productId, body.saved));
      case "draftSupplier":
        return json(await draftSupplierMessage(user, workspaceId, productId));
      case "sendSupplier":
        return json(await queueSupplierEmail(user, workspaceId, productId, body.message, { executeTool: (call) => connectorService.executeTool(call) }));
      case "sendToSystems":
        return json(await sendToSystems(user, workspaceId, productId));
      case "makeVideos":
        return json(await writeReelBrief(user, workspaceId, productId));
      case "sendEnquiryNow":
        // Owner's auto-send setting: enquiries only, max 10 a day, logged. Orders never take this path.
        return json(
          await sendEnquiryAutomatically(user, workspaceId, productId, body.message, {
            executeTool: (call) => connectorService.executeTool(call),
            approve: (p) => pendingActions.approveAndExecute(p),
          })
        );
      case "saveEnquiry":
        return json(await saveEnquiryForDailyRun(user, workspaceId, productId, body.message));
      case "draftOrder":
        return json(await draftSupplierOrder(user, workspaceId, productId, { supplierIndex: body.supplierIndex, quantity: body.quantity }));
      case "sendOrder":
        // Always to Approvals. NEXUS never pays.
        return json(await sendOrderForApproval(user, workspaceId, body.orderId, body.to, { executeTool: (call) => connectorService.executeTool(call) }));
      case "exportShopee":
        // A file for the Owner to upload himself. NEXUS never uploads.
        return json(await exportForShopee(user, workspaceId, [productId]));
    }
  } catch (error) {
    return failure(error);
  }
}
