// What only AI agents (MCP, SPEC §5) use, inside the Durable Object: single-use upload tickets kept in memory, and the
// appearance presets written without a browser session. Both check that the account is an active admin.
import { sessionHash } from '@/features/auth/server'
import { canonicalBaseUrl } from '@/features/mcp/config'
import { validateSetting } from '@/features/settings/contract'
import { getSetting } from '@/features/settings/read'
import { registry } from '@/features/settings/registry'
import { putSetting } from '@/features/settings/server'

export const TICKET_TTL_MS = 10 * 60_000
export const TICKETS_PER_ACCOUNT = 10
export const APPEARANCE_KEYS = ['blog.layout', 'blog.accent', 'blog.font', 'blog.colorScheme', 'blog.tagline'] as const
export type AppearanceKey = (typeof APPEARANCE_KEYS)[number]

const activeAdmin = (sql: SqlStorage, userId: number) =>
  sql.exec("SELECT 1 FROM users WHERE id = ? AND role = 'admin' AND active = 1", userId).toArray().length !== 0

/** The public origin agents use in links (the MCP base URL), or null when it is not set. */
export const publicOrigin = (sql: SqlStorage) => canonicalBaseUrl(getSetting(sql, 'mcp.baseUrl') ?? '')

/**
 * Upload tickets (pattern of src/features/backup/tickets.ts): only the SHA-256 is kept, in memory, so a restart drops
 * them. A ticket carries its account and the image's alt text and file name.
 */
export class UploadTickets {
  #byHash = new Map<string, { userId: number; alt: string; fileName: string; expiresAt: number }>()

  constructor(readonly ttlMs = TICKET_TTL_MS, readonly perAccount = TICKETS_PER_ACCOUNT) {}

  /** A new ticket, or null when the account already holds `perAccount` open tickets. */
  async issue(userId: number, alt: string, fileName: string, now = Date.now()): Promise<{ ticket: string; expiresAt: string } | null> {
    for (const [hash, entry] of this.#byHash) if (entry.expiresAt <= now) this.#byHash.delete(hash)
    if ([...this.#byHash.values()].filter((entry) => entry.userId === userId).length >= this.perAccount) return null
    let ticket = ''
    for (const byte of crypto.getRandomValues(new Uint8Array(32))) ticket += byte.toString(16).padStart(2, '0')
    const expiresAt = now + this.ttlMs
    this.#byHash.set((await sessionHash(ticket))!, { userId, alt, fileName, expiresAt })
    return { ticket, expiresAt: new Date(expiresAt).toISOString() }
  }

  /** The ticket's account, alt text, and file name, once, while it is valid. Any use removes it. */
  async redeem(ticket: unknown, now = Date.now()): Promise<{ userId: number; alt: string; fileName: string } | null> {
    const hash = typeof ticket === 'string' && /^[0-9a-f]{64}$/.test(ticket) ? await sessionHash(ticket) : null
    const entry = hash ? this.#byHash.get(hash) : undefined
    if (!hash || !entry) return null
    this.#byHash.delete(hash)
    return entry.expiresAt > now ? { userId: entry.userId, alt: entry.alt, fileName: entry.fileName } : null
  }
}

const ticketsOf = new WeakMap<DurableObjectState, UploadTickets>()
const tickets = (state: DurableObjectState) => {
  let found = ticketsOf.get(state)
  if (!found) ticketsOf.set(state, found = new UploadTickets())
  return found
}

export type TicketResult = { ticket: string; expiresAt: string; origin: string | null } | { error: 'forbidden' | 'too_many' }

export async function issueUploadTicket(sql: SqlStorage, state: DurableObjectState, userId: number, alt: string, fileName: string): Promise<TicketResult> {
  if (!activeAdmin(sql, userId)) return { error: 'forbidden' }
  const issued = await tickets(state).issue(userId, alt, fileName)
  return issued ? { ...issued, origin: publicOrigin(sql) } : { error: 'too_many' }
}

/** Redeems a ticket, then checks again that its account is an active admin. */
export async function redeemUploadTicket(sql: SqlStorage, state: DurableObjectState, ticket: unknown) {
  const entry = await tickets(state).redeem(ticket)
  return entry && activeAdmin(sql, entry.userId) ? entry : null
}

export type AppearanceResult = { settings: Partial<Record<AppearanceKey, unknown>> } | { error: string }

/**
 * Sets the appearance presets for an agent (SPEC §5): only APPEARANCE_KEYS, each validated by the settings registry,
 * all or nothing.
 */
export function setAppearance(storage: DurableObjectStorage, userId: number, changes: Partial<Record<AppearanceKey, unknown>>): AppearanceResult {
  const { sql } = storage
  return storage.transactionSync((): AppearanceResult => {
    if (!activeAdmin(sql, userId)) return { error: 'Hanya admin aktif yang boleh mengubah tampilan.' }
    const values: [AppearanceKey, unknown][] = []
    const errors: string[] = []
    for (const [key, value] of Object.entries(changes) as [AppearanceKey, unknown][]) {
      if (!APPEARANCE_KEYS.includes(key)) { errors.push(`${key}: tidak bisa diubah lewat alat ini.`); continue }
      const checked = validateSetting(registry.settings[key], value)
      if (checked.ok) values.push([key, checked.value])
      else errors.push(`${key}: ${checked.error}`)
    }
    if (errors.length) return { error: errors.join(' ') }
    for (const [key, value] of values) putSetting(sql, key, value, userId)
    return { settings: Object.fromEntries(APPEARANCE_KEYS.map((key) => [key, getSetting(sql, key)])) }
  })
}

/** What `blog.settingsGet` returns: the blog's settings, the site title, and the public origin. */
export function agentSettings(sql: SqlStorage) {
  const keys = Object.keys(registry.settings).filter((key) => key.startsWith('blog.')) as (keyof typeof registry.settings)[]
  return {
    siteTitle: getSetting(sql, 'site.title'),
    origin: publicOrigin(sql),
    settings: Object.fromEntries(keys.map((key) => [key, getSetting(sql, key as 'blog.layout')])),
  }
}
