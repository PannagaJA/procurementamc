/**
 * Server-side sliding-window rate limiter & HTTP security helpers.
 * Protects server functions, Gemini OCR uploads, and SMTP email dispatches
 * against automated console scripts, bursts, and cross-site request abuse.
 */

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  limit: number;
}

interface Bucket {
  timestamps: number[];
  expiresAt: number;
}

const MAX_BUCKETS = 10_000;
const buckets = new Map<string, Bucket>();
let lastPruneAt = 0;

function pruneExpired(now: number) {
  if (now - lastPruneAt < 60_000 && buckets.size < MAX_BUCKETS) return;
  lastPruneAt = now;
  for (const [k, b] of buckets.entries()) {
    if (b.expiresAt <= now) {
      buckets.delete(k);
    }
  }
  // Hard cap to prevent unbounded memory growth under IP-spoofing floods
  if (buckets.size >= MAX_BUCKETS) {
    const excess = buckets.size - Math.floor(MAX_BUCKETS * 0.8);
    let deleted = 0;
    for (const k of buckets.keys()) {
      buckets.delete(k);
      deleted++;
      if (deleted >= excess) break;
    }
  }
}

/**
 * Consume 1 token from a sliding window bucket.
 */
export function consumeRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now(),
): RateLimitResult {
  pruneExpired(now);

  const cutoff = now - windowMs;
  const existing = buckets.get(key);
  const timestamps = existing ? existing.timestamps.filter((ts) => ts > cutoff) : [];

  if (timestamps.length >= limit) {
    const oldest = timestamps[0] ?? now;
    const retryAfterMs = Math.max(1000, oldest + windowMs - now);
    buckets.set(key, { timestamps, expiresAt: now + windowMs });
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      limit,
    };
  }

  timestamps.push(now);
  buckets.set(key, { timestamps, expiresAt: now + windowMs });
  return {
    allowed: true,
    remaining: Math.max(0, limit - timestamps.length),
    retryAfterSeconds: 0,
    limit,
  };
}

/** Reset all buckets (for deterministic unit testing). */
export function resetRateLimitsForTest() {
  buckets.clear();
  lastPruneAt = 0;
}

/**
 * Per-user / per-scope rate-limit check for TanStack server functions.
 */
export function checkUserRateLimit(
  scope: string,
  userId: string,
  limit: number,
  windowMs: number,
  now?: number,
):
  | { ok: true }
  | { ok: false; code: "rate_limited"; error: string; retryAfterSeconds: number } {
  const res = consumeRateLimit(`user:${scope}:${userId}`, limit, windowMs, now);
  if (res.allowed) return { ok: true };
  return {
    ok: false,
    code: "rate_limited",
    retryAfterSeconds: res.retryAfterSeconds,
    error: `Too many requests (${scope}). Please wait ${res.retryAfterSeconds}s before trying again.`,
  };
}

const TEN_MINUTES_MS = 10 * 60 * 1000;
const SMTP_GLOBAL_LIMIT = 60;
const SMTP_PER_RECIPIENT_LIMIT = 5;

/**
 * Enforce global and per-recipient email rate limits inside `sendMail`.
 */
export function checkEmailRateLimits(
  recipients: string[],
  now?: number,
): { ok: true } | { ok: false; error: string; retryAfterSeconds: number } {
  const globalCheck = consumeRateLimit("smtp:global", SMTP_GLOBAL_LIMIT, TEN_MINUTES_MS, now);
  if (!globalCheck.allowed) {
    return {
      ok: false,
      retryAfterSeconds: globalCheck.retryAfterSeconds,
      error: `System email rate limit reached. Please wait ${globalCheck.retryAfterSeconds}s before sending more emails.`,
    };
  }

  const normalized = [...new Set(recipients.map((r) => r.trim().toLowerCase()).filter(Boolean))];
  for (const addr of normalized) {
    const recCheck = consumeRateLimit(
      `smtp:recipient:${addr}`,
      SMTP_PER_RECIPIENT_LIMIT,
      TEN_MINUTES_MS,
      now,
    );
    if (!recCheck.allowed) {
      return {
        ok: false,
        retryAfterSeconds: recCheck.retryAfterSeconds,
        error: `Email rate limit reached for ${addr}. Please wait ${recCheck.retryAfterSeconds}s.`,
      };
    }
  }

  return { ok: true };
}

/** Extract best-effort client IP from reverse-proxy headers. */
export function getClientIp(request: Request): string {
  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;
  return "unknown";
}

/**
 * Verify that state-changing requests (POST/PUT/PATCH/DELETE) originate from the
 * same origin (blocks cross-site automated scripts even if cookies/headers are sent).
 */
export function isSameOriginRequest(request: Request): boolean {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return true;
  }

  const secFetchSite = request.headers.get("sec-fetch-site")?.toLowerCase();
  if (secFetchSite === "cross-site") {
    return false;
  }

  const origin = request.headers.get("origin");
  if (!origin) {
    // Non-browser or same-origin requests without Origin header are still guarded by
    // TanStack Start's csrfMiddleware + Bearer auth on server functions.
    return true;
  }

  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }

  const host = (request.headers.get("x-forwarded-host") || request.headers.get("host") || "")
    .split(",")[0]
    ?.trim()
    .toLowerCase();

  if (host && originHost === host) {
    return true;
  }

  const publicUrl = process.env.VITE_PUBLIC_APP_URL;
  if (publicUrl) {
    try {
      if (new URL(publicUrl).host.toLowerCase() === originHost) {
        return true;
      }
    } catch {
      // ignore invalid env URL
    }
  }

  return !host;
}

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Cross-Origin-Opener-Policy": "same-origin",
};

/** Attach standard defensive security headers to HTTP responses. */
export function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(key)) {
      headers.set(key, value);
    }
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
