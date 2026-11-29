// In-memory rate windows (docs/mcp/SPEC.md 9). They live in the Durable Object instance, so a restart resets them.

/**
 * Fixed windows by key, at most `maxKeys` of them. A new key beyond the limit evicts the oldest window, so keys an
 * attacker chooses cannot grow memory without bound.
 */
export class RateWindows {
  readonly #windows = new Map<string, { count: number; resetAt: number }>()
  readonly #maxKeys: number

  constructor(maxKeys = 5_000) { this.#maxKeys = maxKeys }

  get size() { return this.#windows.size }

  /** Counts one hit. Returns null when it is within `limit` per `windowMs`, otherwise the seconds to wait. */
  hit(key: string, limit: number, windowMs: number, now = Date.now()): number | null {
    const window = this.#windows.get(key)
    if (window && window.resetAt > now) {
      if (window.count >= limit) return Math.ceil((window.resetAt - now) / 1000)
      window.count++
      return null
    }
    this.#windows.delete(key)
    while (this.#windows.size >= this.#maxKeys) this.#windows.delete(this.#windows.keys().next().value!)
    this.#windows.set(key, { count: 1, resetAt: now + windowMs })
    return null
  }
}

const byInstance = new WeakMap<object, RateWindows>()

/** The windows of one Durable Object instance (keyed by its state), created on first use. */
export function rateWindowsOf(state: DurableObjectState): RateWindows {
  let windows = byInstance.get(state)
  if (!windows) byInstance.set(state, windows = new RateWindows())
  return windows
}
