const buckets = new Map<string, number[]>();

export function checkRateLimit(key: string, maxRequests: number, windowMs: number): { ok: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - windowMs;
  const list = (buckets.get(key) ?? []).filter((ts) => ts > cutoff);
  if (list.length >= maxRequests) {
    const oldest = list[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    buckets.set(key, list);
    return { ok: false, retryAfterSec };
  }
  list.push(now);
  buckets.set(key, list);
  // Occasional cleanup to prevent unbounded growth
  if (buckets.size > 5000) {
    for (const [k, v] of buckets.entries()) {
      const kept = v.filter((ts) => ts > cutoff);
      if (kept.length === 0) buckets.delete(k);
      else buckets.set(k, kept);
    }
  }
  return { ok: true, retryAfterSec: 0 };
}
