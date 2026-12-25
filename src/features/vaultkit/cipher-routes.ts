import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { isEncString, MAX_FOLDERS, MAX_ITEM_BYTES, MAX_ITEMS, type CipherRow, type ImportInput, type KnownRevision } from './contract'
import { bearerAccount, bearerOf, cipherData, cipherResponse, errorModel, jsonBody, limitedBody, tooLarge, unauthorized } from './http'
import type { Bulk } from './server'

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value)

/** Keys with a lowercase first letter, at every depth (`Login.Uris` → `login.uris`). Values are left as they are. */
export function camelKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(camelKeys)
  if (!isObject(value)) return value
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key.charAt(0).toLowerCase() + key.slice(1), camelKeys(inner)]))
}

/** The SDK's sealed form of an item (SPEC "What the web can read"): stored and returned, never opened here. */
function isSealed(value: unknown): boolean {
  if (typeof value !== 'string' || value.length > MAX_ITEM_BYTES) return false
  try {
    const blob = JSON.parse(value) as unknown
    return isObject(blob) && Number.isSafeInteger(blob.format_version) && isEncString(blob.wrapped_cek) && typeof blob.envelope === 'string' && /^[A-Za-z0-9+/=_-]+$/.test(blob.envelope)
  } catch { return false }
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
    if (!isEncString(cipher.data) && !isSealed(cipher.data)) return 'name tidak ada, dan data bukan EncString'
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

/**
 * The folders and items of an import (Bitwarden's `ciphers`, `folders`, `folderRelationships` by position), or why all of it is
 * refused. The reason names the item by its place and the field, never a value.
 */
export function importInput(body: Json | null): ImportInput | string {
  const { ciphers = [], folders = [], folderRelationships = [] } = body ? camelKeys({ ciphers: body.ciphers ?? body.Ciphers, folders: body.folders ?? body.Folders, folderRelationships: body.folderRelationships ?? body.FolderRelationships }) as Json : { ciphers: null }
  if (!Array.isArray(ciphers) || !Array.isArray(folders) || !Array.isArray(folderRelationships)) return 'Isi impor tidak valid.'
  if (ciphers.length > MAX_ITEMS) return `Impor paling banyak ${amount(MAX_ITEMS)} item.`
  const names = folders.map(folder => isObject(folder) ? folder.name : null)
  const wrongFolder = names.findIndex(name => !isEncString(name))
  if (wrongFolder >= 0) return `Folder ke-${wrongFolder + 1} tidak valid: nama tidak terenkripsi.`
  const folderAt = new Map<number, number>()
  for (const link of folderRelationships) {
    const [item, folder] = isObject(link) ? [link.key, link.value] : []
    if (!Number.isInteger(item) || !Number.isInteger(folder) || !(Number(item) in ciphers) || !(Number(folder) in names)) return 'Hubungan item dan folder tidak valid.'
    folderAt.set(Number(item), Number(folder))
  }
  const items: ImportInput['ciphers'] = []
  for (const [index, raw] of ciphers.entries()) {
    const cipher = cipherInput(isObject(raw) ? raw : null)
    if (typeof cipher === 'string') return `Item ke-${index + 1} tidak valid: ${cipher}.`
    if (cipher.organizationId) return 'Organisasi belum didukung.'
    const data = cipherData(cipher)
    if (data.length > MAX_ITEM_BYTES) return `Item ke-${index + 1} terlalu besar.`
    items.push({ folder: folderAt.get(index) ?? null, folderId: folderOf(cipher), data })
  }
  return { folders: names as string[], ciphers: items }
}

const amount = (n: number) => n.toLocaleString('id-ID')
export const FULL = `Brankas penuh: paling banyak ${amount(MAX_ITEMS)} item (sampah ikut dihitung) dan ${amount(MAX_FOLDERS)} folder. Tidak ada yang disimpan.`

// Shared by the cipher routes: create (`id` null) or replace one cipher from the client's JSON.
export async function saveCipher(c: Context<Env>, id: string | null) {
  const account = await bearerAccount(c)
  if (!account) return unauthorized(c)
  const json = await limitedBody(c)
  if (json === 'too-large') return tooLarge(c)
  const body = cipherInput(json)
  if (typeof body === 'string') return errorModel(c, `Item tidak valid: ${body}.`)
  if (body.organizationId) return errorModel(c, 'Organisasi belum didukung.')
  // The official server's rule: a client that says which revision it edited may not replace a newer one.
  const known = id === null ? null : knownRevision(body, false)
  if (typeof known === 'string') return errorModel(c, `Item tidak valid: ${known}.`)
  const row = await database(c.env).vaultkitSaveCipher(bearerOf(account), id, folderOf(body), cipherData(body), known)
  if (row === 'signed-out') return unauthorized(c)
  if (row === 'full') return errorModel(c, FULL)
  if (row === 'stale') return errorModel(c, 'Item ini sudah berubah di tempat lain, jadi tidak disimpan. Sinkronkan brankas, lalu edit lagi.')
  return row ? c.json(cipherResponse(row)) : errorModel(c, 'Item tidak ditemukan.', 404)
}

/** One change of many items (`{ ids }`). Answers the rows a restore gives back. */
export async function changeMany(c: Context<Env>, change: (body: Json) => Bulk | null) {
  const account = await bearerAccount(c)
  if (!account) return unauthorized(c)
  const body = camelKeys(await jsonBody(c) ?? {}) as Json
  const ids = body.ids
  if (!Array.isArray(ids) || ids.length > MAX_ITEMS || !ids.every(id => typeof id === 'string')) return errorModel(c, 'Daftar item tidak valid.')
  const what = change(body)
  if (!what) return errorModel(c, 'Folder tidak valid.')
  const rows = await database(c.env).vaultkitBulk(account.id, ids as string[], what)
  if (!rows) return errorModel(c, 'Folder tidak ditemukan.', 404)
  return what === 'restore' ? c.json(listOf(rows)) : c.body(null, 200)
}
export const listOf = (rows: CipherRow[]) => ({ data: rows.map(cipherResponse), object: 'list', continuationToken: null })
