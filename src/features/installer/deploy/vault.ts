// The token vault's cryptography, in the browser (docs/installer/accounts-usage-vault.md). A passphrase the server
// never sees gives an AES-256-GCM key (PBKDF2-SHA-256); the member's remembered connections are sealed with it, the
// member id as additional data, so a vault copied onto another member does not open. Stored form: `v1:<iv>:<ciphertext>`.
// The key, once derived, is kept in IndexedDB as a non-extractable CryptoKey until logout.
import type { Vault } from '../contract'

export const VAULT_ITERATIONS = 600_000
export const MIN_PASSPHRASE = 10

function toBase64(bytes: Uint8Array) {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}
const fromBase64 = (text: string) => Uint8Array.from(atob(text), char => char.charCodeAt(0))
const additional = (userId: string) => new TextEncoder().encode(`installer-vault:${userId}`)

export const newSalt = () => toBase64(crypto.getRandomValues(new Uint8Array(16)))

export async function deriveVaultKey(passphrase: string, salt: string, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: fromBase64(salt), iterations }, material,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

/** `plain` sealed for `userId`. */
export async function sealVault(key: CryptoKey, userId: string, plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: additional(userId) }, key, new TextEncoder().encode(plain))
  return `v1:${toBase64(iv)}:${toBase64(new Uint8Array(sealed))}`
}

/** What `vault` holds; throws `WrongPassphrase` when `key` does not open it (or it was sealed for someone else). */
export async function openVault(key: CryptoKey, userId: string, vault: Pick<Vault, 'data'>): Promise<string> {
  const [, iv, data] = vault.data.split(':')
  let plain: ArrayBuffer
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(iv!), additionalData: additional(userId) }, key, fromBase64(data!))
  } catch {
    throw new WrongPassphrase()
  }
  return new TextDecoder().decode(plain)
}

export class WrongPassphrase extends Error {
  constructor() { super('Sandi sinkronisasi salah.') }
}

// The derived key per member, in IndexedDB (a CryptoKey cannot go into localStorage). Removed at logout.
const DATABASE = 'installer-vault'
const STORE = 'keys'

function store<T>(mode: IDBTransactionMode, run: (keys: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(undefined)
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(DATABASE, 1)
    opening.onupgradeneeded = () => opening.result.createObjectStore(STORE)
    opening.onerror = () => reject(opening.error)
    opening.onsuccess = () => {
      const database = opening.result
      const request = run(database.transaction(STORE, mode).objectStore(STORE))
      request.onsuccess = () => { database.close(); resolve(request.result) }
      request.onerror = () => { database.close(); reject(request.error) }
    }
  })
}

export const loadVaultKey = (userId: string) =>
  store<CryptoKey | undefined>('readonly', keys => keys.get(userId)).then(key => key instanceof CryptoKey ? key : null, () => null)
export const saveVaultKey = (userId: string, key: CryptoKey) => store('readwrite', keys => keys.put(key, userId)).catch(() => undefined)
export const dropVaultKey = (userId: string) => store('readwrite', keys => keys.delete(userId)).catch(() => undefined)
