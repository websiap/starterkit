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

// ---- Reading and organising mail (the API under /api/mailbox) ----

export const PAGE_SIZE = 50
/** `all` is every email not in the trash (a label's view, search results); the others are the folders. */
export const FOLDERS = ['inbox', 'starred', 'archive', 'trash', 'all'] as const
export type Folder = (typeof FOLDERS)[number]
/** The folders that have an unread count. */
export type CountedFolder = Exclude<Folder, 'all'>
/** The most ids one bulk request takes. */
export const MAX_BULK = 500
export const MAX_SEARCH = 100

/** Who is asking, from the session: ownership is decided in server.ts from this, never from the request body. */
export type Caller = { id: number; admin: boolean }

/** Whose mail a list or a count covers: the caller's own, every account's (admin only), or one account's (admin only). */
export type Account = 'me' | 'all' | number

/** The last row of a page: the next page starts after it (newest first, ties broken by id). */
export type Cursor = { at: number; id: string }

/** `search` is the words typed (empty when the text had none, which matches nothing); null when there is no search. */
export type MailQuery = { folder: Folder; alias: string | null; label: string | null; search: string[] | null; account: Account; cursor: Cursor | null }

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export const isId = (value: unknown): value is string => typeof value === 'string' && ID.test(value)
const userIdOf = (value: string) => (/^[1-9]\d{0,15}$/.test(value) ? Number(value) : null)

export const encodeCursor = (cursor: Cursor) => `${cursor.at}.${cursor.id}`

/** The words of a search text: letters and digits, at most 10 (a longer text is cut). */
export const searchWords = (text: string) => (text.match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, 10)

/** `?folder=&alias=&label=&q=&account=&cursor=`; null when a value is not valid (the route answers 400). A member's `account` is ignored later. */
export function parseMailQuery(params: URLSearchParams): MailQuery | null {
  const label = params.get('label')
  const q = params.get('q')
  const folder = params.get('folder') ?? (label !== null || q !== null ? 'all' : 'inbox')
  const alias = params.get('alias')
  const account = params.get('account') ?? 'me'
  const cursor = params.get('cursor')
  if (!(FOLDERS as readonly string[]).includes(folder) || (alias !== null && !isId(alias)) || (label !== null && !isId(label)) || (q !== null && q.length > MAX_SEARCH)) return null
  const owner = account === 'me' || account === 'all' ? account : userIdOf(account)
  if (owner === null) return null
  let parsed: Cursor | null = null
  if (cursor !== null) {
    const match = /^(\d{1,12})\.([0-9a-f-]{36})$/.exec(cursor)
    if (!match || !isId(match[2])) return null
    parsed = { at: Number(match[1]), id: match[2] }
  }
  return { folder: folder as Folder, alias, label, search: q === null ? null : searchWords(q), account: owner, cursor: parsed }
}

/** `?account=` alone, for the counts and the alias list. */
export function parseAccount(params: URLSearchParams): Account | null {
  const account = params.get('account') ?? 'me'
  return account === 'me' || account === 'all' ? account : userIdOf(account)
}

/** A label of the caller's, as shown on an email. */
export type LabelInfo = { id: string; name: string; color: string }
export type LabelStat = LabelInfo & { email_count: number }

export type EmailSummary = {
  id: string
  alias_id: string
  alias: string
  user_id: number
  owner: string
  from_address: string
  from_name: string
  to_address: string
  subject: string
  snippet: string
  is_read: boolean
  is_starred: boolean
  is_archived: boolean
  is_trashed: boolean
  has_attachments: boolean
  received_at: number
  /** The caller's own labels on it: an admin does not see the owner's labels. */
  labels: LabelInfo[]
}
export type AttachmentInfo = { id: string; filename: string; content_type: string; size_bytes: number; content_id: string }
export type EmailDetail = EmailSummary & {
  message_id: string | null
  body_text: string
  has_html: boolean
  blocked_images: number
  size_bytes: number
  attachments: AttachmentInfo[]
}
export type EmailPage = { items: EmailSummary[]; next: string | null }
export type MailCounts = { folders: Record<CountedFolder, number>; aliases: Record<string, number>; labels: Record<string, number> }

/**
 * What an email can change. `read` of another account's email is not the caller's to change (it stays the owner's).
 * `addLabel` and `removeLabel` are ids of the caller's own labels.
 */
