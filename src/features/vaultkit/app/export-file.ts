// Makes export files in the browser: Bitwarden's JSON with a file password, plain JSON, and CSV. Whatever a file leaves out is
// named in `missing`, for the person to read before downloading.
import { DEFAULT_ITERATIONS, encryptText, makeFileKey, type VaultKey } from './crypto'
import { csvLine } from './csv'
import { customFields, readImport } from './import-file'
import { has, isObject, objects, type Folder, type Json, type RawCipher } from './items'
import { openPlain, typeLabel, type PlainItem } from './plain'

export type Format = 'protected' | 'json' | 'csv'
export type ExportFile = { content: string; items: number; missing: { name: string; reason: string }[] }

type Opened = { folders: { id: string; name: string }[]; items: PlainItem[]; missing: ExportFile['missing'] }

async function openAll(vault: { items: { raw: RawCipher; name: string }[]; folders: Folder[] }, key: VaultKey): Promise<Opened> {
  const missing: Opened['missing'] = vault.folders.filter(folder => !folder.readable).map(folder => ({ name: folder.name, reason: 'Isinya tetap ikut, tanpa folder.' }))
  const folders = vault.folders.filter(folder => folder.readable).map(({ id, name }) => ({ id, name }))
  const items: PlainItem[] = []
  const trashed = vault.items.filter(({ raw }) => raw.deletedDate !== null).length
  if (trashed) missing.push({ name: `${trashed.toLocaleString('id-ID')} item di sampah`, reason: 'Pulihkan dulu kalau ingin ikut diekspor.' })
  for (const { raw, name } of vault.items) {
    if (raw.deletedDate !== null) continue
    const opened = await openPlain(raw, key)
    if (!opened) { missing.push({ name, reason: `Tidak ikut: tidak terbaca di web (diubah terakhir ${raw.revisionDate.slice(0, 10)}). Coba aplikasi Bitwarden.` }); continue }
    if (opened.broken) missing.push({ name: opened.item.name, reason: `Ikut, tetapi ${opened.broken} isiannya tidak terbaca dan jadi kosong.` })
    items.push({ ...opened.item, folderId: folders.some(folder => folder.id === raw.folderId) ? raw.folderId : null, organizationId: null, collectionIds: null })
  }
  return { folders, items, missing }
}

/** The file of `vault`; `password` is the file's own, for the protected format. */
export async function makeExport(vault: { items: { raw: RawCipher; name: string }[]; folders: Folder[] }, key: VaultKey, format: Format, password = '', iterations = DEFAULT_ITERATIONS): Promise<ExportFile> {
  const { folders, items, missing } = await openAll(vault, key)
  if (format === 'csv') return csvFile(folders, items, missing)
  const plain = JSON.stringify({ encrypted: false, folders, items }, null, 2)
  return { content: format === 'json' ? plain : await protect(plain, password, iterations), items: items.length, missing }
}

async function protect(plain: string, password: string, iterations: number): Promise<string> {
  const salt = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))))
  const key = await makeFileKey(password, salt, iterations)
  const content = JSON.stringify({
    encrypted: true, passwordProtected: true, salt, kdfType: 0, kdfIterations: iterations,
    encKeyValidation_DO_NOT_EDIT: await encryptText(crypto.randomUUID(), key), data: await encryptText(plain, key),
  }, null, 2)
  // A backup that does not open is worse than none: open it once, from the text that is downloaded. An empty vault has nothing to read.
  const read = (JSON.parse(plain) as { items: unknown[]; folders: unknown[] })
  if (read.items.length || read.folders.length) { const file = readImport(content); if ('open' in file) await file.open(password) }
  return content
}

const HEADER = ['folder', 'favorite', 'type', 'name', 'notes', 'fields', 'reprompt', 'archivedDate', 'login_uri', 'login_username', 'login_password', 'login_totp']
const cell = (value: unknown) => has(value) ? String(value) : ''

function csvFile(folders: Opened['folders'], items: PlainItem[], missing: Opened['missing']): ExportFile {
  const lines = [HEADER.join(',')]
  for (const item of items) {
    if (item.type !== 1 && item.type !== 2) { missing.push({ name: item.name, reason: `Tidak ikut: CSV tidak bisa memuat ${typeLabel(item.type)}.` }); continue }
    const login = isObject(item.login) ? item.login : {}
    const fields = objects(item.fields).map(field => ({ name: cell(field.name), value: cell(field.value), type: field.type }))
    const written = fields.map(({ name, value }) => `${name}: ${value}`).join('\n')
    const lost = lostInCsv(item, login, fields, written)
    if (lost.length) missing.push({ name: item.name, reason: `Ikut, tetapi tanpa ${lost.join(', ')}.` })
    const uris = objects(login.uris).map(site => cell(site.uri)).filter(Boolean)
    lines.push(csvLine([
      folders.find(folder => folder.id === item.folderId)?.name ?? '', item.favorite ? '1' : '', item.type === 1 ? 'login' : 'note', item.name, cell(item.notes), written,
      item.reprompt ? '1' : '0', cell(item.archivedDate), uris.length ? csvLine(uris) : '', cell(login.username), cell(login.password), cell(login.totp),
    ]))
  }
  return { content: `${lines.join('\r\n')}\r\n`, items: lines.length - 1, missing }
}

function lostInCsv(item: PlainItem, login: Json, fields: { name: string; value: string; type: unknown }[], written: string): string[] {
  const read = customFields(written)
  const sameText = read.length === fields.length && fields.every((field, i) => field.name === read[i]!.name && field.value === read[i]!.value)
  return [
    objects(login.fido2Credentials).length ? 'passkey' : '',
    objects(item.passwordHistory).length ? 'riwayat kata sandi' : '',
    objects(login.uris).some(site => has(site.match)) ? 'aturan pencocokan situs' : '',
    !sameText ? 'susunan isian khusus yang tepat (nama atau isinya bisa terbaca lain)' : fields.some(field => field.type) ? 'jenis isian khusus (semua jadi teks biasa)' : '',
  ].filter(Boolean)
}
