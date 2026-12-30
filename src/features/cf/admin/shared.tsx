/** @jsxImportSource react */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { UNSAFE_DataRouterContext, useLocation, useSearchParams } from 'react-router-dom'
import { Building2, Check, CircleAlert, CircleX, Clock, Copy, List, Minus, RotateCcw, Search, X } from 'lucide-react'
import { toast } from 'sonner'
import { PERM_INFO, PERMS, type Account, type Perm } from '@/features/cf/contract'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { TableCell, TableRow } from '@/ui/components/table'
import { cn } from '@/ui/utils'

const rtf = new Intl.RelativeTimeFormat('id-ID', { numeric: 'auto' })

/** "12 menit lalu", "kemarin", "dalam 5 jam". */
export function relative(iso: string | null | undefined): string {
  if (!iso) return 'belum pernah'
  const seconds = (new Date(iso).getTime() - Date.now()) / 1000
  const abs = Math.abs(seconds)
  if (abs < 45) return seconds < 0 ? 'baru saja' : 'sebentar lagi'
  if (abs < 3600) return rtf.format(Math.round(seconds / 60), 'minute')
  if (abs < 86_400) return rtf.format(Math.round(seconds / 3600), 'hour')
  return rtf.format(Math.round(seconds / 86_400), 'day')
}

/**
 * Compact display name for a Cloudflare account. Strips the noisy "'s Account" suffix that Cloudflare adds to
 * personal accounts (e.g. "fadlee@gmail.com's Account" -> "fadlee@gmail.com"); keep the raw name in a title tooltip.
 */
export function shortAccountName(name: string, tokenLabel?: string): string {
  const trimmed = name.trim()
  if (tokenLabel && trimmed.toLowerCase() === `${tokenLabel.trim()}'s account`.toLowerCase()) return tokenLabel.trim()
  return trimmed.replace(/'s\s+Account$/i, '')
}

/**
 * Relevance rank for domain/hostname search:
 * 0 = exact match, 1 = starts with query, 2 = label boundary (.query / -query), 3 = substring, -1 = no match.
 */
export function rankDomainMatch(name: string, query: string): number {
  const q = query.trim().toLowerCase()
  if (!q) return 0
  const n = name.toLowerCase()
  if (n === q) return 0
  if (n.startsWith(q)) return 1
  if (n.includes(`.${q}`) || n.includes(`-${q}`)) return 2
  if (n.includes(q)) return 3
  return -1
}

/**
 * The page's search params, and a function that changes some of them (an empty value removes one; `push` adds a history
 * entry). A new address only comes back as `params` after the shell's loader has answered, and `setSearchParams` starts
 * from the old params until then, so two quick changes (a search and a filter) would undo each other. Changes here build
 * on the address the router is heading for, and are dropped when it is heading for another page. That address is read
 * from the router itself: `useNavigation` tells it a render later, too late for a change right after a click.
 */
export function useParamPatch(): [URLSearchParams, (patch: Record<string, string>, options?: { push?: boolean }) => void] {
  const [params, setParams] = useSearchParams()
  const { pathname } = useLocation()
  const router = useContext(UNSAFE_DataRouterContext)!.router
  const patch = (values: Record<string, string>, { push = false } = {}) => {
    const heading = router.state.navigation.location ?? router.state.location
    if (heading.pathname !== pathname) return
    const before = new URLSearchParams(heading.search)
    const next = new URLSearchParams(before)
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    if (next.toString() !== before.toString()) setParams(next, { replace: !push })
  }
  return [params, patch]
}

/** Persists a page's flat-vs-grouped listing toggle in localStorage (default: false = flat table). */
export function useGroupedPreference(storageKey: string, defaultGrouped = false): [boolean, (grouped: boolean) => void] {
  const [grouped, setGrouped] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(storageKey)
      if (saved === '1') return true
      if (saved === '0') return false
    } catch { /* ignore storage restrictions */ }
    return defaultGrouped
  })
  const update = useCallback((next: boolean) => {
    setGrouped(next)
    try { window.localStorage.setItem(storageKey, next ? '1' : '0') } catch { /* ignore */ }
  }, [storageKey])
  return [grouped, update]
}

