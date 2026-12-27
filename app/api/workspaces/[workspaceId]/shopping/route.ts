import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { addItems, clearList, fairPriceUrl, listItems, removeItemById, setItemDone } from "@/lib/nexus/groceries/list";

export const runtime = "nodejs";

const Body = z.union([
  z.object({ add: z.object({ name: z.string().min(1).max(80), quantity: z.string().max(30).optional() }) }),
  z.object({ tick: z.object({ id: z.string().min(1).max(64), done: z.boolean() }) }),
  z.object({ remove: z.string().min(1).max(64) }),
  z.object({ clearDone: z.literal(true) }),
]);

function view(items: Awaited<ReturnType<typeof listItems>>) {
  return { items: items.map((i) => ({ ...i, fairPrice: fairPriceUrl(i.name) })) };
}

/** The shopping list: things to buy first, then ticked-off ones. */
export async function GET(_request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);
    return json(view(await listItems(workspaceId)));
  } catch (error) {
    return failure(error);
  }
}

/** Add an item, tick one on/off, remove one, or clear the ticked-off ones. */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);
    const body = Body.parse(await readJson(request));
    if ("add" in body) {
      const res = await addItems(workspaceId, user.id, [body.add]);
      if (res.skipped.length) return json({ error: "The list is full. Tick off or remove a few things first.", ...view(res.items) }, 400);
      return json(view(res.items));
    }
    if ("tick" in body) return json(view(await setItemDone(workspaceId, body.tick.id, body.tick.done)));
    if ("remove" in body) return json(view(await removeItemById(workspaceId, body.remove)));
    return json(view((await clearList(workspaceId, false)).items));
  } catch (error) {
    return failure(error);
  }
}
