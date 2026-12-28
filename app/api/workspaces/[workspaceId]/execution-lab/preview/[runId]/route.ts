import { NextRequest, NextResponse } from "next/server";
import http from "http";
import { getCurrentUser } from "@/lib/auth/server";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { executionLabService } from "@/lib/nexus/execution-lab/lab-service";
import { checkExecutionLabGate } from "../../_guard";
import { errorMessage } from "@/lib/error-message";

export const runtime = "nodejs";

async function proxyPreviewRequest(
  req: NextRequest,
  workspaceId: string,
  runId: string,
  subPath: string = ""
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
      return new NextResponse(
        `<html><body style="background:#0a0e18;color:#00E5FF;font-family:sans-serif;padding:30px;text-align:center;">
          <h2>NEXUS Sandbox Preview Offline</h2>
          <p style="color:#aaa;font-size:13px;">No active development server is running for this task.</p>
        </body></html>`,
        {
          status: 503,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }
      );
    }

    const { search } = new URL(req.url);
    const targetPath = "/" + subPath + search;
    const targetPort = devServer.port;

    return new Promise<NextResponse>((resolve) => {
      const proxyReq = http.request(
        {
          hostname: "127.0.0.1",
          port: targetPort,
          path: targetPath,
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

            // If HTML, inject base tag so relative links resolve via proxy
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
        resolve(
          new NextResponse(`Sandbox preview proxy error: ${err.message}`, {
            status: 502,
          })
        );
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
  context: { params: Promise<{ workspaceId: string; runId: string }> }
) {
  const { workspaceId, runId } = await context.params;
  return proxyPreviewRequest(req, workspaceId, runId, "");
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ workspaceId: string; runId: string }> }
) {
  const { workspaceId, runId } = await context.params;
  return proxyPreviewRequest(req, workspaceId, runId, "");
}
