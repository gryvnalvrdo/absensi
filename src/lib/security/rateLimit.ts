interface RateBucket {
  timestamps: number[];
  windowMs: number;
}

const PRUNE_INTERVAL_MS = 60_000;
const MAX_BUCKETS = 10_000;

const buckets = new Map<string, RateBucket>();
let lastPruneAt = 0;

// Setiap bucket dipangkas memakai jendelanya sendiri. Memakai jendela milik
// pemanggil membuat request publik (60 detik) ikut menghapus penghitung
// login admin (15 menit).
function pruneExpiredBuckets(now: number, force = false): void {
  if (!force && now - lastPruneAt < PRUNE_INTERVAL_MS) return;
  lastPruneAt = now;

  for (const [key, bucket] of buckets.entries()) {
    const active = bucket.timestamps.filter(
      (ts) => now - ts < bucket.windowMs
    );
    if (active.length === 0) {
      buckets.delete(key);
    } else {
      bucket.timestamps = active;
    }
  }
}

function ensureCapacity(now: number): void {
  if (buckets.size < MAX_BUCKETS) return;
  pruneExpiredBuckets(now, true);
  while (buckets.size >= MAX_BUCKETS) {
    const oldestKey = buckets.keys().next().value;
    if (oldestKey === undefined) break;
    buckets.delete(oldestKey);
  }
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Memeriksa status batas laju tanpa menambah hitungan percobaan.
 */
export function peekRateLimit(
  rawKey: string,
  maxRequests: number,
  windowMs: number,
  now = Date.now()
): RateLimitResult {
  pruneExpiredBuckets(now);

  const key = rawKey.slice(0, 256);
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
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - recent.length),
    retryAfterSeconds: 0,
  };
}

/**
 * Mencatat 1 kegagalan / hit baru ke dalam jendela batas laju.
 */
export function recordRateLimitHit(
  rawKey: string,
  maxRequests: number,
  windowMs: number,
  now = Date.now()
): RateLimitResult {
  return checkRateLimit(rawKey, maxRequests, windowMs, now);
}

/**
 * Menghapus hitungan batas laju untuk key tertentu (mis. setelah login berhasil).
 */
export function clearRateLimitKey(rawKey: string): void {
  buckets.delete(rawKey.slice(0, 256));
}

/**
 * Pembatas jumlah request berbasis sliding window per key (misalnya per IP).
 */
export function checkRateLimit(
  rawKey: string,
  maxRequests: number,
  windowMs: number,
  now = Date.now()
): RateLimitResult {
  pruneExpiredBuckets(now);

  const key = rawKey.slice(0, 256);
  const existing = buckets.get(key);
  const bucketWindowMs = Math.max(existing?.windowMs ?? 0, windowMs);
  const recent = existing
    ? existing.timestamps.filter((ts) => now - ts < windowMs)
    : [];

  if (!existing) {
    ensureCapacity(now);
  }

  if (recent.length >= maxRequests) {
    const oldest = recent[0] ?? now;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((windowMs - (now - oldest)) / 1000)
    );
    buckets.set(key, { timestamps: recent, windowMs: bucketWindowMs });
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  recent.push(now);
  buckets.set(key, { timestamps: recent, windowMs: bucketWindowMs });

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
