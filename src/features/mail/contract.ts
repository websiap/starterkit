// Shared by the browser and the server: no React, Hono, or database imports.

/** An address SMTP can carry: no spaces, angle brackets, or quotes, one @, a dot in the domain. */
export const isAddress = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 254 && /^[^\s@<>"(),;:\\[\]]+@[^\s@<>"(),;:\\[\]]+\.[^\s@<>"(),;:\\[\]]+$/.test(value)

export type MailFailure = { error: string; status: 400 | 401 | 403 | 422 | 502 }

export type TestMailResult = { success: true } | MailFailure
