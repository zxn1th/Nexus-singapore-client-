import path from "node:path";
import { NextResponse } from "next/server";
import { POST as login } from "../auth/login/route";
import { prisma } from "@/lib/prisma";
import {
  ensure,
  caseOrigin,
  localMode,
  caseRoot,
} from "@/lib/nexus/immigration/policy";
import { handle } from "@/lib/nexus/immigration/http";
export const runtime = "nodejs";
export const POST = (req: Request) =>
  handle(req, async () => {
    ensure(
      localMode() &&
        process.env.NEXUS_CASE_DEMO === "1" &&
        process.env.NEXUS_DESKTOP !== "1" &&
        process.env.NEXUS_CASE_DEMO_PASSWORD,
    );
    ensure(
      process.env.DATABASE_URL ===
        "file:" + path.join(path.dirname(caseRoot()), "synthetic.db"),
    );
    const account = await prisma.user.findUnique({
      where: { id: "demo-consultant" },
    });
    ensure(
      account?.username === "demo-consultant" &&
        account.email === "consultant@example.test" &&
        !account.isAdmin,
    );
    const response = await login(
      new Request(caseOrigin() + "/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json", origin: caseOrigin() },
        body: JSON.stringify({
          identifier: account.username,
          password: process.env.NEXUS_CASE_DEMO_PASSWORD,
        }),
      }),
    );
    ensure(response.ok, "Synthetic sign-in failed.", 503);
    const redirect = NextResponse.redirect(
      caseOrigin() + "/app/w/demo-consultancy/immigration",
      303,
    );
    for (const cookie of response.headers.getSetCookie())
      redirect.headers.append("set-cookie", cookie);
    return redirect;
  });
