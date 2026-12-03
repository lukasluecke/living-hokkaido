// Per-client rate limits for the API routes that cost money or check a
// password. Runs in worker.ts before OpenNext, with Cloudflare Rate Limiting
// bindings (wrangler.jsonc "ratelimits"). Limits are approximate and count
// per Cloudflare location (developers.cloudflare.com/workers/runtime-apis/
// bindings/rate-limit). No binding (next dev, tests): nothing is limited.
//
// Visitors are not signed in, so the key is the client IP. Many visitors can
// share one IP (museum or school Wi-Fi), so the per-IP limits are generous,
// and a second limiter caps all callers of a route together as a backstop.
// Provider-side spend limits on each key stay the last line of defence.

/** The part of the Rate Limiting binding this module uses. */
export type RateLimiter = {
  limit(options: { key: string }): Promise<{ success: boolean }>;
};

export type LimiterEnv = {
  /** Per client IP and route group. */
  RATE_LIMIT_CLIENT?: RateLimiter;
  /** All callers of a route group together. */
  RATE_LIMIT_ALL?: RateLimiter;
};

/** Route groups that spend provider credits or check a password. */
export type LimitGroup = "ask" | "listen" | "curator" | "unlock";

/** Which group a request belongs to; null when it is not limited. */
export function limitGroup(
  method: string,
  pathname: string,
): LimitGroup | null {
  if (method !== "POST") return null;
  if (pathname === "/api/ask") return "ask";
  if (pathname === "/api/ask/listen") return "listen";
  if (pathname === "/api/curator/unlock") return "unlock";
  if (pathname === "/api/museum-assets/unlock") return "unlock";
  if (
    pathname === "/api/ingest" ||
    pathname === "/api/research" ||
    pathname.startsWith("/api/voice-memory/")
  )
    return "curator";
  return null;
}

/**
 * Cost of one request in units of the binding's limit. The bindings count
 * calls, so a costly group takes more calls of the same budget.
 */
const WEIGHT: Record<LimitGroup, number> = {
  ask: 1,
  listen: 2,
  curator: 2,
  unlock: 4,
};

const clientIp = (request: Request) =>
  request.headers.get("cf-connecting-ip") ?? "unknown";

async function spend(
  limiter: RateLimiter,
  key: string,
  weight: number,
): Promise<boolean> {
  for (let i = 0; i < weight; i++) {
    const { success } = await limiter.limit({ key });
    if (!success) return false;
  }
  return true;
}

/** A 429 response when the request is over a limit, else null. */
export async function rateLimit(
  request: Request,
  env: LimiterEnv,
): Promise<Response | null> {
  const group = limitGroup(request.method, new URL(request.url).pathname);
  if (!group) return null;
  const weight = WEIGHT[group];
  try {
    const okClient = env.RATE_LIMIT_CLIENT
      ? await spend(
          env.RATE_LIMIT_CLIENT,
          `${group}:${clientIp(request)}`,
          weight,
        )
      : true;
    const okAll =
      okClient && env.RATE_LIMIT_ALL
        ? await spend(env.RATE_LIMIT_ALL, group, weight)
        : true;
    if (okClient && okAll) return null;
  } catch {
    // A limiter fault must not take the site down: let the request through.
    return null;
  }
  return Response.json(
    {
      mode: "unavailable",
      value: null,
      error: "Too many requests. Wait a minute and try again.",
      notice: "Too many requests. Wait a minute and try again.",
    },
    { status: 429, headers: { "retry-after": "60" } },
  );
}
