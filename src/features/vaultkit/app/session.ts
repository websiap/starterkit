// The open vault, in this page's memory only: the user key and the opened list live in this module and nowhere else.
// Locking drops them, and every component that shows plaintext unmounts because it renders from this state.
import { useSyncExternalStore } from 'react'
import type { VaultStatus } from '@/features/vaultkit/contract'
import { RequestError, send } from '@/ui/shared'
import { DEFAULT_ITERATIONS, unlockWith, encryptText, type VaultKey } from './crypto'
import { openFolder, openItem, sealForm, type Folder, type Form, type Item, type RawCipher, type RawFolder } from './items'

/** `stamp`: the vault's security stamp when it was opened. Every write names it, so nothing sealed with a replaced key is stored. */
export type OpenVault = { key: VaultKey; stamp: string; items: Item[]; folders: Folder[]; loadedAt: number }
/** `reason`: why it locked, when the person did not ask for it. */
export type VaultState = { vault: OpenVault | null; reason: 'idle' | 'session' | 'changed' | null }

let state: VaultState = { vault: null, reason: null }
const listeners = new Set<() => void>()
const set = (next: VaultState) => { state = next; for (const listener of listeners) listener() }
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export const useVault = () => useSyncExternalStore(subscribe, () => state)

// ---- Lock ----

const AUTOLOCK_KEY = 'vaultkit:autolock'
export const AUTOLOCK_MINUTES = [1, 5, 15, 30, 60]
const DEFAULT_MINUTES = 5
/** Minutes without activity before the vault locks: a preference of this browser, not a secret. */
export function autolockMinutes(): number {
  try { const saved = Number(localStorage.getItem(AUTOLOCK_KEY)); return AUTOLOCK_MINUTES.includes(saved) ? saved : DEFAULT_MINUTES } catch { return DEFAULT_MINUTES }
}
export function setAutolockMinutes(minutes: number) {
  try { localStorage.setItem(AUTOLOCK_KEY, String(minutes)) } catch { /* private mode: the default stays */ }
}

const channel = typeof BroadcastChannel === 'undefined' || typeof window === 'undefined' ? null : new BroadcastChannel('vaultkit')
let stopWatching = () => {}

function drop(reason: VaultState['reason']) {
  stopWatching()
  if (state.vault || state.reason !== reason) set({ vault: null, reason })
}
/** Locks the vault here and in this browser's other tabs. */
export function lock() { drop(null); channel?.postMessage('lock') }
channel?.addEventListener('message', event => { if (event.data === 'lock') drop(null); if (event.data === 'changed') drop('changed') })

/** Locks after inactivity. The clock is compared, not a timer trusted: time asleep counts. */
function watch() {
  stopWatching()
  let last = Date.now()
  const expired = () => Date.now() - last >= autolockMinutes() * 60_000
  const check = () => { if (expired()) drop('idle') }
  const active = () => { if (expired()) drop('idle'); else last = Date.now() }
  const leave = () => drop(null) // also before the browser keeps the page for its Back button
  const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const
  for (const name of events) window.addEventListener(name, active, { capture: true, passive: true })
  document.addEventListener('visibilitychange', check)
  window.addEventListener('focus', check)
  window.addEventListener('pagehide', leave)
  const timer = setInterval(check, 1000)
  stopWatching = () => {
    for (const name of events) window.removeEventListener(name, active, { capture: true })
    document.removeEventListener('visibilitychange', check)
    window.removeEventListener('focus', check)
    window.removeEventListener('pagehide', leave)
    clearInterval(timer)
    stopWatching = () => {}
  }
}

// ---- Server ----

/**
 * A call of the web vault. An ended session, a vault that was turned off, or a replaced master password or key locks it. `stamp`
 * comes from the same open vault as the key that sealed `body`.
 */
