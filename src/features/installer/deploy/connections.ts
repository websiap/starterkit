// The member's Cloudflare connections, in the browser: one token per Cloudflare account. A token reaches the accounts
// `GET /accounts` lists for it, and a newer token takes an account over from an older one. Kept for this tab in
// sessionStorage; an API token the member puts in their vault (vault.ts) is kept on the server, encrypted with a key
// only their browser has, and opens on every device once they type the vault's passphrase. Both, and the vault's key on
// this device, are cleared at logout (client.ts). The server never reads a token except to relay one call.
// Before the vault, a remembered token lived in localStorage: one found there stays until a vault opens, then moves in.
import type { Vault } from '../contract'
import { ok, relayClient, type Cf } from './cloudflare'
import { deriveVaultKey, dropVaultKey, loadVaultKey, newSalt, openVault, saveVaultKey, sealVault, VAULT_ITERATIONS, WrongPassphrase } from './vault'

export type Account = { id: string; name: string }

/** A requested account is a constraint, not a preference. Otherwise let the member choose when ambiguous. */
export function selectAccount(accounts: Account[], requested?: string) {
  if (requested) return accounts.some(account => account.id === requested) ? requested : ''
  return accounts.length === 1 ? accounts[0]!.id : ''
}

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
  /** Kept in the member's vault (API tokens only). */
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

/** Replays `list` oldest first, so the newest token wins each account. Pure. */
export const merged = (list: Connection[]) => [...list].sort((a, b) => a.addedAt - b.addedAt).reduce(withConnection, [] as Connection[])

/**
 * The vault on this page: `none` (the member has not made one), `locked` (it exists; this device has no key for it
 * yet), `open`, or `error` (the server could not be reached: tokens kept for the tab still work).
 */
export type VaultStatus = { state: 'loading' | 'none' | 'locked' | 'open' | 'error'; error: string }

// The store: one list per signed-in member, shared by every component of the page.
let userId = ''
let cache: Connection[] = []
let status: VaultStatus = { state: 'loading', error: '' }
let stored: Vault | null = null
let key: CryptoKey | null = null
let sealedPlain = ''
let saving: Promise<void> = Promise.resolve()
const listeners = new Set<() => void>()
const notify = () => listeners.forEach(listener => listener())
const setStatus = (state: VaultStatus['state'], error = '') => { status = { state, error }; notify() }

const remembered = (list: Connection[]) => list.filter(entry => entry.remember && entry.via === 'token')
const plainOf = (list: Connection[]) => JSON.stringify(remembered(list).map(entry => ({ ...entry, remember: true })))

function read(): Connection[] {
  if (!userId) return []
  const session = parseConnections(sessionStorage.getItem(SESSION))
  const legacy = parseConnections(localStorage.getItem(LOCAL + userId))
  return merged([...session, ...legacy])
}

function write(list: Connection[]) {
  cache = list
  sessionStorage.setItem(SESSION, JSON.stringify(list.filter(entry => !entry.remember)))
  if (status.state === 'open') {
    localStorage.removeItem(LOCAL + userId)
    void persist()
  } else {
    // No open vault: a token remembered before the vault existed stays where it was until one opens.
    const kept = remembered(list)
    if (kept.length) localStorage.setItem(LOCAL + userId, JSON.stringify(kept))
    else localStorage.removeItem(LOCAL + userId)
  }
  notify()
}

async function vaultRequest(method: 'GET' | 'PUT' | 'DELETE', body?: Vault): Promise<{ status: number; vault: Vault | null }> {
  const response = await fetch('/api/installer/vault', { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : null })
  if (response.status === 204) return { status: 204, vault: null }
  const answer = await response.json().catch(() => ({})) as { vault?: Vault | null; error?: string }
  if (!response.ok && response.status !== 409) throw new Error(answer.error ?? 'Sinkronisasi token tidak bisa dihubungi. Coba lagi.')
  return { status: response.status, vault: answer.vault ?? null }
}

/** Adds what `vault` holds to the page's list (the newest token winning each account), with the key that opened it. */
async function take(vault: Vault, vaultKey: CryptoKey) {
  const inside = parseConnections(await openVault(vaultKey, userId, vault)).filter(entry => entry.via === 'token').map(entry => ({ ...entry, remember: true }))
  stored = vault
  key = vaultKey
  sealedPlain = plainOf(inside)
  status = { state: 'open', error: '' }
  write(merged([...cache, ...inside]))
}

/**
 * Writes the remembered tokens to the vault when they changed; one write at a time, merging when another device wrote.
 * With `next` (a new vault or passphrase) it writes even when nothing changed, and rejects for the caller to show;
 * otherwise a failure shows in the vault's status.
 */