export function SyncBadge({ account, invalid = false }: { account: Account; invalid?: boolean }) {
  if (invalid) return <Badge variant="destructive"><CircleX />token ditolak</Badge>
  if (account.queued) return <Badge variant="secondary"><Clock />menunggu sinkron</Badge>
  if (account.sync_status === 'never') return <Badge variant="outline">belum disinkronkan</Badge>
  if (account.sync_status === 'error') return <Badge variant="destructive" title={account.sync_error ?? undefined}><CircleX />gagal · {relative(account.synced_at)}</Badge>
  if (account.sync_status === 'partial') return <Badge variant="warning" title={account.sync_error ?? undefined}><CircleAlert />sebagian · {relative(account.synced_at)}</Badge>
  return <Badge variant="success"><Check />{relative(account.synced_at)}</Badge>
}

/**
 * Compact permission summary for 20-account scale: full permissions show one calm badge; missing permissions stand
 * out immediately instead of drowning in 7 green badges per account.
 */
export function PermBadges({ perms }: { perms: Perm[] }) {
  const missing = PERMS.filter((p) => !perms.includes(p))
  const allTitle = PERMS.map((p) => `${perms.includes(p) ? '✓' : '–'} ${PERM_INFO[p].scope} → ${PERM_INFO[p].label}: ${PERM_INFO[p].level}`).join('\n')
  if (!missing.length) {
    return <div className="flex flex-wrap items-center gap-1.5">
      <Badge variant="success" title={allTitle}><Check />Izin lengkap ({PERMS.length}/{PERMS.length})</Badge>
    </div>
  }
  return <div className="flex flex-wrap items-center gap-1.5" title={allTitle}>
    <Badge variant="secondary" className="tabular-nums">{perms.length}/{PERMS.length} izin</Badge>
    {missing.map((perm) => {
      const info = PERM_INFO[perm]
      return <Badge key={perm} variant="outline" className="border-warning/40 text-warning"
        title={`Kurang izin: ${info.scope} → ${info.label}: ${info.level} · dipakai untuk ${info.usedFor}`}><Minus />{info.label}</Badge>
    })}
  </div>
}

/** How often the toolbar's reset was pressed, so that a search box in it also drops text it has not sent yet. */
const ResetCount = createContext(0)

/**
 * Search box with a clear (×) button. It keeps its own text and reports the trimmed text after a pause in typing, or at
 * once when it is empty (the approach of the starter's SearchBox in src/ui/data-table/DataTable.tsx). The address is slow
 * to answer, so `value` may still bring a text sent earlier: those echoes are skipped, and only another value (Reset,
 * Back, a link) replaces the text. Pages need no debounce of their own.
 */
export function SearchInput({ value, onChange, placeholder, ariaLabel, className }: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  ariaLabel?: string
  className?: string
}) {
  const [text, setText] = useState(value)
  const current = useRef(value)
  /** Texts sent that have not come back as `value`, oldest first. */
  const sent = useRef<string[]>([])
  const report = useRef(onChange)
  useEffect(() => { report.current = onChange })
  useEffect(() => {
    current.current = value
    const echo = sent.current.indexOf(value)
    sent.current = echo < 0 ? [] : sent.current.slice(echo + 1)
    if (echo < 0) setText(value)
  }, [value])
  useEffect(() => {
    const q = text.trim()
    const send = () => {
      if (q === (sent.current.at(-1) ?? current.current)) return
      sent.current.push(q)
      report.current(q)
    }
    if (!q) { send(); return }
    const timer = setTimeout(send, 300)
    return () => clearTimeout(timer)
  }, [text])
  const resets = useContext(ResetCount)
  const seenResets = useRef(resets)
  useEffect(() => {
    if (seenResets.current === resets) return
    seenResets.current = resets
    setText('')
  }, [resets])

  return <div className={cn('relative min-w-52 flex-1', className)}>
    <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
    <Input
      className={cn('h-9 pl-8', text && 'pr-8')}
      placeholder={placeholder}
      aria-label={ariaLabel ?? placeholder}
      value={text}
      onChange={(e) => setText(e.target.value)}
    />
    {text && <button
      type="button"
      aria-label="Hapus pencarian"
      onClick={() => setText('')}
      className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
    ><X className="size-3.5" /></button>}
  </div>
}

