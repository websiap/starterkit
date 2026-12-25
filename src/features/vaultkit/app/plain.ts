// Whole items in the clear, in the shape of Bitwarden's JSON export: what an import reads and an export writes. In this
// page's memory only. Reading a file never passes on a property the web does not know, because it cannot tell whether it is
// secret; opening an item of the vault keeps them, because there the encrypted ones show what they are.
import { decryptText, encryptText, sha256B64, type VaultKey } from './crypto'
import { has, isObject, keyOf, KINDS, objects, OTHER, type Json, type RawCipher } from './items'

export type PlainItem = Json & { type: number; name: string; notes: string | null }
/** Each type's object in the JSON. */
const PARTS: Record<number, string> = { ...Object.fromEntries(Object.entries(KINDS).map(([type, kind]) => [type, kind.part])), 6: 'bankAccount', 7: 'driversLicense', 8: 'passport' }
export const typeLabel = (type: number) => KINDS[type]?.label ?? OTHER.find(([part]) => part === PARTS[type])?.[1] ?? 'Jenis lain'

/** The official clients keep this many old passwords. */
const MAX_HISTORY = 5
/** The server takes 512 KB per item; encrypting adds a third, and each value a little more. */
const MAX_PLAIN_BYTES = 300_000
const MAX_NAME = 5000

class Unreadable extends Error {}
/** A value as text: files hold numbers and booleans where text belongs. Empty text is nothing. */
function text(value: unknown): string | null {
  if (!has(value)) return null
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  throw new Unreadable('Ada isian yang bentuknya tidak dikenal.')
}
const dateOf = (value: unknown) => typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null
const numberOf = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) ? value : null
const flag = (value: unknown) => typeof value === 'boolean' ? value : null

/** Takes the named properties of `source`; the others that hold something are added to `unknown`. */
function take<K extends string>(source: Json, unknown: Set<string>, known: readonly K[], ignored: readonly string[] = []): Partial<Record<K, unknown>> {
  for (const key of Object.keys(source)) if (has(source[key]) && !known.includes(key as K) && !ignored.includes(key)) unknown.add(key)
  return Object.fromEntries(known.map(key => [key, source[key]])) as Partial<Record<K, unknown>>
}

// The server gives an item its id and dates; a personal vault has no organization.
const SERVER_OWN = ['id', 'object', 'folderId', 'organizationId', 'collectionIds', 'creationDate', 'revisionDate', 'deletedDate', 'key', 'attachments', 'edit', 'viewPassword', 'permissions', 'organizationUseTotp']

/** One item of a JSON file, or why it cannot be imported. Names of properties the web leaves out go to `unknown`. */
export function readItem(source: unknown, unknown: Set<string>): PlainItem | string {
  if (!isObject(source)) return 'Bukan item.'
  const part = typeof source.type === 'number' ? PARTS[source.type] : undefined
  if (!part) return `Jenis item ${JSON.stringify(source.type) ?? 'kosong'} tidak dikenal.`
  try {
    const got = take(source, unknown, ['type', 'name', 'notes', 'favorite', 'reprompt', 'archivedDate', 'fields', 'passwordHistory', part], SERVER_OWN)
    const inner = isObject(got[part]) ? got[part] : {}
    const item: PlainItem = {
      type: source.type as number, name: text(got.name)?.trim() || 'Tanpa nama', notes: text(got.notes),
      favorite: got.favorite === true, reprompt: got.reprompt === 1 ? 1 : 0, archivedDate: dateOf(got.archivedDate),
      fields: objects(got.fields).map(field => {
        const { name, value, type, linkedId } = take(field, unknown, ['name', 'value', 'type', 'linkedId'])
        return { name: text(name), value: text(value), type: numberOf(type) ?? 0, linkedId: numberOf(linkedId) }
      }),
      passwordHistory: objects(got.passwordHistory).map(old => {
        const { password, lastUsedDate } = take(old, unknown, ['password', 'lastUsedDate'])
        return { password: text(password), lastUsedDate: dateOf(lastUsedDate) ?? new Date(0).toISOString() }
      }).filter(old => old.password !== null).slice(0, MAX_HISTORY),
      [part]: part === 'login' ? readLogin(inner, unknown) : part === 'secureNote' ? { type: 0 }
        : Object.fromEntries(Object.entries(inner).map(([key, value]) => [key, text(value)])),
    }
    return tooBig(item) ?? item
  } catch (error) {
    if (error instanceof Unreadable) return error.message
    throw error
  }
}

function readLogin(source: Json, unknown: Set<string>): Json {
  const login = take(source, unknown, ['username', 'password', 'totp', 'uris', 'uri', 'passwordRevisionDate', 'autofillOnPageLoad', 'httpAuthenticationEnabled', 'fido2Credentials'])
  const uris = objects(login.uris).map(site => {
    const { uri, match } = take(site, unknown, ['uri', 'match'], ['uriChecksum'])
    return { uri: text(uri), match: numberOf(match) }
  }).filter(site => site.uri !== null)
  const single = text(login.uri)
  return {
    username: text(login.username), password: text(login.password), totp: text(login.totp),
    uris: uris.length || single === null ? uris : [{ uri: single, match: null }],
    passwordRevisionDate: dateOf(login.passwordRevisionDate), autofillOnPageLoad: flag(login.autofillOnPageLoad),
    fido2Credentials: objects(login.fido2Credentials).map(passkey => Object.fromEntries(Object.entries(passkey).map(([key, value]) => [key, key === 'creationDate' ? dateOf(value) : text(value)]))),
  }
}