function persist(next: { salt: string; iterations: number; key: CryptoKey } | null = null): Promise<void> {
  const run = saving.then(async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const target = next ?? (stored && key ? { salt: stored.salt, iterations: stored.iterations, key } : null)
      if (!target) return
      const plain = plainOf(cache)
      if (!next && plain === sealedPlain) return
      const data = await sealVault(target.key, userId, plain)
      const answer = await vaultRequest('PUT', { salt: target.salt, iterations: target.iterations, data, version: stored?.version ?? 0 })
      if (answer.status !== 409) {
        stored = answer.vault
        key = target.key
        sealedPlain = plain
        if (next) await saveVaultKey(userId, target.key)
        return
      }
      // Another device wrote first: take its tokens in (when this key still opens it), then write again.
      if (!answer.vault) {
        // Deleted from another device: what this tab remembered stays for the tab only.
        stored = null
        key = null
        sealedPlain = ''
        await dropVaultKey(userId)
        status = { state: 'none', error: 'Sinkronisasi dimatikan dari perangkat lain.' }
        write(cache.map(entry => ({ ...entry, remember: false })))
        return
      }
      try {
        await take(answer.vault, key ?? target.key)
      } catch (reason) {
        if (!(reason instanceof WrongPassphrase)) throw reason
        stored = answer.vault
        key = null
        await dropVaultKey(userId)
        setStatus('locked', 'Sandi sinkronisasi diganti dari perangkat lain. Masukkan sandi yang baru.')
        return
      }
    }
    throw new Error('Token terus berubah dari perangkat lain. Coba lagi.')
  })
  saving = run.catch(() => undefined)
  if (next) return run
  return run.catch(reason => { if (status.state === 'open') setStatus('open', reason instanceof Error ? reason.message : 'Token gagal disinkronkan.') })
}

async function loadVault(id: string) {
  try {
    const { vault } = await vaultRequest('GET')
    if (id !== userId) return
    stored = vault
    if (!vault) return setStatus('none')
    const saved = await loadVaultKey(id)
    if (saved) {
      try { return await take(vault, saved) } catch (reason) { if (!(reason instanceof WrongPassphrase)) throw reason; await dropVaultKey(id) }
    }
    setStatus('locked')
  } catch (reason) {
    if (id === userId) setStatus('error', reason instanceof Error ? reason.message : 'Sinkronisasi token tidak bisa dihubungi.')
  }
}

/** Opens the store for `id` (the signed-in member); a different member never sees another's tokens. */
export function openMember(id: string) {
  if (id === userId) return
  userId = id
  stored = null
  key = null
  sealedPlain = ''
  status = { state: 'loading', error: '' }
  cache = read()
  void loadVault(id)
}

export const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export const connections = () => cache
export const vaultStatus = () => status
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

/** Puts the token of `accountId` in the vault, or takes it out (it stays for this tab). API tokens only. */
export function rememberAccount(accountId: string, remember: boolean) {
  const found = connectionFor(accountId)
  if (!found || found.via !== 'token' || status.state !== 'open') return
  write(cache.map(entry => entry === found ? { ...entry, remember } : entry))
}

/** Makes the member's vault with `passphrase` and moves in the tokens remembered on this device before it existed. */
export async function createVault(passphrase: string) {
  const salt = newSalt()
  const vaultKey = await deriveVaultKey(passphrase, salt, VAULT_ITERATIONS)
  status = { state: 'open', error: '' }
  try {
    await persist({ salt, iterations: VAULT_ITERATIONS, key: vaultKey })
  } catch (reason) {
    setStatus('none')
    throw reason
  }
  // Open: the tokens remembered on this device before the vault leave localStorage.
  if (status.state === 'open') write(cache)
}

/** Opens the vault on this device; throws WrongPassphrase. */
export async function unlockVault(passphrase: string) {
  if (!stored) throw new Error('Sinkronisasi belum aktif.')
  const vaultKey = await deriveVaultKey(passphrase, stored.salt, stored.iterations)
  await take(stored, vaultKey)
  await saveVaultKey(userId, vaultKey)
}

/** Seals the vault again under a new passphrase (other devices then ask for it). */
export async function changeVaultPassphrase(passphrase: string) {
  if (status.state !== 'open') return
  const salt = newSalt()
  await persist({ salt, iterations: VAULT_ITERATIONS, key: await deriveVaultKey(passphrase, salt, VAULT_ITERATIONS) })
}

/** Removes the vault (a forgotten passphrase): its tokens open on no device any more; this tab keeps the ones it has. */
export async function resetVault() {
  await vaultRequest('DELETE')
  await dropVaultKey(userId)
  stored = null
  key = null
  sealedPlain = ''
  status = { state: 'none', error: '' }
  write(cache.map(entry => ({ ...entry, remember: false })))
}

/** At logout: this tab's tokens, the ones remembered on this device before the vault, and the vault's key here. */
export function forgetMember(id: string) {
  sessionStorage.removeItem(SESSION)
  localStorage.removeItem(LOCAL + id)
  void dropVaultKey(id)
  if (id === userId) { userId = ''; cache = []; stored = null; key = null; sealedPlain = ''; status = { state: 'loading', error: '' }; notify() }
}
