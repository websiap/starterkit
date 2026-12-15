import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { isEncString } from './contract'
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

// Shared by the cipher routes: create (`id` null) or replace one cipher from the client's JSON.
export async function saveCipher(c: Context<Env>, id: string | null) {
  const account = await bearerAccount(c)
  if (!account) return unauthorized(c)
  const body = cipherInput(await jsonBody(c))
  if (typeof body === 'string') return errorModel(c, `Item tidak valid: ${body}.`)
  if (body.organizationId) return errorModel(c, 'Organisasi belum didukung.')
  const folderId = typeof body.folderId === 'string' && body.folderId ? body.folderId : null
  const row = await database(c.env).vaultkitSaveCipher(account.id, id, folderId, cipherData(body))
  return row ? c.json(cipherResponse(row)) : errorModel(c, 'Item tidak ditemukan.', 404)
}
