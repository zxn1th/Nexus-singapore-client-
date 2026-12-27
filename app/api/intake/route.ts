import { NextResponse } from "next/server";
import { z } from "zod";
import {
  handle,
  body,
  intakeCookie,
  uploadSession,
  limit,
} from "@/lib/nexus/immigration/http";
import { session } from "@/lib/nexus/immigration/intake";
import { localMode } from "@/lib/nexus/immigration/policy";
export const runtime = "nodejs";
export const POST = (req: Request) =>
  handle(req, async () => {
    limit("exchange", 100);
    const { token } = z
      .object({ token: z.string().optional() })
      .strict()
      .parse(await body(req));
    const { data, sessionId } = await session(token, await uploadSession());
    const res = NextResponse.json(data);
    res.cookies.set(intakeCookie, sessionId, {
      path: "/api/intake",
      httpOnly: true,
      sameSite: "strict",
      secure: !localMode(),
      expires: new Date(data.expiresAt),
    });
    return res;
  });
