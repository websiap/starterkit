// Items of the vault in the browser: opens Bitwarden's cipher JSON with the user key and turns a form back into it. An
// edit starts from the JSON the server gave and replaces only the values that changed, so everything the web does not
// show (passkeys, custom fields, match settings, fields it does not know) keeps its bytes.
import { TRASH_MS } from '@/features/vaultkit/contract'
import { decryptText, decryptWith, encryptText, sha256B64, vaultKey, type VaultKey } from './crypto'

export type Json = Record<string, unknown>
export type RawCipher = Json & {
  id: string; type: number; folderId: string | null; favorite: boolean; reprompt: number; revisionDate: string; deletedDate: string | null
}
export type RawFolder = { id: string; name: string }

export const LOGIN = 1
export const NOTE = 2
export const CARD = 3
export const IDENTITY = 4
export const SSH = 5

/** One value of a type: its key inside the type's object, how it is shown, and whether it starts hidden. */
export type Field = { key: string; label: string; secret?: boolean; inputMode?: 'numeric' | 'email' | 'tel' }
type Kind = { label: string; part: string; fields: Field[]; editable: boolean }

/** The types the web shows in full. `part` is the type's object in the JSON. Notes sit beside it, in every type. */
export const KINDS: Record<number, Kind> = {
  [LOGIN]: { label: 'Login', part: 'login', editable: true, fields: [
    { key: 'username', label: 'Nama pengguna' }, { key: 'password', label: 'Kata sandi', secret: true }, { key: 'totp', label: 'Kunci autentikator (TOTP)', secret: true },
  ] },
  [NOTE]: { label: 'Catatan aman', part: 'secureNote', editable: true, fields: [] },
  [CARD]: { label: 'Kartu', part: 'card', editable: true, fields: [
    { key: 'cardholderName', label: 'Nama di kartu' }, { key: 'number', label: 'Nomor kartu', secret: true, inputMode: 'numeric' }, { key: 'brand', label: 'Merek (Visa, Mastercard, …)' },
    { key: 'expMonth', label: 'Bulan kedaluwarsa', inputMode: 'numeric' }, { key: 'expYear', label: 'Tahun kedaluwarsa', inputMode: 'numeric' }, { key: 'code', label: 'Kode keamanan (CVV)', secret: true, inputMode: 'numeric' },
  ] },
  [IDENTITY]: { label: 'Identitas', part: 'identity', editable: true, fields: [
    { key: 'title', label: 'Sapaan' }, { key: 'firstName', label: 'Nama depan' }, { key: 'middleName', label: 'Nama tengah' }, { key: 'lastName', label: 'Nama belakang' },
    { key: 'username', label: 'Nama pengguna' }, { key: 'company', label: 'Perusahaan' }, { key: 'email', label: 'Email', inputMode: 'email' }, { key: 'phone', label: 'Telepon', inputMode: 'tel' },
    { key: 'ssn', label: 'Nomor identitas (NIK)', secret: true }, { key: 'passportNumber', label: 'Nomor paspor', secret: true }, { key: 'licenseNumber', label: 'Nomor SIM', secret: true },
    { key: 'address1', label: 'Alamat 1' }, { key: 'address2', label: 'Alamat 2' }, { key: 'address3', label: 'Alamat 3' }, { key: 'city', label: 'Kota' },
    { key: 'state', label: 'Provinsi' }, { key: 'postalCode', label: 'Kode pos', inputMode: 'numeric' }, { key: 'country', label: 'Negara' },
  ] },
  // Only its name, notes, folder, and favourite are edited here; the key pair stays as it is.
  [SSH]: { label: 'Kunci SSH', part: 'sshKey', editable: false, fields: [
    { key: 'privateKey', label: 'Kunci privat', secret: true }, { key: 'publicKey', label: 'Kunci publik' }, { key: 'keyFingerprint', label: 'Sidik jari' },
  ] },
}

export const OTHER: [part: string, label: string][] = [['bankAccount', 'Rekening bank'], ['passport', 'Paspor'], ['driversLicense', 'SIM']]
export const kindLabel = (raw: RawCipher) => KINDS[raw.type]?.label ?? OTHER.find(([part]) => raw[part])?.[1] ?? 'Jenis lain'

/** An item in the list. `problem`: why the web cannot read it (it is listed, and never saved over). */
export type Item = { raw: RawCipher; name: string; username: string; websites: string[]; problem: string | null }

export const isObject = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value)
export const objects = (value: unknown): Json[] => Array.isArray(value) ? value.filter(isObject) : []
export const has = (value: unknown) => value !== null && value !== undefined && value !== ''