async function api<T>(path: string, method = 'GET', body?: unknown, stamp?: string): Promise<T> {
  const form = body instanceof FormData
  const response = await send(`/api/vaultkit${path}`, {
    method, headers: { ...(form ? {} : { 'Content-Type': 'application/json' }), ...(stamp ? { 'X-Vault-Stamp': stamp } : {}) },
    body: body === undefined ? undefined : form ? body : JSON.stringify(body),
  })
  const data = await response.json().catch(() => undefined) as (T & { error?: string; relock?: boolean }) | undefined
  if (response.ok && data !== undefined) return data
  if (response.status === 401 || response.status === 403) drop(response.status === 401 ? 'session' : null)
  if (data?.relock) drop('changed')
  throw new RequestError(data?.error || 'Permintaan gagal. Coba lagi.', response.status, data ?? {})
}

type RawVault = { stamp: string; ciphers: RawCipher[]; folders: RawFolder[] }
async function load({ key, stamp }: Pick<OpenVault, 'key' | 'stamp'>): Promise<OpenVault> {
  const raw = await api<RawVault>('/vault')
  if (raw.stamp !== stamp) { drop('changed'); throw new Error('Master password atau kunci brankas ini baru saja diganti. Buka lagi brankasnya.') }
  const [items, folders] = await Promise.all([Promise.all(raw.ciphers.map(cipher => openItem(cipher, key))), Promise.all(raw.folders.map(folder => openFolder(folder, key)))])
  return { key, stamp, items, folders: sorted(folders), loadedAt: Date.now() }
}
const sorted = (folders: Folder[]) => [...folders].sort((a, b) => a.name.localeCompare(b.name, 'id', { sensitivity: 'base', numeric: true }))

/** The user key, for the right master password only; the server counts wrong ones. The KDF is asked anew: another device may have changed it. */
async function userKey(password: string): Promise<Pick<OpenVault, 'key' | 'stamp'>> {
  const status = await api<VaultStatus>('/status')
  if (!status.exists) throw new Error('Brankas belum diaktifkan.')
  if (status.kdf.kdf !== 0) throw new Error('Brankas ini memakai Argon2id, yang belum bisa dibuka di web. Buka dengan aplikasi Bitwarden.')
  const unlocking = await unlockWith(password, status.email, status.kdf.kdfIterations)
  const { key, stamp } = await api<{ key: string; stamp: string }>('/unlock', 'POST', { masterPasswordHash: unlocking.hash })
  return { stamp, key: await unlocking.open(key).catch(() => { throw new Error('Kunci brankas tidak bisa dibuka. Coba lagi, atau pakai aplikasi Bitwarden.') }) }
}

export async function unlock(password: string) {
  const vault = await load(await userKey(password))
  set({ vault, reason: null })
  watch()
}

/** Asks the master password again for an item that wants it (Bitwarden's re-prompt). Throws when it is wrong. */
export const confirmMasterPassword = async (password: string) => { await userKey(password) }

/** The vault as it is on the server now, for the right master password only (an export). The open one stays as it is. */
export const openFresh = async (password: string): Promise<OpenVault> => load(await userKey(password))

/** Whether a failed call may still have been done by the server: no answer, or not one from the app. */
export const unanswered = (error: unknown) => error instanceof TypeError || error instanceof RequestError && error.status >= 500

/**
 * Changes the master password; the user key stays, so the open vault stays open here. Other tabs lock. Throws when the old
 * password still counts; `unsure` when no answer came and the check afterwards failed too.
 */
