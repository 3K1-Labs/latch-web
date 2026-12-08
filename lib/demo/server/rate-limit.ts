/**
 * A small fixed-window limiter kept in this server instance's memory. It's a backstop, not a replacement for the
 * platform (Vercel WAF) rate limit: serverless instances don't share it, but it stops one client hammering an
 * instance and caps a burst on each one.
 */
export interface RateLimiter {
  take(key: string): { ok: true } | { ok: false; retryAfterSeconds: number };
}

export function createRateLimiter({ limit, windowMs, now = Date.now }: { limit: number; windowMs: number; now?: () => number }): RateLimiter {
  const windows = new Map<string, { count: number; resetAt: number }>();
  return {
    take(key) {
      const time = now();
      const current = windows.get(key);
      if (!current || current.resetAt <= time) {
        if (windows.size >= 10_000) for (const [k, w] of windows) if (w.resetAt <= time) windows.delete(k);
        windows.set(key, { count: 1, resetAt: time + windowMs });
        return { ok: true };
      }
      if (current.count >= limit) return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((current.resetAt - time) / 1000)) };
      current.count += 1;
      return { ok: true };
    },
  };
}

/** The caller's IP as the platform reports it (Vercel sets x-real-ip and x-forwarded-for itself). */
export function clientAddress(request: Request): string {
  return request.headers.get("x-real-ip")?.trim() || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}
