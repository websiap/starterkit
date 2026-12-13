/** @jsxImportSource react */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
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

/** Debounced value for search inputs. */
export function useDebounced<T>(value: T, ms = 300): T {
  const [current, setCurrent] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setCurrent(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return current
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

/** Search input with a clear (×) button when non-empty. */
export function SearchInput({ value, onChange, placeholder, ariaLabel, className }: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  ariaLabel?: string
  className?: string
}) {
  return <div className={cn('relative min-w-52 flex-1', className)}>
    <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
    <Input
      className={cn('h-9 pl-8', value && 'pr-8')}
      placeholder={placeholder}
      aria-label={ariaLabel ?? placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
    {value && <button
      type="button"
      aria-label="Hapus pencarian"
      onClick={() => onChange('')}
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
  return <div className={cn('flex flex-wrap items-center gap-2', className)}>
    {children}
    {active && onReset && <Button type="button" variant="ghost" size="sm" className="h-9 text-muted-foreground" onClick={onReset}><RotateCcw className="size-3.5" />Atur ulang</Button>}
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
