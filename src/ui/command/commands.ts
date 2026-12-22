// What the command palette lists and which keys run what. Pure, for tests: the palette and the shortcut listener in
// Shell.tsx call these with the client modules (`commands` and `search` in each plugin's client.ts).
import type { LucideIcon } from 'lucide-react'
import type { ProjectConfig } from '@/server/plugin'
import type { AuthUser } from '@/features/auth/contract'
import { clientHooks, navGroups, type AreaName, type ClientPlugin, type Command, type SearchResult } from '@/ui/pages'
import { t } from '@/locale'

type ClientModules = Record<string, { default: ClientPlugin }>

/** A palette row: a page of the sidebar or a plugin's command. */
export type PaletteCommand = {
  id: string
  label: string
  group: string
  keywords?: string[]
  shortcut?: string
  icon?: LucideIcon
  href?: string
  run?: () => void
}

/**
 * The palette's static rows for `user` in an area: the sidebar pages they see (group "Halaman"), then the enabled
 * clients' commands for the same areas (combined areas: /app, plus /admin for admins) and their role. Throws when two
 * commands share a shortcut.
 */
export function commandList(area: AreaName, user: AuthUser, modules: ClientModules, project: ProjectConfig): PaletteCommand[] {
  const { role } = user
  const pages: PaletteCommand[] = navGroups(area, user, modules, project).flatMap((group) => group.items)
    .map((item) => ({ id: `page:${item.path}`, label: item.label, group: t('Halaman'), icon: item.icon, href: item.href }))
  const areas: AreaName[] = project.areas === 'combined' ? (role === 'admin' ? ['app', 'admin'] : ['app']) : [area]
  const commands = clientHooks(modules, project).flatMap((client) => client.commands ?? [])
    .filter((command: Command) => areas.includes(command.area) && (!command.role || command.role === role))
  const seen = new Map<string, string>()
  for (const command of commands) {
    if (!command.shortcut) continue
    const shortcut = command.shortcut.toLowerCase()
    const other = seen.get(shortcut)
    if (other) throw new Error(`Shortcut ${shortcut} is used by both ${other} and ${command.id}.`)
    seen.set(shortcut, command.id)
  }
  return [...pages, ...commands.map(({ area: _area, role: _role, group, ...command }) => ({ ...command, group: group ?? t('Perintah') }))]
}

/** The enabled clients' `search` functions, in client order. */
export function searchers(modules: ClientModules, project: ProjectConfig): ((query: string, area: AreaName) => Promise<SearchResult[]>)[] {
  return clientHooks(modules, project).flatMap((client) => client.search ? [client.search] : [])
}

const words = (text: string) => text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').split(/\s+/).filter(Boolean)

/** Rows whose label or keywords contain every word of the query, labels starting with the query first. */
export function filterCommands<T extends { label: string; keywords?: string[] }>(list: T[], query: string): T[] {
  const wanted = words(query)
  if (!wanted.length) return list
  const start = wanted.join(' ')
  return list
    .map((item, index) => ({ item, index, label: words(item.label).join(' '), haystack: words([item.label, ...(item.keywords ?? [])].join(' ')).join(' ') }))
    .filter(({ haystack }) => wanted.every((word) => haystack.includes(word)))
    .map((row) => ({ ...row, rank: row.label.startsWith(start) ? 0 : 1 }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ item }) => item)
}

type KeyLike = Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'>

/** Whether a key press is `shortcut` (`shift+i`, `mod+k`, `?`). `mod` is ⌘ on a Mac and Ctrl elsewhere. */
export function matchShortcut(shortcut: string, event: KeyLike, mac = isMac()): boolean {
  const parts = shortcut.toLowerCase().split('+')
  const key = parts.pop()!
  const mods = new Set(parts)
  const letter = /^[a-z0-9]$/.test(key)
  const ctrl = mods.has('ctrl') || (mods.has('mod') && !mac)
  const meta = mods.has('meta') || (mods.has('mod') && mac)
  if (event.ctrlKey !== ctrl || event.metaKey !== meta || event.altKey !== mods.has('alt')) return false
  // Shift is part of a letter shortcut; for a symbol (?) the key already says whether shift was held.
  if (letter && event.shiftKey !== mods.has('shift')) return false
  return event.key.toLowerCase() === key
}

/** A shortcut as the keyboard shows it: Shift+I and Ctrl+K, or ⇧I and ⌘K on a Mac. */
export function formatShortcut(shortcut: string, mac = isMac()): string {
  const parts = shortcut.toLowerCase().split('+')
  const key = parts.pop()!.toUpperCase()
  const names: Record<string, [string, string]> = { mod: ['Ctrl', '⌘'], ctrl: ['Ctrl', '⌃'], meta: ['Meta', '⌘'], shift: ['Shift', '⇧'], alt: ['Alt', '⌥'] }
  const mods = parts.map((part) => names[part]?.[mac ? 1 : 0] ?? part)
  return mac ? [...mods, key].join('') : [...mods, key].join('+')
}

export const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
