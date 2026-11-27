import type { MiddlewareHandler } from 'hono';
import { config } from './config.ts';
import { visitorIp } from './visitor-ip.ts';

/**
 * Basic protection for a public server:
 *   - only the websites in ALLOWED_ORIGINS may call the API from a browser (empty: any)
 *   - each visitor IP gets RATE_LIMIT_PER_MINUTE requests a minute (0: no limit)
 */
export function isAllowedOrigin(origin: string): boolean {
  const allowed = config.security.allowedOrigins;
  return allowed.length === 0 || allowed.includes(origin);
}

/** For Hono's CORS middleware: echo the origin back when it's allowed. */
export function corsOrigin(origin: string): string | null {
  return isAllowedOrigin(origin) ? origin : null;
}

export const protect: MiddlewareHandler = async (c, next) => {
  const origin = c.req.header('origin');
  const sameSite = origin === new URL(c.req.url).origin;
  if (origin && !sameSite && !isAllowedOrigin(origin)) return c.json({ error: 'this website may not use this Slash server' }, 403);

  const waitSeconds = rateLimit(visitorIp(c) || 'unknown');
  if (waitSeconds > 0) {
    c.header('Retry-After', String(waitSeconds));
    return c.json({ error: 'too many requests' }, 429);
  }
  await next();
};

const windows = new Map<string, { count: number; resetsAt: number }>();

/** Count this request. Returns 0 when it's allowed, or how many seconds until the IP may ask again. */
function rateLimit(ip: string): number {
  const limit = config.security.requestsPerMinute;
  if (limit <= 0) return 0;
  const now = Date.now();
  let window = windows.get(ip);
  if (!window || now > window.resetsAt) {
    window = { count: 0, resetsAt: now + 60_000 };
    windows.set(ip, window);
    if (windows.size > 100_000) windows.clear();
  }
  window.count++;
  return window.count > limit ? Math.ceil((window.resetsAt - now) / 1000) : 0;
}
