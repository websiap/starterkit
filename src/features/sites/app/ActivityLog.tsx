/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { ACTIVITY_ACTIONS, type ActivityPage, type Site } from '@/features/sites/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { formatDateTime, resultVariant, selectClass } from './format'

// SPEC section 8: who did what, on which site, with the result. Filtered on the server, 100 entries a page, so the page
// never reads the whole log. Entries of removed sites stay (TC-18).

/** A local calendar day as the ISO range the API takes. */
function dayRange(date: string) {
  const start = new Date(`${date}T00:00:00`)
  const end = new Date(start)
  end.setDate(end.getDate() + 1)
  return { from: start.toISOString(), to: end.toISOString() }
}

export default function ActivityLog() {
  const [site, setSite] = useState('')
  const [action, setAction] = useState('')
  const [date, setDate] = useState('')
  const { data: sites } = useQuery<Site[]>({ queryKey: ['/api/sites'] })

  const params = new URLSearchParams()
  if (site) params.set('site', site)
  if (action) params.set('action', action)
  if (date) for (const [key, value] of Object.entries(dayRange(date))) params.set(key, value)
  const url = `/api/activity?${params}`
  const { data, error, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: [url],
    initialPageParam: null as number | null,
    queryFn: ({ pageParam }) => request<ActivityPage>(pageParam ? `${url}&before=${pageParam}` : url),
    getNextPageParam: (last) => last.next,
    // A changed filter keeps the old list on screen until the new one arrives.
    placeholderData: keepPreviousData,
  })
  const entries = data?.pages.flatMap(page => page.entries) ?? []
  const filtered = !!(site || action || date)

  return <div className="space-y-6">
    <PageHeader title="Aktivitas" description="Catatan siapa melakukan apa di situs mana. Kunci, token, dan tautan login tidak pernah dicatat." />
    <div className="flex flex-wrap gap-2">
      <select aria-label="Situs" className={`${selectClass} min-w-0 max-w-full`} value={site} onChange={(event) => setSite(event.target.value)}>
        <option value="">Semua situs</option>
        {sites?.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
      </select>
      <select aria-label="Aksi" className={`${selectClass} min-w-0 max-w-full`} value={action} onChange={(event) => setAction(event.target.value)}>
        <option value="">Semua aksi</option>
        {ACTIVITY_ACTIONS.map(option => <option key={option}>{option}</option>)}
      </select>
      <Input type="date" aria-label="Tanggal" className="w-auto" value={date} onChange={(event) => setDate(event.target.value)} />
      {filtered && <Button variant="ghost" onClick={() => { setSite(''); setAction(''); setDate('') }}>Hapus filter</Button>}
    </div>

    {error ? <p className="text-sm text-destructive">{error.message}</p>
      : !data ? <p role="status" className="text-sm text-muted-foreground">Memuat aktivitas…</p>
        : !entries.length ? <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
          {filtered ? 'Tidak ada aktivitas yang cocok.' : 'Belum ada aktivitas.'}</p>
          : <div className="divide-y rounded-xl border bg-card">{entries.map(entry =>
            <div key={entry.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 p-3 text-sm">
              <span className="w-full shrink-0 text-xs text-muted-foreground sm:w-28">{formatDateTime(entry.at)}</span>
              <span className="min-w-0 flex-1 break-words"><b>{entry.action}</b>{entry.target && ` · ${entry.target}`}
                <span className="block text-xs text-muted-foreground">
                  {entry.site_name && (entry.site_exists && entry.site_id
                    ? <Link className="underline" to={`/app/situs/${entry.site_id}`}>{entry.site_name}</Link>
                    : `${entry.site_name} (dihapus)`)}
                  {entry.site_name && ' · '}oleh {entry.actor_name}{entry.detail && ` · ${entry.detail}`}
                </span>
              </span>
              <Badge variant={resultVariant(entry.result)}>{entry.result}</Badge>
            </div>)}</div>}
    {hasNextPage && <Button variant="outline" disabled={isFetchingNextPage} onClick={() => fetchNextPage()}>{isFetchingNextPage ? 'Memuat…' : 'Muat lagi'}</Button>}
  </div>
}