/** Why an item is too large to store, or null. */
export function tooBig(item: PlainItem): string | null {
  return item.name.length > MAX_NAME ? 'Namanya terlalu panjang.' : new TextEncoder().encode(JSON.stringify(item)).length > MAX_PLAIN_BYTES ? 'Isinya terlalu besar.' : null
}

/** The JSON a client saves for a new item: every text encrypted with the user key, the rest (types, dates, flags) as it is. */
export async function sealItem(item: PlainItem, key: VaultKey): Promise<Json> {
  const seal = async (value: unknown) => has(value) ? encryptText(String(value), key) : null
  const sealAll = async (source: Json, clear: readonly string[] = []) =>
    Object.fromEntries(await Promise.all(Object.entries(source).map(async ([name, value]) => [name, clear.includes(name) ? value : await seal(value)] as const)))
  const list = async (value: unknown, clear: readonly string[]) => objects(value).length ? Promise.all(objects(value).map(entry => sealAll(entry, clear))) : null
  const part = PARTS[item.type]!
  const inner = item[part] as Json
  return {
    type: item.type, name: await seal(item.name), notes: await seal(item.notes), favorite: item.favorite === true, reprompt: item.reprompt ?? 0, key: null,
    archivedDate: item.archivedDate ?? null,
    fields: await list(item.fields, ['type', 'linkedId']), passwordHistory: await list(item.passwordHistory, ['lastUsedDate']),
    [part]: part === 'secureNote' ? { type: 0 } : part !== 'login' ? await sealAll(inner) : {
      ...await sealAll({ username: inner.username, password: inner.password, totp: inner.totp }),
      passwordRevisionDate: inner.passwordRevisionDate ?? null, autofillOnPageLoad: inner.autofillOnPageLoad ?? null,
      uris: objects(inner.uris).length ? await Promise.all(objects(inner.uris).map(async ({ uri, match }) => ({ match: match ?? null, uri: await seal(uri), uriChecksum: await seal(await sha256B64(String(uri))) }))) : null,
      fido2Credentials: await list(inner.fido2Credentials, ['creationDate']),
    },
  }
}

/** What the server adds to an item or keeps for itself; an export leaves it out. */
const NOT_EXPORTED = ['key', 'object', 'edit', 'viewPassword', 'permissions', 'organizationUseTotp', 'attachments', 'collectionIds', 'organizationId', 'uriChecksum', 'encryptedFor', 'data']

/**
 * An item of the vault with every value opened, also the ones the web does not know. `broken` counts the values that could not be
 * opened (they become null). Null when the item cannot be read at all.
 */
export async function openPlain(raw: RawCipher, userKey: VaultKey): Promise<{ item: PlainItem; broken: number } | null> {
  let key: VaultKey
  let name: string
  try { key = await keyOf(raw, userKey); name = await decryptText(String(raw.name), key) } catch { return null }
  let broken = has(raw.data) ? 1 : 0
  const open = async (value: unknown): Promise<unknown> => {
    if (typeof value === 'string') {
      if (!/^\d+\.[A-Za-z0-9+/=]{16,}(\||$)/.test(value)) return value
      return decryptText(value, key).catch(() => { broken++; return null })
    }
    if (Array.isArray(value)) return Promise.all(value.map(open))
    return isObject(value) ? openAll(value) : value
  }
  const openAll = async (source: Json): Promise<Json> =>
    Object.fromEntries(await Promise.all(Object.entries(source).filter(([property]) => !NOT_EXPORTED.includes(property)).map(async ([property, value]) => [property, await open(value)] as const)))
  const item = await openAll({ ...raw, name: null }) as PlainItem
  item.name = name
  return { item, broken }
}

const trimmed = (value: unknown) => String(value ?? '').replace(/\r\n?/g, '\n').trim()
/** Everything a person sees of an item, as one text: equal for equal items, whatever file they came from. */
export function fingerprint(item: PlainItem): string {
  const part = PARTS[item.type] ?? ''
  const inner = isObject(item[part]) ? item[part] as Json : {}
  const values = part === 'login'
    ? [inner.username, inner.password, inner.totp].map(value => String(value ?? '')).concat([...new Set(objects(inner.uris).map(site => trimmed(site.uri).replace(/\/$/, '').toLowerCase()).filter(Boolean))].sort())
    : part === 'secureNote' ? [] : Object.entries(inner).filter(([, value]) => has(value)).map(([name, value]) => `${name}=${String(value)}`).sort()
  return JSON.stringify([item.type, trimmed(item.name).toLowerCase(), trimmed(item.notes), values, objects(item.fields).map(field => [trimmed(field.name), String(field.value ?? '')])])
}
/** What an item holds that its list entry does not show: skipping a "duplicate" must not lose a passkey or an old password. */
export const hiddenParts = (item: PlainItem): string[] => [
  ...objects(isObject(item.login) ? item.login.fido2Credentials : null).map(passkey => `passkey ${String(passkey.credentialId)}`),
  ...objects(item.passwordHistory).map(old => `old ${String(old.password)}`),
]
