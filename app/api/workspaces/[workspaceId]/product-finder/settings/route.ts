import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { getFinderSettings, stopAllAutomation, updateFinderSettings } from "@/lib/nexus/product-finder/automation";

export const runtime = "nodejs";

type Props = { params: Promise<{ workspaceId: string }> };

/** Product Finder automation settings (Owner only): auto-send enquiries, the daily run, the kill switch. */
export async function GET(_request: Request, props: Props) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    return json(await getFinderSettings(user, workspaceId));
  } catch (error) {
    return failure(error);
  }
}

export async function PATCH(request: Request, props: Props) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    return json(await updateFinderSettings(user, workspaceId, await readJson(request)));
  } catch (error) {
    return failure(error);
  }
}

const Post = z.object({ action: z.literal("stopAll") });

/** The kill switch: "Stop all automatic actions". */
export async function POST(request: Request, props: Props) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    Post.parse(await readJson(request));
    return json(await stopAllAutomation(user, workspaceId));
  } catch (error) {
    return failure(error);
  }
}