export type EmailPatch = { read?: boolean; starred?: boolean; archived?: boolean; trashed?: boolean; addLabel?: string; removeLabel?: string }

export function parseEmailPatch(body: Record<string, unknown> | null): EmailPatch | null {
  if (!body) return null
  const patch: EmailPatch = {}
  for (const key of ['read', 'starred', 'archived', 'trashed'] as const) {
    if (!(key in body)) continue
    if (typeof body[key] !== 'boolean') return null
    patch[key] = body[key]
  }
  for (const key of ['addLabel', 'removeLabel'] as const) {
    if (!(key in body)) continue
    if (!isId(body[key])) return null
    patch[key] = body[key]
  }
  return Object.keys(patch).length ? patch : null
}

/** `{ ids, patch }` for PATCH /emails/bulk and `{ ids }` for DELETE: 1 to MAX_BULK ids. */
export function parseBulk(body: Record<string, unknown> | null, withPatch: boolean): { ids: string[]; patch: EmailPatch | null } | null {
  if (!body || !Array.isArray(body.ids) || !body.ids.length || body.ids.length > MAX_BULK || !body.ids.every(isId)) return null
  const patch = withPatch ? parseEmailPatch(body.patch as Record<string, unknown> | null) : null
  return withPatch && !patch ? null : { ids: [...new Set(body.ids as string[])], patch }
}

export type LabelInput = { name: string; color?: string }
const COLOR = /^#[0-9a-f]{6}$/i
export function parseLabel(body: Record<string, unknown> | null, partial: boolean): LabelInput | null {
  if (!body) return null
  const input: Partial<LabelInput> = {}
  if ('name' in body || !partial) {
    if (typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 40) return null
    input.name = body.name.trim()
  }
  if ('color' in body) {
    if (typeof body.color !== 'string' || !COLOR.test(body.color)) return null
    input.color = body.color.toLowerCase()
  }
  return partial && !Object.keys(input).length ? null : input as LabelInput
}

/** What the live socket sends: no content, only that the client should refetch. */
export type LiveMessage = { type: 'mail' | 'changed' }

export type AliasInfo = {
  id: string
  user_id: number
  owner: string
  local_part: string
  domain: string
  address: string
  label: string
  note: string
  is_enabled: boolean
  is_auto: boolean
  created_at: number
  email_count: number
}
/** The aliases of a list and the mail domain they live on (empty until an admin sets it), for the create form. */
export type AliasList = { domain: string; items: AliasInfo[] }
export type AliasInput = { local: string; label: string; note: string; account?: number }
export type AliasPatch = { label?: string; note?: string; enabled?: boolean }

const text = (value: unknown, max: number) => (typeof value === 'string' && value.trim().length <= max ? value.trim() : null)

/** `{ local_part, label?, note?, account? }`; `account` is an admin's choice of owner. Null when invalid. */
export function parseAliasInput(body: Record<string, unknown> | null): AliasInput | null {
  if (!body || typeof body.local_part !== 'string') return null
  const local = body.local_part.trim().toLowerCase()
  const label = body.label === undefined ? '' : text(body.label, 60)
  const note = body.note === undefined ? '' : text(body.note, 300)
  if (!LOCAL_PART.test(local) || label === null || note === null) return null
  if (body.account === undefined) return { local, label, note }
  return typeof body.account === 'number' && Number.isSafeInteger(body.account) && body.account > 0 ? { local, label, note, account: body.account } : null
}

export function parseAliasPatch(body: Record<string, unknown> | null): AliasPatch | null {
  if (!body) return null
  const patch: AliasPatch = {}
  if ('label' in body) { const label = text(body.label, 60); if (label === null) return null; patch.label = label }
  if ('note' in body) { const note = text(body.note, 300); if (note === null) return null; patch.note = note }
  if ('enabled' in body) { if (typeof body.enabled !== 'boolean') return null; patch.enabled = body.enabled }
  return Object.keys(patch).length ? patch : null
}

/** What the Email Routing guide shows: how far the setup is, judged from the data (the app cannot see Cloudflare's side). */
export type SetupStatus = { domain: string; catchAll: boolean; aliases: number; emails: number; lastReceivedAt: number | null }
