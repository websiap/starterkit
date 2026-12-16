// The language of the starter's own text, chosen at build time (ProjectConfig `locale`). The Indonesian text in the
// source is the key: `t('Simpan')`. Pure: used by the Worker, the browser, and settings declarations alike. Why:
// docs/decisions/0004-build-time-locale.md.
import msMY from './ms-MY'

export type Locale = 'id-ID' | 'ms-MY'
export type Catalog = Readonly<Record<string, string>>

// Set by vite.config.ts from src/project/config.ts, and always `id-ID` in vitest.config.ts: the starter's tests assert
// on Indonesian text in every project. A constant, so a build leaves out the catalog it does not use.
declare const __LOCALE__: Locale
export const LOCALE: Locale = __LOCALE__
const CATALOG: Catalog = __LOCALE__ === 'ms-MY' ? msMY : {}

/** The language alone (`id`, `ms`), for `<html lang>` and the web app manifest. */
export const LANG = LOCALE.slice(0, 2)

/** `key` in `catalog` (or `key` itself), cut at its `{name}` placeholders and filled from `vars`. */
export function parts<T>(key: string, vars: Record<string, T> = {}, catalog: Catalog = CATALOG): (string | T)[] {
  return (catalog[key] ?? key).split(/(\{\w+\})/).filter(Boolean).map(part => {
    const name = /^\{(\w+)\}$/.exec(part)?.[1]
    return name !== undefined && name in vars ? vars[name]! : part
  })
}

/**
 * A text of the starter in the project's language: `t('Hapus {name}?', { name })`. Write the key as a literal, so
 * tests/locale.test.ts finds it and checks that every catalog has it. For elements inside a sentence, see `rich`
 * (src/ui/rich.tsx).
 */
export const t = (key: string, vars?: Record<string, string | number>, catalog?: Catalog): string => parts(key, vars, catalog).join('')
