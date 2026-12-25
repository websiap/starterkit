import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { isEncString, type KnownRevision } from './contract'
import { bearerAccount, cipherData, cipherResponse, errorModel, jsonBody, unauthorized } from './http'

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value)

/** Keys with a lowercase first letter, at every depth (`Login.Uris` → `login.uris`). Values are left as they are. */
function camelKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(camelKeys)
  if (!isObject(value)) return value
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key.charAt(0).toLowerCase() + key.slice(1), camelKeys(inner)]))
}

/**
 * The cipher in a client's JSON, in camelCase, or why it is refused. Clients differ (NodeWarden notes): some wrap it in
 * `cipher` or `Cipher`, some send PascalCase fields or the type as a string. The reason names the field, never its value.
 */
export function cipherInput(body: Json | null): Json | string {
  if (!body) return 'body bukan objek JSON'
  const inner = body.cipher ?? body.Cipher
  const cipher = camelKeys(isObject(inner) ? inner : body) as Json
  // Newer clients (bitwarden/android CipherJsonRequest) may leave `name` null and send the cipher as an encrypted `data`.
  if (cipher.name === undefined || cipher.name === null) {
    if (!isEncString(cipher.data)) return 'name tidak ada, dan data bukan EncString'
  } else if (!isEncString(cipher.name)) return `name bukan EncString (${typeof cipher.name}, ${String(cipher.name).length} karakter)`
  const type = typeof cipher.type === 'string' && /^\d+$/.test(cipher.type) ? Number(cipher.type) : cipher.type
  if (typeof type !== 'number' || !Number.isSafeInteger(type)) return `type harus angka (diterima ${typeof cipher.type})`
  return { ...cipher, type }
}

export const folderOf = (body: Json) => typeof body.folderId === 'string' && body.folderId ? body.folderId : null

/** The revision the body says it was edited from (`lastKnownRevisionDate`), null without one, or why it is refused. */
export function knownRevision(body: Json, exact: boolean): KnownRevision | string | null {
  const value = body.lastKnownRevisionDate
  if (value === undefined || value === null) return null
  const date = typeof value === 'string' ? Date.parse(value) : NaN
  return Number.isNaN(date) ? 'lastKnownRevisionDate bukan tanggal' : { date, exact }
}

// Shared by the cipher routes: create (`id` null) or replace one cipher from the client's JSON.
export async function saveCipher(c: Context<Env>, id: string | null) {
  const account = await bearerAccount(c)
  if (!account) return unauthorized(c)
  const body = cipherInput(await jsonBody(c))
  if (typeof body === 'string') return errorModel(c, `Item tidak valid: ${body}.`)
  if (body.organizationId) return errorModel(c, 'Organisasi belum didukung.')
  // The official server's rule: a client that says which revision it edited may not replace a newer one.
  const known = id === null ? null : knownRevision(body, false)
  if (typeof known === 'string') return errorModel(c, `Item tidak valid: ${known}.`)
  const row = await database(c.env).vaultkitSaveCipher(account.id, id, folderOf(body), cipherData(body), known)
  if (row === 'stale') return errorModel(c, 'Item ini sudah berubah di tempat lain, jadi tidak disimpan. Sinkronkan brankas, lalu edit lagi.')
  return row ? c.json(cipherResponse(row)) : errorModel(c, 'Item tidak ditemukan.', 404)
}
