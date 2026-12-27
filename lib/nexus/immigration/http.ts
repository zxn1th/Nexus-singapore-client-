import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { ZodError } from "zod";
import { apiUser } from "../../auth/http";
import { AuthFailure } from "../../auth/server";
import { SubscriptionAccessError } from "../../auth/subscription";
import { WorkspaceAccessError } from "../../workspaces/authorization";
import { checkWindowRateLimit } from "../rate-limit";
import {
  CaseError,
  caseOrigin,
  ensure,
  pilotOn,
  workspaceActor,
} from "./policy";

export const intakeCookie = "nexus_intake";
export async function uploadSession() {
  return (await cookies()).get(intakeCookie)?.value || "";
}
export type Params<T = object> = {
  params: Promise<{ workspaceId: string } & T>;
};
export async function staff(workspaceId: string, setup = false) {
  const user = await apiUser();
  return workspaceActor(user.id, workspaceId, setup);
}
export function limit(key: string, n: number) {
  ensure(
    checkWindowRateLimit("cases-" + key, n, 60000).allowed,
    "Too many requests. Try again in a minute.",
    429,
  );
}
export async function bounded(req: Request, max = 32000) {
  const tooLarge = "Request exceeds the size limit.";
  ensure(Number(req.headers.get("content-length") || 0) <= max, tooLarge, 413);
  ensure(req.body, "Supply a request body.", 400);
  const reader = req.body.getReader();
  const parts = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new CaseError(tooLarge, 413);
    }
    parts.push(value);
  }
  return Buffer.concat(parts);
}
export async function body(req: Request): Promise<unknown> {
  ensure(
    req.headers.get("content-type")?.startsWith("application/json"),
    "Expected JSON.",
    415,
  );
  return JSON.parse((await bounded(req)).toString());
}
export function attachment(bytes: Buffer, mime: string, filename: string) {
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": mime,
      "Content-Disposition": 'attachment; filename="' + filename + '"',
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
export const suffix = (mime: string) =>
  mime === "application/pdf" ? ".pdf" : mime === "image/jpeg" ? ".jpg" : ".png";
export async function handle(
  req: Request,
  fn: () => Promise<unknown>,
  provider = false,
) {
  let response;
  try {
    ensure(pilotOn());
    const trusted = caseOrigin();
    ensure(
      req.headers.get("host") === new URL(trusted).host,
      "Invalid request host.",
      403,
    );
    if (req.method === "POST" && !provider)
      ensure(
        req.headers.get("origin") === trusted &&
          req.headers.get("sec-fetch-site") !== "cross-site",
        "Check your browser origin.",
        403,
      );
    const result = await fn();
    response = result instanceof Response ? result : NextResponse.json(result);
  } catch (e) {
    let failure = new CaseError("Service unavailable. Try again.", 503);
    if (e instanceof CaseError) failure = e;
    else if (e instanceof AuthFailure)
      failure = new CaseError("Sign in again.", 401);
    else if (
      e instanceof WorkspaceAccessError ||
      e instanceof SubscriptionAccessError
    )
      failure = new CaseError();
    else if (
      e instanceof ZodError ||
      e instanceof SyntaxError ||
      e instanceof URIError
    )
      failure = new CaseError("Check the required fields and try again.", 400);
    else if ((e as { code?: string })?.code === "P2002")
      failure = new CaseError(
        "Duplicate reference or request. Refresh before retrying.",
        409,
      );
    response = NextResponse.json(
      { error: failure.message },
      { status: failure.status },
    );
  }
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}
