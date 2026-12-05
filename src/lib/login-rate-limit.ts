type Bucket = {
  failures: number;
  windowStartedAt: number;
  lockedUntil: number;
};

const buckets = new Map<string, Bucket>();

const WINDOW_MS = Number(process.env.LOGIN_WINDOW_MS || 15 * 60_000);
const MAX_FAILURES = Number(process.env.LOGIN_MAX_FAILURES || 8);
const LOCKOUT_MS = Number(process.env.LOGIN_LOCKOUT_MS || 15 * 60_000);

function getBucket(key: string): Bucket {
  const now = Date.now();
  const existing = buckets.get(key);
  if (!existing || now - existing.windowStartedAt > WINDOW_MS) {
    const fresh = { failures: 0, windowStartedAt: now, lockedUntil: 0 };
    buckets.set(key, fresh);
    return fresh;
  }
  return existing;
}

export function getClientKey(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]?.trim() || "unknown";
  }
  return req.headers.get("x-real-ip") || "unknown";
}

export function assertLoginAllowed(key: string): { ok: true } | { ok: false; retryAfterSec: number } {
  const bucket = getBucket(key);
  const now = Date.now();
  if (bucket.lockedUntil > now) {
    return {
      ok: false,
      retryAfterSec: Math.max(1, Math.ceil((bucket.lockedUntil - now) / 1000)),
    };
  }
  return { ok: true };
}

export function recordLoginFailure(key: string) {
  const bucket = getBucket(key);
  bucket.failures += 1;
  if (bucket.failures >= MAX_FAILURES) {
    bucket.lockedUntil = Date.now() + LOCKOUT_MS;
    bucket.failures = 0;
    bucket.windowStartedAt = Date.now();
  }
}

export function recordLoginSuccess(key: string) {
  buckets.delete(key);
}
