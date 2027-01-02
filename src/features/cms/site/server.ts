// The menus and the home page in the Durable Object. They are read on every public page, so what visitors see of them
// is kept in memory until the next write.
import { activeDefinition } from '@/features/cms/content-types/server'
import type { EntryData } from '@/features/cms/entries/contract'
import { firstSegment, type Binding } from '@/features/cms/templates/contract'
import { redirectFor } from './redirects'
import { PublicData, createBinding, listBindings, resolvePath, type RenderInput } from '@/features/cms/templates/server'
import { validateSetting } from '@/features/settings/contract'
import { publicSettings } from '@/features/settings/read'
import { registry } from '@/features/settings/registry'
import { putSetting } from '@/features/settings/server'
import {
  parseHome, parseMenus,
  type HomeChoice, type MenuItem, type MenuTarget, type Menus, type SiteFrame, type SiteLink, type SiteSettings,
} from './contract'
import { LOOK_KEYS, lookOf, type Look } from './look'

const MENUS = { header: 'menu.header', footer: 'menu.footer' } as const

function stored<T>(sql: SqlStorage, key: string): T | null {
  const row = sql.exec<{ value: string }>('SELECT value FROM cms_site WHERE key = ?', key).toArray()[0]
  return row ? JSON.parse(row.value) as T : null
}
const store = (sql: SqlStorage, key: string, value: unknown) =>
  sql.exec('INSERT INTO cms_site (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value))

export const storedHome = (sql: SqlStorage) => stored<HomeChoice>(sql, 'home')

/** Where the list of a type answers now. */
export const listAddressOf = (sql: SqlStorage, type: string) => listAddress(listBindings(sql), storedHome(sql), type)

const toList = (type: string) => (item: MenuItem) => item.target.kind === 'list' && item.target.type === type

/** Whether a saved menu links to the list of a type. */
export const typeInMenus = (sql: SqlStorage, type: string) =>
  Object.values(MENUS).some(key => stored<MenuItem[]>(sql, key)?.some(item => toList(type)(item) || item.children?.some(toList(type))))

/** Where the list of a type answers: the home page, or its own address. `/` is the home page once one is saved. */
export function listAddress(bindings: Pick<Binding, 'pattern' | 'view' | 'type'>[], home: HomeChoice | null, type: string): string | null {
  if (home?.kind === 'list' && home.type === type) return '/'
  const own = bindings.filter(b => b.view === 'list' && b.type === type && !(home && b.pattern === '/')).map(b => b.pattern)
  return own.find(pattern => pattern === '/') ?? own[0] ?? null
}

/** Until a header menu is saved it holds the one link the site always had, to the articles. */
function menusOf(sql: SqlStorage, bindings: Binding[], home: HomeChoice | null): Menus {
  return {
    header: stored<MenuItem[]>(sql, MENUS.header)
      ?? [{ label: 'Catatan', target: listAddress(bindings, home, 'artikel') ? { kind: 'list', type: 'artikel' } : { kind: 'url', url: '/' } }],
    footer: stored<MenuItem[]>(sql, MENUS.footer) ?? [],
  }
}

/**
 * The lists the route at `/` serves need an address of their own once the home page shows something else: the fixed
 * part of their entries' address (`/posts` of `/posts/:slug`).
 */
function addedRoutes(bindings: Binding[], home: HomeChoice) {
  return bindings.filter(root => root.pattern === '/' && root.view === 'list' && !(home.kind === 'list' && home.type === root.type))
    .flatMap(root => {
      if (bindings.some(b => b.view === 'list' && b.type === root.type && b.pattern !== '/')) return []
      const detail = bindings.find(b => b.type === root.type && b.view === 'detail')
      const segment = detail && firstSegment(detail.pattern)
      return segment ? [{ pattern: `/${segment}`, template: root.template, view: root.view, type: root.type }] : []
    })
}

function frameOf(sql: SqlStorage, menus: Menus, home: HomeChoice | null, bindings: Pick<Binding, 'pattern' | 'view' | 'type'>[]): SiteFrame {
  const data = new PublicData(sql, 'published')
  const address = (target: MenuTarget): string | null => {
    if (target.kind === 'url') return target.url
    if (target.kind === 'list') return listAddress(bindings, home, target.type)
    // Only a published entry has an address.
    const url = data.relation(target.id)?.url ?? null
    return url !== null && home?.kind === 'page' && home.id === target.id ? '/' : url
  }
  const links = (items: MenuItem[]): SiteLink[] => items.flatMap(item => {
    const href = address(item.target)
    if (href === null) return []
    const children = links(item.children ?? [])
    return [{ label: item.label, href, ...(children.length ? { children } : {}) }]
  })
  return { header: links(menus.header), footer: links(menus.footer) }
}

// Keyed by the cached public settings: the Durable Object drops those after every write, of any plugin.
const cache = new WeakMap<object, { home: HomeChoice | null; frame: SiteFrame }>()

function current(sql: SqlStorage) {
  const key = publicSettings(sql)
  let found = cache.get(key)
  if (!found) {
    const bindings = listBindings(sql)
    const home = storedHome(sql)
    found = { home, frame: frameOf(sql, menusOf(sql, bindings, home), home, bindings) }
    cache.set(key, found)
  }
  return found
}

/** The menus as visitors see them now, for pages that show no content of their own (the 404 page). */
export const siteFrame = (sql: SqlStorage): SiteFrame => current(sql).frame

/** A page of the site with its menus; `/` shows the home page the owner chose. */
export function resolvePublic(sql: SqlStorage, path: string, page = 1): RenderInput | { redirect: string } | null {
  const { home, frame } = current(sql)
  const input = resolvePath(sql, path, home, page)
  if (!input) {
    const redirect = redirectFor(sql, path.replace(/\/+$/, '') || '/')
    return redirect ? { redirect } : null
  }
  // The home page answers at `/` too: that is its one address.
  const { head } = input
  const isHome = head && home && (home.kind === 'page' ? head.entry === home.id : head.list === home.type)
  return { ...input, site: frame, ...(isHome ? { head: { ...head, path: '/' } } : {}) }
}

/** The home page with menus, a home choice, and an appearance that are not saved, for an admin. */
export function previewSite(sql: SqlStorage, value: { menus?: unknown; home?: unknown; look?: unknown }): (RenderInput & { settings: Record<string, unknown> }) | { error: string; fields?: FieldErrors } {
  const look = value.look === undefined ? { values: {} } : checkLook(value.look)
  if ('errors' in look) return { error: REFUSED, fields: look.errors }
  const bindings = listBindings(sql)
  const home = value.home === undefined ? storedHome(sql) : parseHome(value.home)
  const menus = value.menus === undefined ? menusOf(sql, bindings, home) : parseMenus(value.menus)
  if ('error' in menus) return menus
  // The addresses that saving this home page would add.
  const frame = frameOf(sql, menus, home, home ? [...bindings, ...addedRoutes(bindings, home)] : bindings)
  const input = resolvePath(sql, '/', home) ?? { layout: { type: 'section' }, view: 'list', mode: 'published', title: null, data: {} } as RenderInput
  return { ...input, site: frame, settings: { ...publicSettings(sql), ...look.values } }
}

// ---- The appearance ---------------------------------------------------------------------------------------------

type FieldErrors = Record<string, string>
const REFUSED = 'Belum disimpan. Periksa isian yang ditandai.'

/** The settings an appearance would save, or a message per field that cannot go into a public page. */
function checkLook(value: unknown): { values: Record<string, string> } | { errors: FieldErrors } {
  const input = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const values: Record<string, string> = {}
  const errors: FieldErrors = {}
  for (const [field, key] of Object.entries(LOOK_KEYS)) {
    const raw = typeof input[field] === 'string' ? (input[field] as string).trim() : ''
    if (field === 'name' && !raw) { errors[field] = 'Nama situs wajib diisi.'; continue }
    const checked = validateSetting(registry.settings[key]!, raw)
    if (checked.ok) values[key] = checked.value as string
    else errors[field] = checked.error
  }
  return Object.keys(errors).length ? { errors } : { values }
}

export function saveLook(sql: SqlStorage, value: unknown, userId: number): { look: Look } | { error: string; fields: FieldErrors } {
  const checked = checkLook(value)
  if ('errors' in checked) return { error: REFUSED, fields: checked.errors }
  for (const [key, field] of Object.entries(checked.values)) putSetting(sql, key, field, userId)
  return { look: lookOf(publicSettings(sql)) }
}

// ---- What the owner edits ---------------------------------------------------------------------------------------

const typesOf = (sql: SqlStorage, ids: string[]) => [...new Set(ids)].sort().map(type => ({ type, label: activeDefinition(sql, type)!.definition.label }))
const listTypes = (sql: SqlStorage) =>
  sql.exec<{ type_id: string }>("SELECT DISTINCT type_id FROM cms_templates WHERE view = 'list' AND published_revision IS NOT NULL").toArray().map(row => row.type_id)
const pageTypes = (bindings: Binding[]) => bindings.filter(b => b.view === 'detail' && b.pattern.endsWith('*path')).map(b => b.type)

const entryRow = (sql: SqlStorage, id: number) => sql.exec<{ type_id: string; slug: string; live: number; data: string }>(
  `SELECT e.type_id, e.slug, e.published_revision IS NOT NULL AS live, r.data FROM cms_entries e
   JOIN cms_entry_revisions r ON r.entry_id = e.id AND r.revision = e.revision WHERE e.id = ?`, id,
).toArray()[0]

export function siteSettings(sql: SqlStorage): SiteSettings {
  const bindings = listBindings(sql)
  const saved = storedHome(sql)
  const menus = menusOf(sql, bindings, saved)
  const root = bindings.find(b => b.pattern === '/' && b.view === 'list')
  const home = saved ?? (root ? { kind: 'list' as const, type: root.type } : null)
  const ids = [...menus.header, ...menus.footer].flatMap(item => [item, ...(item.children ?? [])])
    .flatMap(item => item.target.kind === 'entry' ? [item.target.id] : [])
  if (home?.kind === 'page') ids.push(home.id)
  const entries: SiteSettings['entries'] = {}
  for (const id of new Set(ids)) {
    const row = entryRow(sql, id)
    if (!row) continue
    const definition = activeDefinition(sql, row.type_id)!.definition
    const title = (JSON.parse(row.data) as EntryData)[definition.titleField]
    entries[id] = { title: typeof title === 'string' && title ? title : row.slug, type: row.type_id, typeLabel: definition.label, live: !!row.live }
  }
  return {
    menus, home, entries, look: lookOf(publicSettings(sql)),
    lists: typesOf(sql, listTypes(sql)),
    linkTypes: typesOf(sql, bindings.filter(b => b.view === 'detail').map(b => b.type)),
    pageTypes: typesOf(sql, pageTypes(bindings)),
  }
}

export function saveMenus(sql: SqlStorage, value: unknown): { menus: Menus } | { error: string } {
  const menus = parseMenus(value)
  if ('error' in menus) return menus
  const lists = new Set(listTypes(sql))
  for (const item of [...menus.header, ...menus.footer].flatMap(item => [item, ...(item.children ?? [])])) {
    if (item.target.kind === 'list' && !lists.has(item.target.type)) return { error: `Daftar yang dituju “${item.label}” tidak ada di situs.` }
    if (item.target.kind === 'entry' && !entryRow(sql, item.target.id)) return { error: `Konten yang dituju “${item.label}” sudah tidak ada.` }
  }
  store(sql, MENUS.header, menus.header)
  store(sql, MENUS.footer, menus.footer)
  return { menus }
}

export function saveHome(sql: SqlStorage, value: unknown, userId: number): { home: HomeChoice } | { error: string } {
  const home = parseHome(value)
  if (!home) return { error: 'Pilih isi beranda.' }
  const bindings = listBindings(sql)
  if (home.kind === 'list') {
    if (!listTypes(sql).includes(home.type)) return { error: 'Daftar itu tidak ada di situs.' }
  } else {
    const row = entryRow(sql, home.id)
    if (!row || !pageTypes(bindings).includes(row.type_id)) return { error: 'Pilih halaman yang ada.' }
    if (!row.live) return { error: 'Terbitkan halaman itu dulu.' }
  }
  // An address already in use is left alone: createBinding refuses it and writes nothing.
  for (const route of addedRoutes(bindings, home)) createBinding(sql, route.pattern, route.template, userId)
  store(sql, 'home', home)
  return { home }
}

export function isHomePage(sql: SqlStorage, id: number): boolean {
  const home = storedHome(sql)
  return home?.kind === 'page' && home.id === id
}

/** Takes a deleted entry out of the menus; its sub-items move up into its place. */
export const removeFromMenus = (sql: SqlStorage, id: number) => dropFromMenus(sql, item => item.target.kind === 'entry' && item.target.id === id)

/** Takes the links to a type's list out of the menus. */
export const removeListFromMenus = (sql: SqlStorage, type: string) => dropFromMenus(sql, toList(type))

function dropFromMenus(sql: SqlStorage, gone: (item: MenuItem) => boolean) {
  for (const key of Object.values(MENUS)) {
    const items = stored<MenuItem[]>(sql, key)
    if (!items?.some(item => gone(item) || item.children?.some(gone))) continue
    store(sql, key, items.flatMap(item => {
      const children = (item.children ?? []).filter(child => !gone(child))
      if (gone(item)) return children
      const { children: _, ...rest } = item
      return [children.length ? { ...rest, children } : rest]
    }))
  }
}
