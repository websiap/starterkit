/** @jsxImportSource react */
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Building2, ChevronRight, ChevronsUpDown, Globe } from 'lucide-react'
import { AccountFilter, CopyButton, FilterToolbar, GroupToggle, rankDomainMatch, SearchInput, shortAccountName, TableSkeleton, useGroupedPreference, useParamPatch } from '@/features/cf/admin/shared'
import type { DnsZone, RecordHit } from '@/features/cfdns/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card } from '@/ui/components/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { EmptyState, PageHeader } from '@/ui/page'
import ZoneSheet from './ZoneSheet'

type SortKey = 'name' | 'account' | 'records' | 'plan' | 'status'

function SortHead({ label, active, desc, onSort, className }: { label: string; active: boolean; desc: boolean; onSort: () => void; className?: string }) {
  const Icon = !active ? ChevronsUpDown : desc ? ArrowDown : ArrowUp
  return <TableHead className={className}>
    <Button type="button" variant="ghost" size="sm" className="-ml-2.5 h-8 text-xs font-medium data-[active=true]:text-foreground" data-active={active} onClick={onSort}>
      {label}<Icon className="size-3.5" />
    </Button>
  </TableHead>
}

/** /admin/dns: every account's zones (flat sortable table or grouped by account), and cross-account record search. */
export default function DnsIndex() {
  const { data: zones, error } = useQuery<DnsZone[]>({ queryKey: ['/api/admin/cfdns/zones'] })
  const [params, setParam] = useParamPatch()
  const openZone = zones?.find((z) => z.zone_id === params.get('zone')) ?? null
  const search = params.get('search') ?? ''
  const account = params.get('account') ?? ''
  const statusFilter = params.get('status') ?? ''
  const [grouped, setGrouped] = useGroupedPreference('cf:dns:grouped', false)
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'name', desc: false })

  const openZoneLink = (zoneId: string, recordQ?: string) => {
    const next = new URLSearchParams(params)
    next.set('zone', zoneId)
    if (recordQ) next.set('q', recordQ)
    else next.delete('q')
    return `/admin/dns?${next}`
  }

  const closeZone = () => setParam({ zone: '', q: '' }, { push: true })

  const term = search.trim()
  const hitsQuery = useQuery<RecordHit[]>({ queryKey: [`/api/admin/cfdns/search?q=${encodeURIComponent(term)}`], enabled: term.length >= 2 })
  const recordHits = useMemo(() => (hitsQuery.data ?? []).filter((h) => !account || h.account_id === account), [hitsQuery.data, account])

  const accountOptions = useMemo(() => {
    const map = new Map<string, { account_id: string; name: string; count: number }>()
    for (const z of zones ?? []) {
      const existing = map.get(z.account_id)
      if (existing) existing.count++
      else map.set(z.account_id, { account_id: z.account_id, name: z.account_name, count: 1 })
    }
    return [...map.values()]
  }, [zones])

  const toggleSort = (key: SortKey) => setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: false }))

  const matched = useMemo(() => {
    const q = search.trim()
    const list = (zones ?? [])
      .filter((z) => (!account || z.account_id === account) && (!statusFilter || (statusFilter === 'other' ? z.status !== 'active' : z.status === statusFilter)))
      .map((z) => ({ z, rank: rankDomainMatch(z.name, q) }))
      .filter(({ rank }) => !q || rank >= 0)

    list.sort((a, b) => {
      if (q && a.rank !== b.rank) return a.rank - b.rank
      const dir = sort.desc ? -1 : 1
      switch (sort.key) {
        case 'account': return dir * shortAccountName(a.z.account_name).localeCompare(shortAccountName(b.z.account_name)) || a.z.name.localeCompare(b.z.name)
        case 'records': return dir * (a.z.records - b.z.records) || a.z.name.localeCompare(b.z.name)
        case 'plan': return dir * (a.z.plan || '').localeCompare(b.z.plan || '') || a.z.name.localeCompare(b.z.name)
        case 'status': return dir * a.z.status.localeCompare(b.z.status) || a.z.name.localeCompare(b.z.name)
        default: return dir * a.z.name.localeCompare(b.z.name)
      }
    })
    return list.map(({ z }) => z)
  }, [zones, account, statusFilter, search, sort])

  const groups = useMemo(() => {
    const byAccount = new Map<string, { name: string; zones: DnsZone[] }>()
    for (const z of matched) {
      const g = byAccount.get(z.account_id) ?? { name: z.account_name, zones: [] }
      g.zones.push(z)
      byAccount.set(z.account_id, g)
    }
    return [...byAccount].sort((a, b) => shortAccountName(a[1].name).localeCompare(shortAccountName(b[1].name)))
  }, [matched])

  const hasFilter = !!(search || account || statusFilter)
  const reset = () => setParam({ search: '', account: '', status: '' })

  // When searching by IP/record value (0 domain matches, >=1 record hits), show records first so the user sees results immediately.
  const recordsFirst = term.length >= 2 && matched.length === 0 && recordHits.length > 0

  const renderZoneTable = (list: DnsZone[], showAccount: boolean) => <>
    <div className="sm:hidden">
      {!zones && !error && <div className="divide-y">
        {Array.from({ length: 5 }, (_, i) => <div key={i} className="space-y-2 p-4"><Skeleton className="h-4 w-48" /><Skeleton className="h-3 w-36" /></div>)}
      </div>}
      {list.length > 0 && <ul role="list" className="divide-y">
        {list.map((z) => <li key={z.zone_id} className="cursor-pointer space-y-1.5 p-4 active:bg-muted/50" onClick={(e) => {
          if ((e.target as HTMLElement).closest('a, button')) return
          setParam({ zone: z.zone_id })
        }}>
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
              <Link to={openZoneLink(z.zone_id)} className="inline-flex min-w-0 items-start gap-2 text-sm font-medium hover:underline">
                <Globe className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 break-all">{z.name}</span>
              </Link>
              {!z.canEdit && <Badge variant="outline">hanya baca</Badge>}
            </div>
            <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pl-6 text-xs text-muted-foreground">
            {z.status === 'active' ? <Badge variant="success">aktif</Badge> : <Badge variant="warning">{z.status === 'pending' ? 'menunggu NS' : z.status}</Badge>}
            <span className="tabular-nums">{z.records} record</span>
            {z.plan && <><span>·</span><span>{z.plan}</span></>}
            {showAccount && <><span>·</span><span className="min-w-0 break-all" title={z.account_name}>{shortAccountName(z.account_name)}</span></>}
          </div>
        </li>)}
      </ul>}
      {zones && !list.length && <div className="space-y-2 px-4 py-10 text-center text-sm text-muted-foreground">
        <p>{hasFilter ? 'Tidak ada domain yang cocok dengan filter saat ini.' : 'Belum ada domain.'}</p>
        {hasFilter && <Button variant="outline" size="sm" onClick={reset}>Atur ulang filter</Button>}
      </div>}
    </div>
    <div className="hidden sm:block"><Table>
      <TableHeader><TableRow>
        <SortHead label="Domain" active={sort.key === 'name'} desc={sort.desc} onSort={() => toggleSort('name')} />
        {showAccount && <SortHead label="Akun" active={sort.key === 'account'} desc={sort.desc} onSort={() => toggleSort('account')} />}
        <SortHead label="Record" active={sort.key === 'records'} desc={sort.desc} onSort={() => toggleSort('records')} className="text-right" />
        <SortHead label="Plan" active={sort.key === 'plan'} desc={sort.desc} onSort={() => toggleSort('plan')} />
        <SortHead label="Status" active={sort.key === 'status'} desc={sort.desc} onSort={() => toggleSort('status')} />
        <TableHead className="w-8" />
      </TableRow></TableHeader>
      <TableBody>
        {!zones && !error && <TableSkeleton columns={showAccount ? 6 : 5} rows={6} />}
        {list.map((z) => <TableRow key={z.zone_id} className="group cursor-pointer" onClick={(e) => {
          if ((e.target as HTMLElement).closest('a, button')) return
          setParam({ zone: z.zone_id })
        }}>
          <TableCell className="font-medium">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Link to={openZoneLink(z.zone_id)} className="inline-flex items-center gap-2 hover:underline"><Globe className="size-4 shrink-0 text-muted-foreground" />{z.name}</Link>
              {!z.canEdit && <Badge variant="outline">hanya baca</Badge>}
            </div>
          </TableCell>
          {showAccount && <TableCell className="text-muted-foreground" title={z.account_name}>{shortAccountName(z.account_name)}</TableCell>}
          <TableCell className="text-right tabular-nums text-muted-foreground">{z.records}</TableCell>
          <TableCell className="text-muted-foreground">{z.plan || '–'}</TableCell>
          <TableCell>{z.status === 'active' ? <Badge variant="success">aktif</Badge> : <Badge variant="warning">{z.status === 'pending' ? 'menunggu NS' : z.status}</Badge>}</TableCell>
          <TableCell className="text-right"><ChevronRight className="inline size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" /></TableCell>
        </TableRow>)}
        {zones && !list.length && <TableRow><TableCell colSpan={showAccount ? 6 : 5} className="py-10 text-center text-muted-foreground">
          <div className="space-y-2">
            <p>{hasFilter ? 'Tidak ada domain yang cocok dengan filter saat ini.' : 'Belum ada domain.'}</p>
            {hasFilter && <Button variant="outline" size="sm" onClick={reset}>Atur ulang filter</Button>}
          </div>
        </TableCell></TableRow>}
      </TableBody>
    </Table></div>
  </>

  const domainsSection = zones && !zones.length
    ? <EmptyState icon={Globe} title="Belum ada domain" description="Domain muncul setelah token ditambahkan dan disinkronkan." />
    : grouped && matched.length > 0
      ? <div className="space-y-4">
        {groups.map(([accountId, g]) => <Card key={accountId} className="gap-0 py-0">
          <div className="flex items-center gap-2 border-b px-5 py-3">
            <Building2 className="size-4 text-muted-foreground" />
            <b title={g.name}>{shortAccountName(g.name)}</b>
            <span className="text-xs text-muted-foreground tabular-nums">{g.zones.length} domain</span>
          </div>
          {renderZoneTable(g.zones, false)}
        </Card>)}
      </div>
      : <Card className="gap-0 py-0">{renderZoneTable(matched, true)}</Card>

  const recordsSection = term.length >= 2 && <div className="space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-sm font-medium">
        Record DNS yang cocok {hitsQuery.data && <span className="text-muted-foreground tabular-nums">({recordHits.length}{hitsQuery.data.length === 100 ? '+' : ''})</span>}
      </h2>
      {recordsFirst && <span className="text-xs text-muted-foreground">Tidak ada nama domain cocok; menampilkan hasil record DNS.</span>}
    </div>
    <Card className="gap-0 py-0">
      <div className="sm:hidden">
        {!hitsQuery.data && !hitsQuery.error && <div className="divide-y">
          {Array.from({ length: 3 }, (_, i) => <div key={i} className="space-y-2 p-4"><Skeleton className="h-4 w-48" /><Skeleton className="h-3 w-36" /></div>)}
        </div>}
        {recordHits.length > 0 && <ul role="list" className="divide-y">
          {recordHits.map((h) => <li key={h.record_id} className="space-y-1.5 p-4">
            <div className="flex items-start gap-2">
              <Badge variant="secondary" className="shrink-0">{h.type}</Badge>
              <Link className="min-w-0 flex-1 break-all text-sm font-medium hover:underline" to={openZoneLink(h.zone_id, h.name)}>{h.name}</Link>
            </div>
            <div className="flex items-start gap-1">
              <span className="min-w-0 flex-1 break-all font-mono text-xs text-foreground" title={h.content}>{h.content}</span>
              <CopyButton text={h.content} label={`Salin isi ${h.name}`} successMessage="Isi record disalin" />
            </div>
            <div className="break-all text-xs text-muted-foreground" title={h.account_name}>{shortAccountName(h.account_name)}</div>
          </li>)}
        </ul>}
        {hitsQuery.data && !recordHits.length && <div className="px-4 py-6 text-center text-sm text-muted-foreground">Tidak ada record DNS yang cocok.</div>}
        {hitsQuery.error && <div className="px-4 py-6 text-center text-sm text-destructive">{hitsQuery.error.message}</div>}
      </div>
      <div className="hidden sm:block"><Table>
        <TableHeader><TableRow><TableHead>Tipe</TableHead><TableHead>Nama</TableHead><TableHead>Isi</TableHead><TableHead>Akun</TableHead></TableRow></TableHeader>
        <TableBody>
          {!hitsQuery.data && !hitsQuery.error && <TableSkeleton columns={4} rows={3} />}
          {recordHits.map((h) => <TableRow key={h.record_id}>
            <TableCell><Badge variant="secondary">{h.type}</Badge></TableCell>
            <TableCell><Link className="font-medium hover:underline" to={openZoneLink(h.zone_id, h.name)}>{h.name}</Link></TableCell>
            <TableCell className="max-w-96">
              <div className="flex items-center gap-1">
                <span className="truncate font-mono text-xs" title={h.content}>{h.content}</span>
                <CopyButton text={h.content} label={`Salin isi ${h.name}`} successMessage="Isi record disalin" />
              </div>
            </TableCell>
            <TableCell className="text-muted-foreground" title={h.account_name}>{shortAccountName(h.account_name)}</TableCell>
          </TableRow>)}
          {hitsQuery.data && !recordHits.length && <TableRow><TableCell colSpan={4} className="py-6 text-center text-muted-foreground">Tidak ada record DNS yang cocok.</TableCell></TableRow>}
          {hitsQuery.error && <TableRow><TableCell colSpan={4} className="py-6 text-center text-destructive">{hitsQuery.error.message}</TableCell></TableRow>}
        </TableBody>
      </Table></div>
    </Card>
  </div>

  return <div className="space-y-5">
    <PageHeader title="DNS" description="Pilih domain untuk membuka dan mengubah record-nya secara langsung dari Cloudflare. Pencarian mencakup domain dan snapshot record semua akun." />
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}

    <FilterToolbar
      active={hasFilter}
      onReset={reset}
      count={zones ? (hasFilter ? `${matched.length} dari ${zones.length} domain` : `${zones.length} domain`) : undefined}
    >
      <SearchInput value={search} onChange={(v) => setParam({ search: v })} placeholder="Cari domain, nama record, IP, atau target…" />
      <AccountFilter accounts={accountOptions} value={account} onChange={(v) => setParam({ account: v })} />
      <Select value={statusFilter || 'all'} onValueChange={(v) => setParam({ status: v === 'all' ? '' : v })}>
        <SelectTrigger className="w-full sm:w-40" aria-label="Filter status domain"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Semua status</SelectItem>
          <SelectItem value="active">Aktif</SelectItem>
          <SelectItem value="other">Menunggu NS / lainnya</SelectItem>
        </SelectContent>
      </Select>
      <GroupToggle grouped={grouped} onChange={setGrouped} />
    </FilterToolbar>

    {recordsFirst ? recordsSection : <>{domainsSection}{recordsSection}</>}

    <ZoneSheet zone={openZone} initialQ={params.get('q')} onClose={closeZone} />
  </div>
}
