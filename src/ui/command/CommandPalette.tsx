/** @jsxImportSource react */
import { useEffect, useId, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Keyboard, Loader2, Search } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { filterCommands, formatShortcut, matchShortcut, type PaletteCommand } from '@/ui/command/commands'
import type { AreaName, SearchResult } from '@/ui/pages'
import { cn } from '@/ui/utils'
import { t } from '@/locale'

type Row = { key: string; label: string; description?: string; group: string; icon?: PaletteCommand['icon']; shortcut?: string; go: () => void }

/** Whether a key press happened while typing, or inside an open dialog: global shortcuts leave those alone. */
function busyTarget(event: KeyboardEvent) {
  const target = event.target as HTMLElement | null
  if (target?.closest('input, textarea, select, [contenteditable="true"], [role="combobox"]')) return true
  return !!document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')
}

/**
 * The command palette (Ctrl/⌘+K) and the area's keyboard shortcuts, mounted once by the Shell. It lists the
 * sidebar pages and the plugins' commands (filtered as you type), then what the plugins' `search` functions find.
 * `?` opens the list of shortcuts.
 */
export function CommandPalette({ area, commands, search, inArea }: {
  area: AreaName
  commands: PaletteCommand[]
  search: ((query: string, area: AreaName) => Promise<SearchResult[]>)[]
  /** Whether a path is a page of this SPA (navigate) or another (full page load). */
  inArea: (path: string) => boolean
}) {
  const navigate = useNavigate()
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [help, setHelp] = useState(false)
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<SearchResult[]>([])
  const [loading, setLoading] = useState(false)
  const [active, setActive] = useState(0)

  const go = (href: string) => inArea(href.split('?')[0]!) ? navigate(href) : window.location.assign(href)
  const runCommand = (command: PaletteCommand) => command.run ? command.run() : command.href && go(command.href)

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (matchShortcut('mod+k', event)) { event.preventDefault(); setOpen((now) => !now); return }
      if (event.defaultPrevented || busyTarget(event)) return
      if (matchShortcut('?', event)) { event.preventDefault(); setHelp(true); return }
      const command = commands.find((item) => item.shortcut && matchShortcut(item.shortcut, event))
      if (command) { event.preventDefault(); runCommand(command) }
    }
    const show = () => setOpen(true)
    window.addEventListener('keydown', onKey)
    window.addEventListener(OPEN_EVENT, show)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener(OPEN_EVENT, show) }
  }, [commands])

  useEffect(() => { if (!open) { setQuery(''); setFound([]) } }, [open])

  useEffect(() => {
    const text = query.trim()
    if (!open || text.length < 2 || !search.length) { setFound([]); setLoading(false); return }
    let current = true
    setLoading(true)
    const timer = setTimeout(() => {
      Promise.allSettled(search.map((fn) => fn(text, area))).then((results) => {
        if (!current) return
        setFound(results.flatMap((result) => result.status === 'fulfilled' ? result.value : []))
        setLoading(false)
      })
    }, 200)
    return () => { current = false; clearTimeout(timer) }
  }, [open, query])

  const rows: Row[] = useMemo(() => [
    ...filterCommands(commands, query).map((command) => ({ key: command.id, label: command.label, group: command.group, icon: command.icon, shortcut: command.shortcut, go: () => runCommand(command) })),
    ...found.map((result) => ({ key: `search:${result.group}:${result.id}`, label: result.label, description: result.description, group: result.group, icon: result.icon, go: () => go(result.href) })),
  ], [commands, query, found])

  useEffect(() => setActive(0), [query, found])

  function choose(row: Row | undefined) {
    if (!row) return
    setOpen(false)
    row.go()
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive((i) => Math.min(rows.length - 1, i + 1)) }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive((i) => Math.max(0, i - 1)) }
    else if (event.key === 'Enter') { event.preventDefault(); choose(rows[active]) }
  }

  useEffect(() => {
    document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const shortcuts = commands.filter((command) => command.shortcut)
  let lastGroup = ''

  return <>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent showCloseButton={false} className="top-[15%] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="sr-only"><DialogTitle>{t('Cari dan jalankan perintah')}</DialogTitle><DialogDescription>{t('Ketik nama halaman, perintah, atau nomor dokumen.')}</DialogDescription></DialogHeader>
        <div className="flex items-center gap-2 border-b px-3">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={onKeyDown} placeholder={t('Cari halaman, perintah, atau dokumen…')}
            role="combobox" aria-expanded aria-controls={listId} aria-activedescendant={rows.length ? `${listId}-${active}` : undefined}
            className="h-12 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm" />
          {loading && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
        </div>
        <div id={listId} role="listbox" className="max-h-[min(60vh,26rem)] overflow-y-auto overscroll-contain p-1">
          {rows.map((row, index) => {
            const heading = row.group !== lastGroup ? row.group : null
            lastGroup = row.group
            const Icon = row.icon ?? ArrowRight
            return <div key={row.key}>
              {heading && <div className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">{heading}</div>}
              <div id={`${listId}-${index}`} role="option" aria-selected={index === active} onMouseMove={() => setActive(index)} onClick={() => choose(row)}
                className={cn('flex cursor-default items-center gap-3 rounded-md px-2 py-2 text-sm', index === active && 'bg-accent text-accent-foreground')}>
                <Icon className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <div className="truncate">{row.label}</div>
                  {row.description && <div className="truncate text-xs text-muted-foreground">{row.description}</div>}
                </div>
                {row.shortcut && <kbd className="rounded border bg-muted px-1.5 py-0.5 font-sans text-[11px] text-muted-foreground">{formatShortcut(row.shortcut)}</kbd>}
              </div>
            </div>
          })}
          {!rows.length && !loading && <div className="px-2 py-8 text-center text-sm text-muted-foreground">{t('Tidak ada yang cocok.')}</div>}
        </div>
        <div className="hidden items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground sm:flex">
          <span>{t('↑↓ pilih · Enter buka · Esc tutup')}</span>
          <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => { setOpen(false); setHelp(true) }}><Keyboard className="size-3.5" />{t('Pintasan')}</button>
        </div>
      </DialogContent>
    </Dialog>

    <Dialog open={help} onOpenChange={setHelp}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>{t('Pintasan papan ketik')}</DialogTitle><DialogDescription>{t('Berlaku di luar kolom isian.')}</DialogDescription></DialogHeader>
        <dl className="divide-y text-sm">
          {[{ id: 'palette', label: t('Cari dan jalankan perintah'), shortcut: 'mod+k' }, { id: 'help', label: t('Daftar pintasan ini'), shortcut: '?' }, ...shortcuts].map((item) =>
            <div key={item.id} className="flex items-center justify-between gap-4 py-2">
              <dt>{item.label}</dt>
              <dd><kbd className="rounded border bg-muted px-1.5 py-0.5 font-sans text-xs">{formatShortcut(item.shortcut!)}</kbd></dd>
            </div>)}
        </dl>
      </DialogContent>
    </Dialog>
  </>
}

const OPEN_EVENT = 'command-palette:open'

/** Opens the palette from anywhere (a button, a page's empty state). */
export const openPalette = () => window.dispatchEvent(new Event(OPEN_EVENT))

/** The search box of the top bar: opens the palette, and shows its shortcut. */
export function PaletteButton() {
  return <button type="button" onClick={openPalette} aria-label={t('Cari (Ctrl/⌘+K)')}
    className="inline-flex h-8 items-center gap-2 rounded-md border bg-muted/40 px-2.5 text-sm text-muted-foreground hover:bg-muted md:w-56">
    <Search className="size-4" /><span className="hidden md:inline">{t('Cari…')}</span>
    <kbd className="ml-auto hidden rounded border bg-background px-1.5 py-0.5 font-sans text-[11px] md:inline">{formatShortcut('mod+k')}</kbd>
  </button>
}
