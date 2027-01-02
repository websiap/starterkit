// Menus and the home page (docs/cms/SPEC.md §7.3): what the owner saves and what the public frame shows of it. Pure:
// the Durable Object, the routes, and the admin screens share it.
import { safeUrl } from '@/features/cms/templates/contract'
import type { Look } from './look'

export const MENU_LIMITS = { items: 30, label: 60 } as const

export type MenuTarget = { kind: 'entry'; id: number } | { kind: 'list'; type: string } | { kind: 'url'; url: string }
/** `children` is the one level of sub-items, on top-level items only. */
export type MenuItem = { label: string; target: MenuTarget; children?: MenuItem[] }
export type Menus = { header: MenuItem[]; footer: MenuItem[] }
export type HomeChoice = { kind: 'list'; type: string } | { kind: 'page'; id: number }

/** A menu as visitors get it: only items that lead somewhere. */
export type SiteLink = { label: string; href: string; children?: SiteLink[] }
export type SiteFrame = { header: SiteLink[]; footer: SiteLink[] }

/**
 * What a page tells search engines and link previews. `path` is the page's one address. `entry` and `list` say what it
 * shows, so that the home page can claim it.
 */
export type PageHead = { path: string; page?: number; description?: string; image?: string; article?: boolean; noindex?: boolean; entry?: number; list?: string }

type TypeName = { type: string; label: string }
/** What the Menu and Beranda screens edit. */
export type SiteSettings = {
  menus: Menus
  home: HomeChoice | null
  look: Look
  /** Types with a list page the home page and a menu can lead to. */
  lists: TypeName[]
  /** Types whose entries have a page of their own, for menu items. */
  linkTypes: TypeName[]
  /** Types whose entries can be the home page. */
  pageTypes: TypeName[]
  /** The entries the menus point to and the home page, by id. */
  entries: Record<number, { title: string; type: string; typeLabel: string; live: boolean }>
}

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

function parseTarget(value: unknown, label: string): MenuTarget | { error: string } {
  if (isObject(value)) {
    if (value.kind === 'entry' && Number.isSafeInteger(value.id) && (value.id as number) > 0) return { kind: 'entry', id: value.id as number }
    if (value.kind === 'list' && typeof value.type === 'string') return { kind: 'list', type: value.type }
    if (value.kind === 'url') {
      const url = typeof value.url === 'string' ? value.url.trim() : ''
      return safeUrl(url) ? { kind: 'url', url } : { error: `Alamat “${label}” harus diawali https://, mailto:, tel:, atau “/”.` }
    }
  }
  return { error: `Pilih tujuan tautan “${label}”.` }
}

function parseItems(value: unknown, depth: number): MenuItem[] | { error: string } {
  if (!Array.isArray(value)) return { error: 'Kirim menu atas dan menu bawah.' }
  const items: MenuItem[] = []
  for (const raw of value.slice(0, MENU_LIMITS.items + 1)) {
    if (!isObject(raw)) return { error: 'Kirim menu atas dan menu bawah.' }
    const label = typeof raw.label === 'string' ? raw.label.trim() : ''
    if (!label) return { error: 'Nama di menu wajib diisi.' }
    if (label.length > MENU_LIMITS.label) return { error: `Nama di menu paling panjang ${MENU_LIMITS.label} karakter.` }
    const target = parseTarget(raw.target, label)
    if ('error' in target) return target
    const item: MenuItem = { label, target }
    if (raw.children !== undefined) {
      const below = parseItems(raw.children, depth + 1)
      if ('error' in below) return below
      if (below.length && depth) return { error: 'Submenu hanya satu tingkat.' }
      if (below.length) item.children = below
    }
    items.push(item)
  }
  return items
}

const count = (items: MenuItem[]) => items.reduce((total, item) => total + 1 + (item.children?.length ?? 0), 0)

export function parseMenus(value: unknown): Menus | { error: string } {
  if (!isObject(value)) return { error: 'Kirim menu atas dan menu bawah.' }
  const menus: Menus = { header: [], footer: [] }
  for (const name of ['header', 'footer'] as const) {
    const items = parseItems(value[name], 0)
    if ('error' in items) return items
    if (count(items) > MENU_LIMITS.items) return { error: `Satu menu paling banyak berisi ${MENU_LIMITS.items} tautan.` }
    menus[name] = items
  }
  return menus
}

export function parseHome(value: unknown): HomeChoice | null {
  if (!isObject(value)) return null
  if (value.kind === 'list' && typeof value.type === 'string') return { kind: 'list', type: value.type }
  if (value.kind === 'page' && Number.isSafeInteger(value.id) && (value.id as number) > 0) return { kind: 'page', id: value.id as number }
  return null
}
