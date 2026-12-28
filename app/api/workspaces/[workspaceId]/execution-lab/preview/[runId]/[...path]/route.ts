import { NextRequest, NextResponse } from "next/server";
import http from "http";
import { getCurrentUser } from "@/lib/auth/server";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { executionLabService } from "@/lib/nexus/execution-lab/lab-service";
import { checkExecutionLabGate } from "../../../_guard";
import { errorMessage } from "@/lib/error-message";

export const runtime = "nodejs";

async function proxyPreviewRequest(
  req: NextRequest,
  workspaceId: string,
  runId: string,
  pathSegments: string[]
) {
  const blocked = checkExecutionLabGate();
  if (blocked) return blocked;

  try {
    const user = await getCurrentUser();
    if (!user) {
      return new NextResponse("Unauthorized preview access", { status: 401 });
    }

    await requireWorkspaceAccess(user.id, workspaceId);

    const devServer = executionLabService.getDevServer(workspaceId, runId);
    if (!devServer || (devServer.status !== "HEALTHY" && devServer.status !== "READY")) {
      return new NextResponse("Sandbox development server offline", { status: 503 });
    }

    const { search } = new URL(req.url);
    const subPath = pathSegments.join("/") + search;
    const targetPort = devServer.port;

    return new Promise<NextResponse>((resolve) => {
      const proxyReq = http.request(
        {
          hostname: "127.0.0.1",
          port: targetPort,
          path: "/" + subPath,
          method: req.method,
          headers: {
            ...Object.fromEntries(req.headers.entries()),
            host: `127.0.0.1:${targetPort}`,
          },
        },
        (proxyRes) => {
          const chunks: Buffer[] = [];
          proxyRes.on("data", (chunk: Buffer) => chunks.push(chunk));
          proxyRes.on("end", () => {
            const bodyBuffer = Buffer.concat(chunks);
            const contentType = proxyRes.headers["content-type"] || "text/plain";
            const headers = new Headers();

            headers.set("Content-Type", contentType);
            headers.set("Cache-Control", "no-cache, no-store");
            headers.set("X-Frame-Options", "SAMEORIGIN");

            if (contentType.includes("text/html")) {
              let html = bodyBuffer.toString("utf8");
              const baseTag = `<base href="/api/workspaces/${workspaceId}/execution-lab/preview/${runId}/">`;
              if (html.includes("<head>")) {
                html = html.replace("<head>", `<head>${baseTag}`);
              } else {
                html = `${baseTag}${html}`;
              }
              resolve(new NextResponse(html, { status: proxyRes.statusCode || 200, headers }));
            } else {
              resolve(new NextResponse(bodyBuffer, { status: proxyRes.statusCode || 200, headers }));
            }
          });
        }
      );

      proxyReq.on("error", (err) => {
        resolve(new NextResponse(`Proxy error: ${err.message}`, { status: 502 }));
      });

      if (req.body) {
        req.arrayBuffer().then((buf) => {
          proxyReq.write(Buffer.from(buf));
          proxyReq.end();
        });
      } else {
        proxyReq.end();
      }
    });
  } catch (err) {
    return new NextResponse(`Preview forbidden: ${errorMessage(err, "")}`, { status: 403 });
  }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ workspaceId: string; runId: string; path: string[] }> }
) {
  const { workspaceId, runId, path: pathSegments } = await context.params;
  return proxyPreviewRequest(req, workspaceId, runId, pathSegments);
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ workspaceId: string; runId: string; path: string[] }> }
) {
  const { workspaceId, runId, path: pathSegments } = await context.params;
  return proxyPreviewRequest(req, workspaceId, runId, pathSegments);
}
