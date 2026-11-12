/** Pure rules for keeping /status in sync: WebSocket first, HTTP on resume, polling as the last resort. */

export const FINAL_STATUSES = ["paid", "expired", "failed", "cancelled"] as const;

/** Paid, expired, failed, cancelled: nothing more will change, so stop listening. */
export function isFinalStatus(status: string | undefined | null): boolean {
  return !!status && (FINAL_STATUSES as readonly string[]).includes(status);
}

/** Only a pending payment needs a live connection. */
export function shouldListen(status: string | undefined | null): boolean {
  return status === "pending";
}

const BACKOFF_MS = [1000, 2000, 4000, 8000, 15000];

/** Delay before reconnect attempt `attempt` (0-based): 1, 2, 4, 8, then 15 s. */
export function reconnectDelay(attempt: number): number {
  return BACKOFF_MS[Math.min(Math.max(attempt, 0), BACKOFF_MS.length - 1)]!;
}

export const MAX_WS_FAILURES = 3;
export const POLL_MS = 5000;
export const PING_MS = 25000;

/** Three connections in a row that never opened (e.g. a network that blocks WebSocket): switch to polling. */
export function shouldFallBackToPolling(consecutiveFailures: number): boolean {
  return consecutiveFailures >= MAX_WS_FAILURES;
}

/** ws:// or wss:// URL for the order's status socket, matching the page's protocol. */
export function statusSocketUrl(location: { protocol: string; host: string }, orderId: string): string {
  const scheme = location.protocol === "https:" ? "wss:" : "ws:";
  return `${scheme}//${location.host}/api/payment-status/${encodeURIComponent(orderId)}/ws`;
}

/** Parses a socket message; returns the status payload or null for pong and anything unexpected. */
export function parseStatusMessage<T extends object>(raw: unknown): T | null {
  if (typeof raw !== "string" || raw === "pong") return null;
  try {
    const msg = JSON.parse(raw) as { type?: unknown } & Record<string, unknown>;
    if (!msg || typeof msg !== "object" || msg.type !== "status") return null;
    const { type: _type, ...rest } = msg;
    return rest as T;
  } catch {
    return null;
  }
}
