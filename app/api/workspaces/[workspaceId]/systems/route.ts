import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { getSystemsPage, setBriefOn, applyStandardVersion } from "@/lib/nexus/systems/service";
import { SetupAnswers } from "@/lib/nexus/systems/rules";

export const runtime = "nodejs";

/** The Business Systems page: the 8 parts, their numbers and this week's ticks. Any member. */
export async function GET(_request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    return json(await getSystemsPage(user.id, workspaceId));
  } catch (error) {
    return failure(error);
  }
}

const Post = z.object({ action: z.literal("standard"), answers: SetupAnswers.optional() });

/** "Use the standard version": all 8 parts from the built-in text. Owner or admin. */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    const body = Post.parse(await readJson(request));
    await applyStandardVersion(user.id, workspaceId, body.answers);
    return json(await getSystemsPage(user.id, workspaceId));
  } catch (error) {
    return failure(error);
  }
}

const Patch = z.object({ briefOn: z.boolean() });

/** "Put this checklist in my Monday brief". Owner or admin. */
export async function PATCH(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    const body = Patch.parse(await readJson(request));
    return json({ briefOn: await setBriefOn(user.id, workspaceId, body.briefOn) });
  } catch (error) {
    return failure(error);
  }
}