export type AccountFilterOption = { account_id: string; name: string; label?: string; count?: number }

/** Searchable account picker backed by starter Combobox, comfortable for ~20 accounts. */
export function AccountFilter({ accounts, value, onChange, className }: {
  accounts: AccountFilterOption[]
  value: string
  onChange: (accountId: string) => void
  className?: string
}) {
  const options = useMemo<ComboboxOption[]>(() =>
    [...accounts]
      .sort((a, b) => shortAccountName(a.name, a.label).localeCompare(shortAccountName(b.name, b.label)))
      .map((a) => {
        const display = shortAccountName(a.name, a.label)
        return {
          value: a.account_id,
          label: display,
          description: display !== a.name ? a.name : undefined,
          hint: a.count !== undefined ? String(a.count) : undefined,
        }
      }),
  [accounts])

  const selected = useMemo(() => options.find((o) => o.value === value) ?? null, [options, value])

  const search = useCallback(async (query: string) => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter((o) => o.label.toLowerCase().includes(q) || (typeof o.description === 'string' && o.description.toLowerCase().includes(q)) || o.value.toLowerCase().includes(q))
  }, [options])

  return <Combobox
    value={selected}
    onChange={(opt) => onChange(opt?.value ?? '')}
    search={search}
    placeholder="Semua akun"
    emptyText="Akun tidak ditemukan."
    clearable
    aria-label="Filter akun"
    className={cn('w-full sm:w-56', className)}
  />
}

/** Segmented toggle between flat table (default) and grouped-by-account cards. */
export function GroupToggle({ grouped, onChange }: { grouped: boolean; onChange: (grouped: boolean) => void }) {
  const item = (active: boolean) => cn(
    'inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors',
    active ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
  )
  return <div role="group" aria-label="Tampilan daftar" className="inline-flex h-9 shrink-0 items-center rounded-lg bg-muted p-1">
    <button type="button" aria-pressed={!grouped} onClick={() => onChange(false)} className={item(!grouped)}><List className="size-3.5" />Tabel</button>
    <button type="button" aria-pressed={grouped} onClick={() => onChange(true)} className={item(grouped)}><Building2 className="size-3.5" />Per akun</button>
  </div>
}

/** Standardized toolbar for all resource listing pages. */
export function FilterToolbar({ children, active, onReset, count, className }: {
  children: ReactNode
  active?: boolean
  onReset?: () => void
  count?: ReactNode
  className?: string
}) {
  const [resets, setResets] = useState(0)
  return <div className={cn('flex flex-wrap items-center gap-2', className)}>
    <ResetCount value={resets}>{children}</ResetCount>
    {active && onReset && <Button type="button" variant="ghost" size="sm" className="h-9 text-muted-foreground" onClick={() => { onReset(); setResets((n) => n + 1) }}><RotateCcw className="size-3.5" />Atur ulang</Button>}
    {count !== undefined && <span className="ml-auto text-xs text-muted-foreground tabular-nums">{count}</span>}
  </div>
}

/** Table loading skeleton rows. */
export function TableSkeleton({ columns, rows = 5 }: { columns: number; rows?: number }) {
  return <>{Array.from({ length: rows }, (_, i) => <TableRow key={i}>
    {Array.from({ length: columns }, (__, j) => <TableCell key={j}><Skeleton className={cn('h-4', j === 0 ? 'w-40' : 'w-24')} /></TableCell>)}
  </TableRow>)}</>
}

/** Small clipboard copy button with transient check feedback. */
export function CopyButton({ text, label = 'Salin', successMessage = 'Disalin', className }: {
  text: string
  label?: string
  successMessage?: string
  className?: string
}) {
  const [copied, setCopied] = useState(false)
  function copy() {
    navigator.clipboard.writeText(text).then(
      () => {
        setCopied(true)
        toast.success(successMessage)
        window.setTimeout(() => setCopied(false), 1500)
      },
      () => toast.error('Tidak bisa menyalin. Salin secara manual.'),
    )
  }
  return <Button type="button" variant="ghost" size="icon" className={cn('size-6 shrink-0', className)} aria-label={label} title={label} onClick={(e) => { e.stopPropagation(); copy() }}>
    {copied ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
  </Button>
}