/** The key of an item's values: its own (wrapped by the user key) or, without one, the user key. */
export async function keyOf(raw: RawCipher, userKey: VaultKey): Promise<VaultKey> {
  return has(raw.key) ? vaultKey(await decryptWith(String(raw.key), userKey)) : userKey
}
const text = async (value: unknown, key: VaultKey) => has(value) ? decryptText(String(value), key) : ''

/** Opens what the list shows and searches: name, username, websites. */
export async function openItem(raw: RawCipher, userKey: VaultKey): Promise<Item> {
  const unreadable = (problem: string): Item => ({ raw, name: 'Item tidak terbaca', username: '', websites: [], problem })
  // The official clients' sealed format: everything in `data`, nothing beside it (SPEC "What the web can read").
  if (!has(raw.name)) return unreadable(has(raw.data) ? 'Item ini disimpan dengan format baru Bitwarden yang belum bisa dibuka di web.' : 'Item ini tidak punya nama yang terenkripsi.')
  try {
    const key = await keyOf(raw, userKey)
    const name = await text(raw.name, key)
    const login = isObject(raw.login) ? raw.login : {}
    // A broken username or website does not hide the name; opening the item says what is wrong.
    const soft = (value: unknown) => text(value, key).catch(() => '')
    const websites = (await Promise.all(objects(login.uris).map(uri => soft(uri.uri)))).filter(Boolean)
    return { raw, name: name || '(tanpa nama)', username: await soft(login.username), websites, problem: null }
  } catch {
    return unreadable('Kunci atau isi item ini tidak cocok dengan brankas Anda.')
  }
}

/** What a person edits. `from` is a website's place in the original item, null for a new one. */
export type Form = {
  type: number; name: string; notes: string; folderId: string | null; favorite: boolean
  values: Record<string, string>; websites: { from: number | null; uri: string }[]
}
export type CustomField = { name: string; value: string; kind: number }
export type Detail = {
  form: Form
  custom: CustomField[]
  passkeys: number
  history: { password: string; date: string }[]
  /** Why this item cannot be edited here, or null. */
  locked: string | null
}

export const emptyForm = (type: number): Form => ({
  type, name: '', notes: '', folderId: null, favorite: false,
  values: Object.fromEntries(KINDS[type]!.fields.map(field => [field.key, ''])), websites: type === LOGIN ? [{ from: null, uri: '' }] : [],
})

/** Opens every value of an item. A value that fails shows as such, and the item is not editable: saving could lose it. */
export async function openDetail(raw: RawCipher, userKey: VaultKey): Promise<Detail> {
  const key = await keyOf(raw, userKey)
  let failed = false
  const read = (value: unknown) => text(value, key).catch(() => { failed = true; return '(tidak terbaca)' })
  const kind = KINDS[raw.type]
  const part = kind && isObject(raw[kind.part]) ? raw[kind.part] as Json : {}
  const values: Record<string, string> = {}
  for (const field of kind?.fields ?? []) values[field.key] = await read(part[field.key])
  const websites = await Promise.all(objects(part.uris).map(async (uri, from) => ({ from, uri: await read(uri.uri) })))
  const custom = await Promise.all(objects(raw.fields).map(async field => ({ name: await read(field.name), value: await read(field.value), kind: Number(field.type) })))
  const history = await Promise.all(objects(raw.passwordHistory).map(async old => ({ password: await read(old.password), date: String(old.lastUsedDate ?? '') })))
  const form: Form = { type: raw.type, name: await read(raw.name), notes: await read(raw.notes), folderId: raw.folderId, favorite: raw.favorite, values, websites }
  const locked = !kind ? 'Jenis item ini belum bisa dilihat lengkap atau diedit di web. Buka di aplikasi Bitwarden.'
    : failed ? 'Sebagian isi item ini tidak terbaca, jadi tidak bisa diedit di web.'
      // Both formats at once: clients read `data` first, so changing only the fields would be lost or disagree with it.
      : has(raw.data) ? 'Item ini memakai format baru Bitwarden, jadi tidak bisa diedit di web.'
        : null
  return { form, custom, passkeys: objects(part.fido2Credentials).length, history, locked }
}

/** Bitwarden's own limit of remembered passwords. */
const MAX_HISTORY = 5

/**
 * The JSON to save for `next`: a new item when `raw` is null, else `raw` with only what differs from `before` encrypted
 * again, under the item's own key. The caller sends it with the revision it read.
 */
