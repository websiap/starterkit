/** @jsxImportSource react */
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Cable, ChevronDown, Globe, History, KeyRound } from 'lucide-react'
import type { ActivityKind, ActivityPage, Token } from '@/features/cf/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card } from '@/ui/components/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { AccountFilter, FilterToolbar, SearchInput, shortAccountName, useDebounced } from './shared'

const ICON = { token: KeyRound, dns: Globe, tunnel: Cable }
const when = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** Every change the app made on Cloudflare, newest first, kept 90 days (docs/cf-manager/SPEC.md "Activity log"). */
export default function Activity() {
  const [params, setParams] = useSearchParams()
  const kind = (params.get('kind') ?? '') as ActivityKind | ''
  const account = params.get('account') ?? ''
  const q = params.get('q') ?? ''
  const term = useDebounced(q.trim(), 250)
  const [open, setOpen] = useState<number | null>(null)

  const setParam = (patch: Record<string, string>) => setParams((current) => {
    const next = new URLSearchParams(current)
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    return next
  }, { replace: true })

  const { data: tokens } = useQuery<Token[]>({ queryKey: ['/api/admin/cf/tokens'] })
  const query = new URLSearchParams({
    ...(kind ? { kind } : {}),
    ...(account ? { account } : {}),
    ...(term ? { q: term } : {}),
  })
  const pages = useInfiniteQuery({
    queryKey: ['/api/admin/cf/activity', kind, account, term],
    queryFn: ({ pageParam }) => request<ActivityPage>(`/api/admin/cf/activity?${query}${pageParam ? `${query.size ? '&' : ''}before=${pageParam}` : ''}`),
    initialPageParam: 0,
    getNextPageParam: (last) => last.next ?? undefined,
  })
  const items = pages.data?.pages.flatMap((p) => p.items) ?? []
  const accountOptions = useMemo(() =>
    (tokens ?? []).flatMap((t) => t.accounts.map((a) => ({ account_id: a.account_id, name: a.name, label: t.label }))),
  [tokens])
  const labelByAccount = useMemo(() => new Map(accountOptions.map((a) => [a.account_id, a.label])), [accountOptions])
  const hasFilter = !!(q || kind || account)
  const reset = () => setParam({ q: '', kind: '', account: '' })

  return <div className="space-y-5">
    <PageHeader title="Aktivitas" description="Setiap perubahan yang dibuat aplikasi ini di Cloudflare, dengan isi sebelum dan sesudah. Disimpan 90 hari dan ikut di backup. Perubahan langsung di dashboard Cloudflare tidak tercatat di sini." />
    {pages.error && <Alert variant="destructive"><AlertDescription>{pages.error.message}</AlertDescription></Alert>}

    <FilterToolbar
      active={hasFilter}
      onReset={reset}
      count={pages.data ? `${items.length}${pages.hasNextPage ? '+' : ''} aktivitas` : undefined}
    >
      <SearchInput value={q} onChange={(v) => setParam({ q: v })} placeholder="Cari aksi, domain, target, IP, atau isi…" />
      <Select value={kind || 'all'} onValueChange={(v) => setParam({ kind: v === 'all' ? '' : v })}>
        <SelectTrigger className="w-full sm:w-40" aria-label="Filter jenis aktivitas"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Semua jenis</SelectItem>
          <SelectItem value="dns">DNS</SelectItem>
          <SelectItem value="tunnel">Tunnel</SelectItem>
          <SelectItem value="token">Token</SelectItem>
        </SelectContent>
      </Select>
      <AccountFilter accounts={accountOptions} value={account} onChange={(v) => setParam({ account: v })} />
    </FilterToolbar>

    {!pages.data && !pages.error ? <Card className="divide-y py-0">
      {[0, 1, 2, 3, 4].map((i) => <div key={i} className="flex items-center gap-3 px-5 py-3.5"><Skeleton className="size-8 rounded-lg" /><div className="flex-1 space-y-1.5"><Skeleton className="h-4 w-56" /><Skeleton className="h-3 w-32" /></div><Skeleton className="h-3 w-24" /></div>)}
    </Card>
    : !items.length ? (hasFilter
      ? <Card className="py-10 text-center text-sm text-muted-foreground"><div className="space-y-2"><p>Tidak ada aktivitas yang cocok dengan filter saat ini.</p><Button variant="outline" size="sm" onClick={reset}>Atur ulang filter</Button></div></Card>
      : <EmptyState icon={History} title="Belum ada aktivitas" description="Perubahan token, DNS, dan tunnel dari aplikasi ini muncul di sini." />)
    : <Card className="gap-0 divide-y py-0">
      {items.map((x) => {
        const Icon = ICON[x.kind]
        const expanded = open === x.id
        return <div key={x.id}>
          <button type="button" className="flex w-full items-start gap-3 px-5 py-3 text-left hover:bg-muted/40" onClick={() => setOpen(expanded ? null : x.id)} aria-expanded={expanded}>
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted"><Icon className="size-4" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm"><b>{x.action}</b> <span className="font-mono text-xs">{x.target}</span></span>
              {x.account_name && <span className="block text-xs text-muted-foreground" title={x.account_name}>{shortAccountName(x.account_name, x.account_id ? labelByAccount.get(x.account_id) : undefined)}</span>}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{when.format(new Date(x.at))}</span>
            <ChevronDown className={`mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform ${expanded ? 'rotate-180' : ''}`} />
          </button>
          {expanded && <div className="grid gap-3 px-5 pb-4 text-xs sm:grid-cols-2 sm:pl-16">
            <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3"><div className="mb-1 font-medium text-destructive">Sebelum</div><div className="font-mono break-all whitespace-pre-wrap">{x.before ?? '—'}</div></div>
            <div className="rounded-md border border-success/30 bg-success/5 p-3"><div className="mb-1 font-medium text-success">Sesudah</div><div className="font-mono break-all whitespace-pre-wrap">{x.after ?? '—'}</div></div>
          </div>}
        </div>
      })}
    </Card>}
    {pages.hasNextPage && <div className="flex justify-center"><Button variant="outline" disabled={pages.isFetchingNextPage} onClick={() => pages.fetchNextPage()}>Muat lebih banyak</Button></div>}
  </div>
}
