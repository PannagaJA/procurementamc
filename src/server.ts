import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import {
  consumeRateLimit,
  getClientIp,
  isSameOriginRequest,
  withSecurityHeaders,
} from "./server/security/rateLimit";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const url = new URL(request.url);
      const isApiOrServerFn =
        url.pathname.startsWith("/_serverFn") || url.pathname.startsWith("/api/");

      if (!isSameOriginRequest(request)) {
        return withSecurityHeaders(
          new Response(JSON.stringify({ error: "Forbidden: cross-site request blocked." }), {
            status: 403,
            headers: { "content-type": "application/json; charset=utf-8" },
          }),
        );
      }

      if (isApiOrServerFn) {
        const ip = getClientIp(request);
        const method = request.method.toUpperCase();
        const isWrite = method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
        const rl = consumeRateLimit(
          `http:${isWrite ? "write" : "read"}:${ip}`,
          isWrite ? 60 : 120,
          60_000,
        );
        if (!rl.allowed) {
          return withSecurityHeaders(
            new Response(
              JSON.stringify({
                error: `Rate limit exceeded. Try again in ${rl.retryAfterSeconds}s.`,
                retryAfterSeconds: rl.retryAfterSeconds,
              }),
              {
                status: 429,
                headers: {
                  "content-type": "application/json; charset=utf-8",
                  "Retry-After": String(rl.retryAfterSeconds),
                },
              },
            ),
          );
        }
      }

      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      const normalized = await normalizeCatastrophicSsrResponse(response);
      return withSecurityHeaders(normalized);
    } catch (error) {
      console.error(error);
      return withSecurityHeaders(
        new Response(renderErrorPage(), {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
      );
    }
  },
};
