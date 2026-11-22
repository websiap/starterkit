// Types and pure rules shared by the mailbox's Worker code (the email hook, routes) and its server code (the Durable
// Object). No imports of Hono, the database, or `cloudflare:*`.

/** A local part an alias may have: lowercase letters, digits, dot, minus, underscore; not starting or ending with punctuation. */
export const LOCAL_PART = /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/

/** Characters of body text kept in the database (a row or string is at most 2 MB in a Durable Object). */
export const MAX_BODY_TEXT = 200_000
export const MAX_SUBJECT = 500
export const SNIPPET_LENGTH = 200

/**
 * The alias an address is delivered to: lowercased, split at the last `@`, with a `+tag` dropped from the local part
 * (`News+Netflix@Contoh.ID` → `news` at `contoh.id`). Null when there is no `@` or either side is empty.
 */
export function splitRecipient(address: string): { local: string; domain: string } | null {
  const value = address.trim().toLowerCase()
  const at = value.lastIndexOf('@')
  if (at <= 0 || at === value.length - 1) return null
  const local = value.slice(0, at).split('+')[0]!
  const domain = value.slice(at + 1)
  return local ? { local, domain } : null
}

/** The first `length` characters of the text with whitespace collapsed, ending in `…` when cut. */
export function snippetOf(text: string, length = SNIPPET_LENGTH): string {
  const collapsed = text.replace(/\s+/g, ' ').trim()
  return collapsed.length <= length ? collapsed : collapsed.slice(0, length).trimEnd() + '…'
}

/** Where a recipient's mail goes: the alias and its owner, or why the message is refused (sent to the sender). */
export type ResolvedRecipient = { ok: true; aliasId: string; userId: number } | { ok: false; reason: string }

export type IncomingAttachment = { id: string; filename: string; contentType: string; size: number; key: string; contentId: string }

/** What the email hook stores after the raw message and its parts are in R2. */
export type IncomingEmail = {
  id: string
  aliasId: string
  messageId: string | null
  fromAddress: string
  fromName: string
  toAddress: string
  subject: string
  bodyText: string
  snippet: string
  rawKey: string
  htmlKey: string | null
  sizeBytes: number
  receivedAt: number
  blockedImages: number
  attachments: IncomingAttachment[]
}
