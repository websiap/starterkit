// The member's Cloudflare connections, in the browser only: one token per Cloudflare account. A token reaches the
// accounts `GET /accounts` lists for it, and a newer token takes an account over from an older one. Kept for this tab
// in sessionStorage; an API token the member asks to remember is kept in localStorage under their user id instead, and
// both are cleared at logout (client.ts). The installer's server never sees a token except to relay one call.
import { ok, relayClient, type Cf } from './cloudflare'

export type Account = { id: string; name: string }
/**
 * What a token may do in one account, tested once when it is added: R2 (installing), KV (the kit), Zone (domains),
 * Vectorize (installing an app that uses it). A connection saved before Vectorize was tested lacks the key: unknown,
 * which the page treats as not allowed, and the install itself checks again.
 */
export type Can = { r2: boolean; kv: boolean; zone: boolean; vectorize: boolean }
export type Connection = {
  token: string
  expiresAt: number
  via: 'oauth' | 'token'
  /** Kept in localStorage (API tokens only). */
  remember: boolean
  accounts: Account[]
  can: Record<string, Can>
  addedAt: number
}
/** A token as the connect form or OAuth gives it, before its accounts are known. */
export type NewToken = Pick<Connection, 'token' | 'expiresAt' | 'via' | 'remember'>

const SESSION = 'installer:connections'
const LOCAL = 'installer:connections:'
/** A token this close to its end is not worth starting with: an install would stop halfway. */
export const EXPIRY_MARGIN_MS = 60_000
export const CAN_LABELS: Record<keyof Can, string> = { r2: 'pasang aplikasi (R2)', kv: 'kit pemulihan (KV)', zone: 'domain (Zone)', vectorize: 'pencarian AI (Vectorize)' }

const isAccount = (value: unknown): value is Account =>
  !!value && typeof (value as Account).id === 'string' && /^[0-9a-f]{32}$/.test((value as Account).id) && typeof (value as Account).name === 'string'

/** The connections in `raw` that are well formed (expired ones included: the page offers to connect again). Pure. */
export function parseConnections(raw: string | null): Connection[] {
  try {
    const list = JSON.parse(raw ?? '[]') as unknown
    if (!Array.isArray(list)) return []
    return list.filter((entry): entry is Connection => !!entry && typeof entry.token === 'string' && entry.token.length >= 20
      && typeof entry.expiresAt === 'number' && (entry.via === 'oauth' || entry.via === 'token') && typeof entry.addedAt === 'number'
      && Array.isArray(entry.accounts) && entry.accounts.every(isAccount) && !!entry.can && typeof entry.can === 'object')
      .map(entry => ({ ...entry, remember: entry.via === 'token' && entry.remember === true }))
  } catch {
    return []
  }
}

export const isActive = (connection: Connection, now = Date.now()) => connection.expiresAt - EXPIRY_MARGIN_MS > now

/** Adds `added`, taking its accounts away from older connections (one token per account); drops emptied ones. Pure. */
export function withConnection(list: Connection[], added: Connection): Connection[] {
  const taken = new Set(added.accounts.map(account => account.id))
  const rest = list.filter(entry => entry.token !== added.token).map(entry => ({
    ...entry,
    accounts: entry.accounts.filter(account => !taken.has(account.id)),
    can: Object.fromEntries(Object.entries(entry.can).filter(([id]) => !taken.has(id))),
  })).filter(entry => entry.accounts.length)
  return [...rest, added]
}

/** The permissions an account would lose if `next` replaced `current` there. Pure. */
export function lostPermissions(current: Can | undefined, next: Can | undefined): (keyof Can)[] {
  if (!current) return []
  return (Object.keys(CAN_LABELS) as (keyof Can)[]).filter(key => current[key] && !next?.[key])
}

/** The accounts `cf`'s token reaches, and what it may do in each (one cheap read per permission). */
export async function inspectToken(cf: Cf): Promise<{ accounts: Account[]; can: Record<string, Can> }> {
  const accounts = (ok<Account[] | null>(await cf({ method: 'GET', path: '/accounts?per_page=50' }), 'Membaca akun') ?? []).map(({ id, name }) => ({ id, name }))
  if (!accounts.length) throw new Error('Token ini tidak punya akses ke akun Cloudflare mana pun.')
  const allowed = async (path: string) => { try { return (await cf({ method: 'GET', path })).success } catch { return false } }
  const can = Object.fromEntries(await Promise.all(accounts.map(async ({ id }) => [id, {
    r2: await allowed(`/accounts/${id}/r2/buckets?per_page=1`),
    kv: await allowed(`/accounts/${id}/storage/kv/namespaces?per_page=1`),
    zone: await allowed(`/zones?account.id=${id}&per_page=1`),
    vectorize: await allowed(`/accounts/${id}/vectorize/v2/indexes`),
  }] as const)))
  return { accounts, can }
}

// The store: one list per signed-in member, shared by every component of the page.
let userId = ''
let cache: Connection[] = []
const listeners = new Set<() => void>()

function read(): Connection[] {
  if (!userId) return []
  const session = parseConnections(sessionStorage.getItem(SESSION))
  const local = parseConnections(localStorage.getItem(LOCAL + userId))
  // One token per account: replay them oldest first so the newest wins each account.
  return [...session, ...local].sort((a, b) => a.addedAt - b.addedAt).reduce(withConnection, [] as Connection[])
}

function write(list: Connection[]) {
  cache = list
  sessionStorage.setItem(SESSION, JSON.stringify(list.filter(entry => !entry.remember)))
  const remembered = list.filter(entry => entry.remember)
  if (remembered.length) localStorage.setItem(LOCAL + userId, JSON.stringify(remembered))
  else localStorage.removeItem(LOCAL + userId)
  listeners.forEach(listener => listener())
}

/** Opens the store for `id` (the signed-in member); a different member never sees another's tokens. */
export function openMember(id: string) {
  if (id === userId) return
  userId = id
  cache = read()
}

export const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export const connections = () => cache

/** The connection for `accountId` (expired ones too; check `isActive`). */
export const connectionFor = (accountId: string) => cache.find(entry => entry.accounts.some(account => account.id === accountId)) ?? null

/** The token to call `accountId` with, when its connection is still valid. */
export function activeToken(accountId: string) {
  const found = connectionFor(accountId)
  return found && isActive(found) ? found.token : null
}

/** Tests `token` and returns the connection it would make, with what each account it takes over would lose. */
export async function prepareConnection(token: NewToken, cf: Cf = relayClient(token.token)) {
  const { accounts, can } = await inspectToken(cf)
  const connection: Connection = { ...token, remember: token.via === 'token' && token.remember, accounts, can, addedAt: Date.now() }
  const losses = accounts.flatMap(account => {
    const current = connectionFor(account.id)
    const lost = current && isActive(current) ? lostPermissions(current.can[account.id], can[account.id]) : []
    return lost.length ? [{ account, lost }] : []
  })
  return { connection, losses }
}

export const saveConnection = (connection: Connection) => write(withConnection(cache, connection))

/** Forgets the token of `accountId`, and so every account it reaches. */
export function forgetAccount(accountId: string) {
  const found = connectionFor(accountId)
  if (found) write(cache.filter(entry => entry !== found))
}

/** At logout: every token this browser kept for `id`, and this tab's. */
export function forgetMember(id: string) {
  sessionStorage.removeItem(SESSION)
  localStorage.removeItem(LOCAL + id)
  if (id === userId) { cache = []; listeners.forEach(listener => listener()) }
}
