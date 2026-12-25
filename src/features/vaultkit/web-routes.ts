import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { cipherInput, folderOf, FULL, knownRevision } from './cipher-routes'
import { isEncString, type WebRefusal } from './contract'
import { cipherData, cipherResponse, folderResponse, jsonBody } from './http'

// Helpers of the web vault's session routes (/api/vaultkit/**): cookie session, items in Bitwarden's JSON shape, and
// errors as the starter's pages show them (`{ error }`).

const REFUSED = {
  'no-vault': ['Brankas belum diaktifkan.', 404],
  disabled: ['Brankas ini dinonaktifkan.', 403],
  missing: ['Data tidak ditemukan. Mungkin sudah dihapus dari tempat lain.', 404],
  stale: ['Item ini sudah berubah di tempat lain sejak Anda membukanya, jadi perubahan Anda belum disimpan.', 409],
  'not-trashed': ['Pindahkan item ke sampah dulu sebelum menghapusnya selamanya.', 409],
  relock: ['Master password atau kunci brankas ini sudah diganti di tempat lain. Buka lagi brankasnya, lalu ulangi.', 409],
  full: [FULL, 409],
} as const satisfies Record<WebRefusal, readonly [string, number]>

export const refused = (c: Context<Env>, why: WebRefusal) => c.json({ error: REFUSED[why][0], ...(why === 'relock' ? { relock: true } : {}) }, REFUSED[why][1])
/** The stamp the browser opened the vault with (SPEC "The vault's stamp"); a page that sends none must open it again. */
export const stampOf = (c: Context<Env>) => c.req.header('X-Vault-Stamp') ?? ''
export const invalid = (c: Context<Env>, error: string) => c.json({ error }, 400)

/** Creates (`id` null) or replaces an item; a replacement must name the revision it was edited from. */
export async function saveWebCipher(c: Context<Env>, id: string | null) {
  const body = cipherInput(await jsonBody(c))
  if (typeof body === 'string') return invalid(c, `Item tidak valid: ${body}.`)
  if (!isEncString(body.name)) return invalid(c, 'Item tidak valid: nama tidak terenkripsi.')
  const known = id === null ? null : knownRevision(body, true) ?? 'lastKnownRevisionDate tidak ada'
  if (typeof known === 'string') return invalid(c, `Item tidak valid: ${known}.`)
  const row = await database(c.env).vaultkitWebSaveCipher(c.get('user').id, stampOf(c), id, folderOf(body), cipherData(body), known)
  return typeof row === 'string' ? refused(c, row) : c.json(cipherResponse(row))
}

export async function moveWebCipher(c: Context<Env>, trashed: boolean) {
  const row = await database(c.env).vaultkitWebTrashCipher(c.get('user').id, c.req.param('id')!, trashed)
  return typeof row === 'string' ? refused(c, row) : c.json(cipherResponse(row))
}

export async function saveWebFolder(c: Context<Env>, id: string | null) {
  const name = (await jsonBody(c))?.name
  if (!isEncString(name)) return invalid(c, 'Nama folder tidak valid.')
  const row = await database(c.env).vaultkitWebSaveFolder(c.get('user').id, stampOf(c), id, name)
  return typeof row === 'string' ? refused(c, row) : c.json(folderResponse(row))
}
