// The brand's files and options. Runs only inside the Durable Object. Each change of a file and its version setting
// happens in one transaction, so a page never links a version whose file is missing.
import { validateSetting } from '@/features/settings/contract'
import { registry } from '@/features/settings/registry'
import { getSetting, putSetting } from '@/features/settings/server'
import { ICON_NAMES, OPTION_KEYS, type BrandOptions, type IconName, type ImageType, type LogoKind } from './contract'
import { t } from '@/locale'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const VERSION_KEYS = { logo: 'brand.logoVersion', 'logo-dark': 'brand.logoDarkVersion', icon: 'brand.iconVersion' } as const
export type BrandPart = keyof typeof VERSION_KEYS

/** A new version: the time, and always above the last one, so a cached URL never names newer bytes. */
const nextVersion = (sql: SqlStorage, key: (typeof VERSION_KEYS)[BrandPart]) => Math.max(Date.now(), getSetting(sql, key) + 1)

function store(sql: SqlStorage, name: string, contentType: string, bytes: Uint8Array, version: number) {
  sql.exec(`INSERT INTO brand_assets (name, content_type, bytes, version) VALUES (?, ?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET content_type = excluded.content_type, bytes = excluded.bytes, version = excluded.version`,
  name, contentType, bytes, version)
}

/** Stores a logo checked by the route (`checkLogo`). Returns its new version. */
export function saveLogo(storage: Storage, actorId: number, kind: LogoKind, type: ImageType, bytes: Uint8Array) {
  return storage.transactionSync(() => {
    const version = nextVersion(storage.sql, VERSION_KEYS[kind])
    store(storage.sql, kind, type, bytes, version)
    putSetting(storage.sql, VERSION_KEYS[kind], version, actorId)
    return { version }
  })
}

/** Stores every PNG of the icon, each checked by the route (`checkIconFile`). Returns the icon's new version. */
export function saveIcon(storage: Storage, actorId: number, files: Record<IconName, Uint8Array>) {
  return storage.transactionSync(() => {
    const version = nextVersion(storage.sql, VERSION_KEYS.icon)
    for (const name of ICON_NAMES) store(storage.sql, name, 'image/png', files[name], version)
    putSetting(storage.sql, VERSION_KEYS.icon, version, actorId)
    return { version }
  })
}

/** Removes a logo or the icon; the pages go back to what they showed without it. */
export function removePart(storage: Storage, part: BrandPart, actorId: number) {
  storage.transactionSync(() => {
    for (const name of part === 'icon' ? ICON_NAMES : [part]) storage.sql.exec('DELETE FROM brand_assets WHERE name = ?', name)
    putSetting(storage.sql, VERSION_KEYS[part], null, actorId)
  })
}

/** Saves the options of "Logo & aplikasi". Nothing is written when one is invalid; `errors` is keyed by field. */
export function saveOptions(storage: Storage, actorId: number, input: unknown): { options: BrandOptions } | { errors: Record<string, string> } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { errors: { form: t('Permintaan tidak valid.') } }
  const options = {} as BrandOptions
  const errors: Record<string, string> = {}
  for (const [field, key] of Object.entries(OPTION_KEYS) as [keyof BrandOptions, (typeof OPTION_KEYS)[keyof BrandOptions]][]) {
    const checked = validateSetting(registry.settings[key], (input as Record<string, unknown>)[field])
    if (checked.ok) options[field] = checked.value as string
    else errors[field] = checked.error
  }
  if (Object.keys(errors).length) return { errors }
  storage.transactionSync(() => {
    for (const [field, key] of Object.entries(OPTION_KEYS) as [keyof BrandOptions, string][]) putSetting(storage.sql, key, options[field], actorId)
  })
  return { options }
}

/** A stored file by name, or null. */
export function brandFile(sql: SqlStorage, name: string): { contentType: string; bytes: Uint8Array<ArrayBuffer> } | null {
  const row = sql.exec<{ content_type: string; bytes: ArrayBuffer }>('SELECT content_type, bytes FROM brand_assets WHERE name = ?', name).toArray()[0]
  return row ? { contentType: row.content_type, bytes: new Uint8Array(row.bytes) } : null
}
