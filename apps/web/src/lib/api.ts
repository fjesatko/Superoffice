function resolveApiUrl(): string {
  const envUrl = (process.env.NEXT_PUBLIC_API_URL ?? '').replace(/\/$/, '');
  if (typeof window !== 'undefined') {
    const isEnvLocal = !envUrl || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(envUrl);
    const isBrowserLocal = /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname);
    if (isEnvLocal && !isBrowserLocal) {
      return `${window.location.protocol}//${window.location.hostname}:6701`;
    }
  }
  return envUrl || 'http://localhost:6701';
}

export const API_URL = resolveApiUrl();

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${resolveApiUrl()}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      ...(init.body && !(init.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
  });

  if (!res.ok) {
    let message = `Chyba serveru (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) message = data.error;
    } catch {
      // keep default
    }
    const err = new Error(message) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return res.json() as Promise<T>;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[i]}`;
}
