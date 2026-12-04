import "server-only";
import { prisma } from "./prisma";

/**
 * Two-tier rate limiter:
 * - L1: Hard-bounded LRU memory store (fast instant rejection, max 10,000 keys)
 * - L2: Atomic PostgreSQL `SecurityRateLimit` table (`distributedRateLimit`) so
 *       multi-instance serverless deployments & server restarts cannot bypass lockouts.
 */
type Bucket = { hits: number[] };
const MAX_BUCKETS = 10_000;
const store = new Map<string, Bucket>();

export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const existing = store.get(key);
  const hits = existing ? existing.hits.filter((t) => now - t < windowMs) : [];

  if (hits.length >= limit) {
    store.set(key, { hits });
    return false;
  }

  hits.push(now);
  if (existing) store.delete(key);
  store.set(key, { hits });

  if (store.size > MAX_BUCKETS) {
    for (const [k, b] of store) {
      if (b.hits.every((t) => now - t >= windowMs) || store.size > MAX_BUCKETS) {
        store.delete(k);
      }
      if (store.size <= MAX_BUCKETS * 0.85) break;
    }
  }
  return true;
}

/**
 * Atomic database-backed rate limiter across all instances / restarts.
 * Combines fast L1 check with L2 PostgreSQL atomic upsert.
 */
export async function distributedRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  if (!rateLimit(key, limit, windowMs)) {
    return false;
  }

  const safeKey = key.slice(0, 180);
  const resetAt = new Date(Date.now() + windowMs);

  try {
    if (Math.random() < 0.03) {
      await prisma.$executeRaw`DELETE FROM "SecurityRateLimit" WHERE "resetAt" < NOW()`;
    }
    const rows = await prisma.$queryRaw<{ hits: number }[]>`
      INSERT INTO "SecurityRateLimit" ("key", "hits", "resetAt")
      VALUES (${safeKey}, 1, ${resetAt})
      ON CONFLICT ("key") DO UPDATE
      SET
        "hits" = CASE
          WHEN "SecurityRateLimit"."resetAt" <= NOW() THEN 1
          ELSE "SecurityRateLimit"."hits" + 1
        END,
        "resetAt" = CASE
          WHEN "SecurityRateLimit"."resetAt" <= NOW() THEN ${resetAt}
          ELSE "SecurityRateLimit"."resetAt"
        END
      RETURNING "hits"
    `;
    const count = rows[0]?.hits ?? 1;
    return count <= limit;
  } catch (e) {
    console.error("[rate-limit] DB rate limit fallback to L1", e);
    return true;
  }
}

/**
 * Extract client IP without trusting spoofable leftmost X-Forwarded-For values.
 * Prefers platform-verified headers (Vercel, Cloudflare, Nginx X-Real-IP),
 * falling back to the rightmost X-Forwarded-For hop.
 */
export function clientIp(headers: Headers): string {
  const vercelIp = headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  if (vercelIp) return vercelIp.slice(0, 64);

  const cfIp = headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp.slice(0, 64);

  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);

  const xff = headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const last = parts.at(-1);
    if (last) return last.slice(0, 64);
  }
  return "unknown";
}
