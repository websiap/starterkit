// Shared by the browser and the server: no React, Hono, or database imports.

/** An address SMTP can carry: no spaces, angle brackets, or quotes, one @, a dot in the domain. */
export const isAddress = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 254 && /^[^\s@<>"(),;:\\[\]]+@[^\s@<>"(),;:\\[\]]+\.[^\s@<>"(),;:\\[\]]+$/.test(value)

export type MailFailure = { error: string; status: 400 | 401 | 403 | 422 | 502 }

/** `transcript`: the SMTP conversation, credentials left out, to see which server answered and what it said. */
export type TestMailResult = { success: true; reply: string; transcript: string[] } | (MailFailure & { transcript?: string[] })