export async function changeMasterPassword(current: string, next: string): Promise<'changed' | 'unsure'> {
  const { key, stamp } = open()
  const status = await api<VaultStatus>('/status')
  if (!status.exists || status.kdf.kdf !== 0) throw new Error('Master password brankas ini hanya bisa diganti di aplikasi Bitwarden.')
  const unlocking = await unlockWith(current, status.email, status.kdf.kdfIterations)
  const now = await api<{ key: string; stamp: string }>('/unlock', 'POST', { masterPasswordHash: unlocking.hash }).catch(error => {
    throw error instanceof RequestError && error.status === 400 ? new Error('Master password sekarang salah.') : error
  })
  const kdfIterations = Math.max(status.kdf.kdfIterations, DEFAULT_ITERATIONS)
  const wrapped = await unlocking.rewrap(now.key, next, kdfIterations)
  let changed: string
  try {
    changed = (await api<{ stamp: string }>('/password', 'POST', { currentPasswordHash: unlocking.hash, newPasswordHash: wrapped.hash, kdfIterations, key: wrapped.key }, stamp)).stamp
  } catch (error) {
    if (!unanswered(error)) throw error
    // Ask the server which password counts, instead of guessing.
    try { changed = (await api<{ stamp: string }>('/unlock', 'POST', { masterPasswordHash: wrapped.hash })).stamp } catch (second) {
      if (second instanceof RequestError && second.status === 400) throw new Error('Koneksi terputus, dan master password belum berganti. Yang lama masih berlaku. Coba lagi.')
      return 'unsure'
    }
  }
  change(key, () => ({ stamp: changed }))
  channel?.postMessage('changed')
  return 'changed'
}

const open = () => { if (!state.vault) throw new Error('Brankas terkunci. Buka lagi, lalu ulangi.'); return state.vault }
/** Changes the open vault; does nothing when it was locked (or opened anew) while a request ran. */
function change(key: VaultKey, update: (vault: OpenVault) => Partial<OpenVault>) {
  if (state.vault?.key === key) set({ ...state, vault: { ...state.vault, ...update(state.vault) } })
}

/** Fetches the vault again. Answers what is open afterwards. */
export async function reload(): Promise<OpenVault> {
  const before = open()
  const next = await load(before)
  // A save that finished meanwhile is newer than what this answer holds: keep it, the next reload catches up.
  if (state.vault === before) change(before.key, () => next)
  return open()
}

async function put(raw: RawCipher, key: VaultKey) {
  const item = await openItem(raw, key)
  change(key, vault => ({ items: [...vault.items.filter(other => other.raw.id !== raw.id), item] }))
  return item
}

/** Saves a form as a new item (`raw` null) or over the revision that was opened. */
export async function saveItem(raw: RawCipher | null, before: Form | null, next: Form): Promise<Item> {
  const { key, stamp } = open()
  const body = await sealForm(raw, before, next, key)
  return put(raw
    ? await api<RawCipher>(`/ciphers/${raw.id}`, 'PUT', { ...body, lastKnownRevisionDate: raw.revisionDate }, stamp)
    : await api<RawCipher>('/ciphers', 'POST', body, stamp), key)
}

export async function moveItem(id: string, to: 'trash' | 'restore') {
  const { key } = open()
  await put(await api<RawCipher>(`/ciphers/${id}/${to}`, 'PUT', {}), key)
}

export async function deleteItem(id: string) {
  const { key } = open()
  await api(`/ciphers/${id}`, 'DELETE')
  change(key, vault => ({ items: vault.items.filter(item => item.raw.id !== id) }))
}

export async function saveFolder(id: string | null, name: string) {
  const { key, stamp } = open()
  const body = { name: await encryptText(name, key) }
  const folder = await openFolder(await api<RawFolder>(id ? `/folders/${id}` : '/folders', id ? 'PUT' : 'POST', body, stamp), key)
  change(key, vault => ({ folders: sorted([...vault.folders.filter(other => other.id !== folder.id), folder]) }))
}

export async function deleteFolder(id: string) {
  const { key } = open()
  await api(`/folders/${id}`, 'DELETE')
  change(key, vault => ({
    folders: vault.folders.filter(folder => folder.id !== id),
    items: vault.items.map(item => item.raw.folderId === id ? { ...item, raw: { ...item.raw, folderId: null } } : item),
  }))
}

/** Stores a sealed import in one write; `opened` is the vault whose key sealed it. The list is loaded again by the caller. */
export async function sendImport(body: unknown, opened: OpenVault) {
  const form = new FormData()
  form.set('data', new File([JSON.stringify(body)], 'import.json', { type: 'application/json' }))
  return api<{ ciphers: number; folders: number }>('/import', 'POST', form, opened.stamp)
}
