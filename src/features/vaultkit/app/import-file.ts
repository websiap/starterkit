// Reads an import file in the browser: Bitwarden JSON (plain or with a file password), Bitwarden CSV, and the CSV of browsers.
// Nothing here talks to the server; the plaintext stays in this page's memory. Errors are shown to the person as they are.
import { decryptText, encryptText, makeFileKey, type VaultKey } from './crypto'
import { parseCsv, type CsvRow } from './csv'
import { has, isObject, objects, type Folder, type Item, type Json } from './items'
import { fingerprint, hiddenParts, openPlain, readItem, sealItem, type PlainItem } from './plain'

export const MAX_FILE_BYTES = 20 * 1024 * 1024
/** The range the official import accepts; more would freeze the page. */
const ITERATIONS = [5000, 2_000_000] as const

export type Problem = { where: string; reason: string }
export type Parsed = {
  source: string
  /** Folder names, each once. */
  folders: string[]
  items: { folder: number | null; item: PlainItem }[]
  /** What is not imported, and why. */
  problems: Problem[]
  /** Names of properties or columns that hold something VaultKit does not keep. */
  unknown: string[]
}
export type Protected = { open: (password: string) => Promise<Parsed> }

export function decodeFile(bytes: Uint8Array): string {
  if (bytes.length > MAX_FILE_BYTES) throw new Error('File ini lebih besar dari 20 MB. Bagi menjadi beberapa file.')
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8'
  try { return new TextDecoder(encoding, { fatal: true }).decode(bytes) } catch {
    throw new Error('File ini bukan teks UTF-8. Ekspor lagi dari aplikasi asalnya, atau simpan ulang sebagai CSV UTF-8.')
  }
}

/** The file's items, or `open` when it needs its password first. Throws when the file cannot be imported at all. */
export function readImport(content: string): Parsed | Protected {
  const text = content.replace(/^\uFEFF/, '').trimStart()
  if (text === '') throw new Error('File ini kosong.')
  return text[0] === '{' || text[0] === '[' ? readJson(text) : readCsv(content)
}

/** Collects folders by name; answers a folder's place. */
function folderList() {
  const names: string[] = []
  return {
    names,
    at(value: unknown): number | null {
      const name = typeof value === 'string' ? value.trim() : ''
      if (!name) return null
      const known = names.indexOf(name)
      return known >= 0 ? known : names.push(name) - 1
    },
  }
}

function checked(parsed: Parsed): Parsed {
  if (!parsed.items.length && !parsed.folders.length && !parsed.problems.length) throw new Error('File ini tidak berisi item.')
  return parsed
}

// ---- JSON ----

function parseJson(text: string): unknown {
  try { return JSON.parse(text) } catch { throw new Error('File JSON ini rusak atau terpotong. Ekspor lagi dari aplikasi asalnya.') }
}

function readJson(text: string): Parsed | Protected {
  const file = parseJson(text)
  if (isObject(file) && file.encrypted === true) return file.passwordProtected === true ? protectedJson(file) : accountRestricted()
  return plainJson(file)
}

function accountRestricted(): never {
  throw new Error('File ini terenkripsi untuk akun Bitwarden yang membuatnya, jadi tidak bisa dibuka di sini. Ekspor lagi dengan pilihan “Dilindungi kata sandi”, atau JSON biasa.')
}

function protectedJson(file: Json): Protected {
  const { salt, kdfType, kdfIterations, encKeyValidation_DO_NOT_EDIT: proof, data } = file
  if (kdfType === 1) throw new Error('File ini dikunci dengan Argon2id, yang belum bisa dibuka di web. Impor lewat aplikasi Bitwarden, atau ekspor lagi dari akun yang memakai PBKDF2.')
  if (kdfType !== 0 || typeof salt !== 'string' || typeof proof !== 'string' || typeof data !== 'string') throw new Error('File Bitwarden ini tidak lengkap. Ekspor lagi dari aplikasi asalnya.')
  if (!Number.isSafeInteger(kdfIterations) || Number(kdfIterations) < ITERATIONS[0] || Number(kdfIterations) > ITERATIONS[1]) throw new Error('Jumlah iterasi di file ini di luar batas yang diterima (5.000 sampai 2.000.000).')
  return {
    async open(password) {
      const key = await makeFileKey(password, salt, Number(kdfIterations))
      await decryptText(proof, key).catch(() => { throw new Error('Kata sandi file salah.') })
      const text = await decryptText(data, key).catch(() => { throw new Error('Isi file ini rusak. Ekspor lagi dari aplikasi asalnya.') })
      return plainJson(parseJson(text))
    },
  }
}

