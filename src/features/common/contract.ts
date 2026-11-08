// Shared by client and server: no React, Hono, or database imports.

/** Returned by server functions instead of throwing, so routes can map it to an HTTP status. */
export type Failure = { error: string; status: number }

export const isFailure = (value: unknown): value is Failure => typeof value === 'object' && value !== null && 'error' in value && 'status' in value

export function plainObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

/** Trimmed string of at most `max` characters, or null when it is not a string, too long, or (if required) empty. */
export function text(value: unknown, max: number, required = false): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > max || (required && !trimmed) ? null : trimmed
}

export const isId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0

/** Real calendar date written as YYYY-MM-DD. Impossible dates (month 13, February 30) are refused, never thrown on. */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const time = Date.parse(`${value}T00:00:00Z`)
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value)
}
