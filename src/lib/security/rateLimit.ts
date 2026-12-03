interface RateBucket {
  timestamps: number[];
}

const buckets = new Map<string, RateBucket>();
let lastPruneAt = 0;

function pruneExpiredBuckets(now: number, windowMs: number): void {
  if (now - lastPruneAt < windowMs) return;
  lastPruneAt = now;

  for (const [key, bucket] of buckets.entries()) {
    const active = bucket.timestamps.filter((ts) => now - ts < windowMs);
    if (active.length === 0) {
      buckets.delete(key);
    } else {
      bucket.timestamps = active;
    }
  }
}

/**
 * Pembatas jumlah request berbasis sliding window per key (misalnya per IP).
 */
export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
  now = Date.now()
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  pruneExpiredBuckets(now, windowMs);

  const existing = buckets.get(key);
  const recent = existing
    ? existing.timestamps.filter((ts) => now - ts < windowMs)
    : [];

  if (recent.length >= maxRequests) {
    const oldest = recent[0] ?? now;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((windowMs - (now - oldest)) / 1000)
    );
    buckets.set(key, { timestamps: recent });
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  recent.push(now);
  buckets.set(key, { timestamps: recent });

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - recent.length),
    retryAfterSeconds: 0,
  };
}

export function resetRateLimitStore(): void {
  buckets.clear();
  lastPruneAt = 0;
}