function plainJson(file: unknown): Parsed {
  if (!isObject(file) || !Array.isArray(file.items)) throw new Error('File JSON ini bukan ekspor Bitwarden.')
  const folders = folderList()
  // An organization's export has collections where a personal one has folders.
  const places = new Map([...objects(file.folders), ...objects(file.collections)].map(folder => [folder.id, folders.at(folder.name)]))
  const unknown = new Set<string>()
  const problems: Problem[] = []
  const items: Parsed['items'] = []
  for (const [index, source] of file.items.entries()) {
    const label = isObject(source) && typeof source.name === 'string' ? ` “${source.name.slice(0, 80)}”` : ''
    const item = isObject(source) && has(source.deletedDate) ? 'Ada di sampah saat diekspor.' : readItem(source, unknown)
    if (typeof item === 'string') { problems.push({ where: `Item ${index + 1}${label}`, reason: item }); continue }
    const place = (source as Json).folderId ?? ((source as Json).collectionIds as unknown[] | null | undefined)?.[0]
    items.push({ folder: places.get(place) ?? null, item })
  }
  return checked({ source: 'JSON Bitwarden', folders: folders.names, items, problems, unknown: [...unknown] })
}

// ---- CSV ----

const COLUMNS: Record<string, string> = { title: 'name', note: 'notes', otpauth: 'totp', login_uri: 'url', login_username: 'username', login_password: 'password', login_totp: 'totp' }
const BROWSER = ['name', 'url', 'username', 'password', 'notes', 'totp']
const BITWARDEN = [...BROWSER, 'folder', 'favorite', 'type', 'fields', 'reprompt', 'archiveddate']

function readCsv(content: string): Parsed {
  const [header, ...rows] = parseCsv(content)
  const raw = header?.values.map(name => name.trim().toLowerCase()) ?? []
  const names = raw.map(name => COLUMNS[name] ?? name)
  const bitwarden = raw.includes('type') && raw.includes('name') && raw.some(name => name.startsWith('login_'))
  if (header?.problem || !bitwarden && !['url', 'username', 'password'].every(name => names.includes(name))) {
    throw new Error('Kolom file ini tidak dikenal. Yang bisa diimpor: ekspor Bitwarden (JSON atau CSV), dan CSV kata sandi dari Chrome atau browser lain (kolom url, username, password).')
  }
  if (new Set(names).size !== names.length) throw new Error('Ada kolom yang namanya sama di baris pertama file ini.')
  const known = bitwarden ? BITWARDEN : BROWSER
  const folders = folderList()
  const unknown = new Set<string>()
  const problems: Problem[] = []
  const items: Parsed['items'] = []
  for (const row of rows) {
    const read = readRow(row, names, bitwarden)
    if (typeof read === 'string') { problems.push({ where: `Baris ${row.line}`, reason: read }); continue }
    for (const [i, name] of names.entries()) if (!known.includes(name) && row.values[i]!.trim()) unknown.add(header!.values[i]!.trim())
    items.push({ folder: bitwarden ? folders.at(row.values[names.indexOf('folder')]) : null, item: read })
  }
  return checked({ source: bitwarden ? 'CSV Bitwarden' : 'CSV kata sandi browser', folders: folders.names, items, problems, unknown: [...unknown] })
}

function readRow(row: CsvRow, names: string[], bitwarden: boolean): PlainItem | string {
  if (row.problem) return row.problem
  if (row.values.length !== names.length) return `Jumlah kolomnya ${row.values.length}, seharusnya ${names.length}.`
  if (row.values.every(value => value.trim() === '')) return 'Barisnya kosong.'
  const get = (name: string) => row.values[names.indexOf(name)] ?? ''
  const url = get('url')
  if (!bitwarden) {
    const uri = appAddress(url)
    return readItem({ type: 1, name: get('name').trim() || siteName(uri), notes: get('notes'), login: { username: get('username'), password: get('password'), totp: get('totp'), uris: uri ? [{ uri }] : [] } }, new Set())
  }
  const type = get('type').trim().toLowerCase()
  if (type !== 'login' && type !== 'note') return `Jenis item “${type.slice(0, 40)}” tidak dikenal.`
  const shared = { name: get('name'), notes: get('notes'), favorite: get('favorite').trim() === '1', reprompt: get('reprompt').trim() === '1' ? 1 : 0, archivedDate: get('archiveddate'), fields: customFields(get('fields')) }
  if (type === 'note') {
    if (['url', 'username', 'password', 'totp'].some(name => get(name).trim())) return 'Catatan ini punya isian login, jadi jenisnya tidak jelas.'
    return readItem({ ...shared, type: 2, secureNote: { type: 0 } }, new Set())
  }
  const uris = websites(url).map(uri => ({ uri }))
  return readItem({ ...shared, type: 1, login: { username: get('username'), password: get('password'), totp: get('totp'), uris } }, new Set())
}