export async function sealForm(raw: RawCipher | null, before: Form | null, next: Form, userKey: VaultKey, now = new Date()): Promise<Json> {
  const kind = KINDS[next.type]!
  // A new item uses the user key, which every client reads; one that has its own key keeps it.
  const key = raw ? await keyOf(raw, userKey) : userKey
  const body: Json = raw ? structuredClone(raw) : { type: next.type, reprompt: 0, fields: null, passwordHistory: null, key: null }
  const seal = async (value: string) => value === '' ? null : encryptText(value, key)
  if (next.name !== before?.name) body.name = await seal(next.name)
  if (next.notes !== (before?.notes ?? '')) body.notes = await seal(next.notes)
  else if (!raw) body.notes = null
  body.folderId = next.folderId
  body.favorite = next.favorite

  const part: Json = isObject(body[kind.part]) ? body[kind.part] as Json : next.type === NOTE ? { type: 0 } : {}
  body[kind.part] = part
  if (!kind.editable) return body
  for (const { key: name } of kind.fields) {
    const value = next.values[name] ?? ''
    if (raw && value === (before?.values[name] ?? '')) continue
    if (raw && next.type === LOGIN && name === 'password') {
      // As the official clients do: the old password, still encrypted with the same key, goes to the history.
      if (has(part.password)) body.passwordHistory = [{ password: part.password, lastUsedDate: now.toISOString() }, ...objects(body.passwordHistory)].slice(0, MAX_HISTORY)
      part.passwordRevisionDate = now.toISOString()
    }
    part[name] = await seal(value)
  }
  if (next.type === LOGIN) await sealWebsites(part, before, next, key)
  return body
}

async function sealWebsites(login: Json, before: Form | null, next: Form, key: VaultKey) {
  const wanted = next.websites.map(site => ({ ...site, uri: site.uri.trim() })).filter(site => site.uri !== '')
  const same = before && wanted.length === before.websites.length && wanted.every((site, i) => site.from === before.websites[i]!.from && site.uri === before.websites[i]!.uri)
  if (same) return
  const old = objects(login.uris)
  const uris = await Promise.all(wanted.map(async ({ from, uri }) => {
    const original = from === null ? undefined : old[from]
    if (original && before?.websites.find(site => site.from === from)?.uri === uri) return original
    // Clients drop a website whose checksum does not match when the item has its own key.
    return { match: null, ...original, uri: await encryptText(uri, key), uriChecksum: await encryptText(await sha256B64(uri), key) }
  }))
  // Some clients repeat the first website in `login.uri`.
  if (has(login.uri) && login.uri === old[0]?.uri) login.uri = uris[0]?.uri ?? null
  login.uris = uris.length ? uris : null
}

export type Folder = { id: string; name: string; readable: boolean }
export async function openFolder(raw: RawFolder, userKey: VaultKey): Promise<Folder> {
  try { return { id: raw.id, name: await decryptText(raw.name, userKey), readable: true } }
  catch { return { id: raw.id, name: 'Folder tidak terbaca', readable: false } }
}

export type Filter = { query: string; type: number | 'other' | null; folder: string | 'none' | null; favorite: boolean; trash: boolean }
/** The items a filter leaves, by name. Unreadable ones pass every type and folder they belong to. */
export function filterItems(items: Item[], filter: Filter): Item[] {
  const words = filter.query.toLowerCase().split(/\s+/).filter(Boolean)
  return items.filter(({ raw, name, username, websites }) => {
    const haystack = [name, username, ...websites].join('\n').toLowerCase()
    return (raw.deletedDate !== null) === filter.trash
      && (filter.type === null || (filter.type === 'other' ? !KINDS[raw.type] : raw.type === filter.type))
      && (filter.folder === null || (filter.folder === 'none' ? raw.folderId === null : raw.folderId === filter.folder))
      && (!filter.favorite || raw.favorite)
      && words.every(word => haystack.includes(word))
  }).sort((a, b) => a.name.localeCompare(b.name, 'id', { sensitivity: 'base', numeric: true }))
}

/** Whole days before the server deletes an item in the trash for good (SPEC "Trash"); 0 means at the next cleanup. */
export const trashDaysLeft = (deletedDate: string, now = Date.now()) => Math.max(0, Math.ceil((Date.parse(deletedDate) + TRASH_MS - now) / 86_400_000))

/** A website as a link to open, only for http and https (`example.com` counts as https). */
export function websiteLink(uri: string): string | null {
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(uri) && !/^[^/]+:\d+(\/|$)/.test(uri) ? uri : `https://${uri}`
  try {
    const url = new URL(candidate)
    const web = url.protocol === 'https:' || url.protocol === 'http:'
    return web && (url.hostname.includes('.') || url.hostname === 'localhost') ? url.href : null
  } catch { return null }
}
