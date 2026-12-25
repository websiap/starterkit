// The open vault, in this page's memory only: the user key and the opened list live in this module and nowhere else.
// Locking drops them, and every component that shows plaintext unmounts because it renders from this state.
import { useSyncExternalStore } from 'react'
import type { VaultStatus } from '@/features/vaultkit/contract'
import { request, RequestError } from '@/ui/shared'
import { unlockWith, encryptText, type VaultKey } from './crypto'
import { openFolder, openItem, sealForm, type Folder, type Form, type Item, type RawCipher, type RawFolder } from './items'

type Active = Extract<VaultStatus, { exists: true }>
export type OpenVault = { key: VaultKey; items: Item[]; folders: Folder[]; loadedAt: number }
/** `reason`: why it locked, when the person did not ask for it. */
export type VaultState = { vault: OpenVault | null; reason: 'idle' | 'session' | null }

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
channel?.addEventListener('message', event => { if (event.data === 'lock') drop(null) })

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

/** A call of the web vault. An ended session, or a vault that was turned off, locks it. */
async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  try { return await request<T>(`/api/vaultkit${path}`, method, body) } catch (error) {
    if (error instanceof RequestError && (error.status === 401 || error.status === 403)) drop(error.status === 401 ? 'session' : null)
    throw error
  }
}

type RawVault = { ciphers: RawCipher[]; folders: RawFolder[] }
async function load(key: VaultKey): Promise<OpenVault> {
  const raw = await api<RawVault>('/vault')
  const [items, folders] = await Promise.all([Promise.all(raw.ciphers.map(cipher => openItem(cipher, key))), Promise.all(raw.folders.map(folder => openFolder(folder, key)))])
  return { key, items, folders: sorted(folders), loadedAt: Date.now() }
}
const sorted = (folders: Folder[]) => [...folders].sort((a, b) => a.name.localeCompare(b.name, 'id', { sensitivity: 'base', numeric: true }))

/** The user key, for the right master password only; the server counts wrong ones. */
async function userKey(password: string, status: Active): Promise<VaultKey> {
  if (status.kdf.kdf !== 0) throw new Error('Brankas ini memakai Argon2id, yang belum bisa dibuka di web. Buka dengan aplikasi Bitwarden.')
  const unlocking = await unlockWith(password, status.email, status.kdf.kdfIterations)
  const { key } = await api<{ key: string }>('/unlock', 'POST', { masterPasswordHash: unlocking.hash })
  return unlocking.open(key).catch(() => { throw new Error('Kunci brankas tidak bisa dibuka. Coba lagi, atau pakai aplikasi Bitwarden.') })
}

export async function unlock(password: string, status: Active) {
  const vault = await load(await userKey(password, status))
  set({ vault, reason: null })
  watch()
}

/** Asks the master password again for an item that wants it (Bitwarden's re-prompt). Throws when it is wrong. */
export const confirmMasterPassword = async (password: string, status: Active) => { await userKey(password, status) }

const open = () => { if (!state.vault) throw new Error('Brankas terkunci. Buka lagi, lalu ulangi.'); return state.vault }
/** Changes the open vault; does nothing when it was locked (or opened anew) while a request ran. */
function change(key: VaultKey, update: (vault: OpenVault) => Partial<OpenVault>) {
  if (state.vault?.key === key) set({ ...state, vault: { ...state.vault, ...update(state.vault) } })
}

/** Fetches the vault again. Answers what is open afterwards. */
export async function reload(): Promise<OpenVault> {
  const before = open()
  const next = await load(before.key)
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
  const { key } = open()
  const body = await sealForm(raw, before, next, key)
  return put(raw
    ? await api<RawCipher>(`/ciphers/${raw.id}`, 'PUT', { ...body, lastKnownRevisionDate: raw.revisionDate })
    : await api<RawCipher>('/ciphers', 'POST', body), key)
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
  const { key } = open()
  const body = { name: await encryptText(name, key) }
  const folder = await openFolder(await api<RawFolder>(id ? `/folders/${id}` : '/folders', id ? 'PUT' : 'POST', body), key)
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