/**
 * The websites of a Bitwarden CSV: one CSV row inside the value. Bitwarden's own export joins them without quotes, so there a
 * comma counts only when an address follows it, not in the middle of one (`?a=1,2`).
 */
function websites(value: string): string[] {
  const row = value.includes('"') ? parseCsv(value, ',')[0] : undefined
  const parts = row && !row.problem ? row.values : value.split(/,(?=\s*(?:[a-z][a-z0-9+.-]*:\/\/|[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:[/:?#,]|\s*$)))/i)
  return parts.map(uri => uri.trim()).filter(Boolean)
}

/** The custom fields of a Bitwarden CSV, `name: value` per line. A line without that shape continues the value before it: values can have line breaks. */
export function customFields(value: string): { name: string; value: string; type: number }[] {
  const fields: { name: string; value: string; type: number }[] = []
  for (const line of value === '' ? [] : value.split(/\r\n|\r|\n/)) {
    const at = line.lastIndexOf(': ')
    const last = fields.at(-1)
    if (at >= 0) fields.push({ name: line.slice(0, at), value: line.slice(at + 2), type: 0 })
    else if (last) last.value += `\n${line}`
    else fields.push({ name: '', value: line, type: 0 })
  }
  return fields
}

/** Chrome writes an Android app as `android://<signature>@<package>/`; Bitwarden as `androidapp://<package>`. */
const appAddress = (url: string) => { const app = /^android:\/\/[^@]*@([^/]+)\/?$/.exec(url.trim()); return app ? `androidapp://${app[1]}` : url.trim() }
function siteName(uri: string): string {
  if (uri.startsWith('androidapp://')) return uri.slice('androidapp://'.length)
  try { return new URL(uri).hostname.replace(/^www\./, '') || uri } catch { return uri }
}

// ---- Preview and encryption ----

export type Plan = {
  file: Parsed
  /** The file's folders; `id` when the vault has one with that name. */
  folders: { name: string; id: string | null }[]
  items: (Parsed['items'][number] & { duplicate: boolean })[]
}

/** Compares a file with the open vault. Items in the trash and unreadable ones are not compared. */
export async function planImport(file: Parsed, vault: { key: VaultKey; items: Item[]; folders: Folder[] }): Promise<Plan> {
  const lower = (name: unknown) => String(name).trim().toLowerCase()
  const names = new Set(file.items.map(({ item }) => lower(item.name)))
  // Per fingerprint, what each item with it holds that a person does not see in it.
  const seen = new Map<string, Set<string>[]>()
  const add = (item: PlainItem) => { const print = fingerprint(item); seen.set(print, [...seen.get(print) ?? [], new Set(hiddenParts(item))]) }
  const same = vault.items.filter(item => !item.problem && item.raw.deletedDate === null && names.has(lower(item.name)))
  for (const opened of await Promise.all(same.map(item => openPlain(item.raw, vault.key)))) if (opened) add(opened.item)
  const items: Plan['items'] = []
  for (const entry of file.items) {
    const hidden = hiddenParts(entry.item)
    const duplicate = (seen.get(fingerprint(entry.item)) ?? []).some(other => hidden.every(part => other.has(part)))
    if (!duplicate) add(entry.item)
    items.push({ ...entry, duplicate })
  }
  return { file, items, folders: file.folders.map(name => ({ name, id: vault.folders.find(folder => folder.readable && folder.name === name)?.id ?? null })) }
}

/** What an import would add: the items, and the new folders that are not only there for skipped items. */
export function chosen(plan: Plan, skipDuplicates: boolean) {
  const items = plan.items.filter(item => !(skipDuplicates && item.duplicate))
  const folders = plan.folders.flatMap(({ name, id }, at) =>
    id === null && (items.some(item => item.folder === at) || !plan.items.some(item => item.folder === at)) ? [{ name, at }] : [])
  return { items, folders }
}

const BATCH = 50
/** The body of the import (Bitwarden's shape), every value encrypted. `onProgress` gets the number of items done. */
export async function sealImport(plan: Plan, skipDuplicates: boolean, key: VaultKey, onProgress?: (done: number) => void) {
  const { items, folders } = chosen(plan, skipDuplicates)
  const ciphers: Json[] = []
  for (let at = 0; at < items.length; at += BATCH) {
    ciphers.push(...await Promise.all(items.slice(at, at + BATCH).map(async ({ item, folder }) => ({ ...await sealItem(item, key), folderId: folder === null ? null : plan.folders[folder]!.id }))))
    onProgress?.(ciphers.length)
  }
  return {
    ciphers,
    folders: await Promise.all(folders.map(async ({ name }) => ({ name: await encryptText(name, key) }))),
    folderRelationships: items.flatMap(({ folder }, item) => { const value = folders.findIndex(({ at }) => at === folder); return value < 0 ? [] : [{ key: item, value }] }),
  }
}
