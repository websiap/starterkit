/** @jsxImportSource react */
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CircleAlert, ExternalLink, Search } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { date } from '@/ui/shared'
import { compareVersions, type AdminApp, type AdminInstallation, type InstallationsSummary } from '../contract'

// `/admin/pemasangan`: who installed what, and how many run each version (to know who still runs an old one). The
// admin sees records only: the apps run in members' own accounts, out of the installer's reach.

const offeredOf = (app: AdminApp) => app.settings?.follow_latest ? app.latestCompleteVersion : app.settings?.offered_version ?? null

function InstallationsSkeleton() {
  return <div className="space-y-6">
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: 3 }, (_, index) => <Card key={index} className="gap-3">
        <CardHeader><Skeleton className="h-6 w-2/3" /></CardHeader>
        <CardContent className="flex gap-2"><Skeleton className="h-5 w-16 rounded-full" /><Skeleton className="h-5 w-16 rounded-full" /></CardContent>
      </Card>)}
    </div>
    <div className="space-y-2">
      {Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-14 w-full rounded-lg" />)}
    </div>
  </div>
}

export default function Installations() {
  const { data, error } = useQuery<{ installations: AdminInstallation[]; summary: InstallationsSummary }>({ queryKey: ['/api/admin/installations'] })
  const releases = useQuery<{ apps: AdminApp[] }>({ queryKey: ['/api/admin/releases'] })
  const [search, setSearch] = useState('')
  const [usecaseFilter, setUsecaseFilter] = useState<string>('all')
  const [versionFilter, setVersionFilter] = useState<string | null>(null)
  const [outdatedOnly, setOutdatedOnly] = useState(false)

  const appMeta = useMemo(() => new Map((releases.data?.apps ?? []).map(app => [app.usecase, {
    title: app.settings?.title ?? app.latest.title ?? app.usecase,
    offered: offeredOf(app),
  }])), [releases.data?.apps])

  const usecases = useMemo(() => [...new Set(data?.summary.map(row => row.usecase) ?? [])], [data?.summary])
  const isOutdated = (usecase: string, version: string) => {
    const offered = appMeta.get(usecase)?.offered
    return !!offered && compareVersions(offered, version) > 0
  }

  const allInstallations = data?.installations ?? []
  const outdatedCount = useMemo(() => allInstallations.filter(row => isOutdated(row.usecase, row.version)).length, [allInstallations, appMeta])

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return allInstallations.filter(row => {
      if (usecaseFilter !== 'all' && row.usecase !== usecaseFilter) return false
      if (versionFilter && row.version !== versionFilter) return false
      if (outdatedOnly && !isOutdated(row.usecase, row.version)) return false
      if (!needle) return true
      const title = (appMeta.get(row.usecase)?.title ?? '').toLowerCase()
      return row.username.toLowerCase().includes(needle)
        || row.usecase.toLowerCase().includes(needle)
        || title.includes(needle)
        || row.host.toLowerCase().includes(needle)
        || (row.custom_domain ?? '').toLowerCase().includes(needle)
        || row.account_name.toLowerCase().includes(needle)
    })
  }, [allInstallations, usecaseFilter, versionFilter, outdatedOnly, search, appMeta])

  const hasFilters = search.trim() !== '' || usecaseFilter !== 'all' || versionFilter !== null || outdatedOnly
  const clearFilters = () => { setSearch(''); setUsecaseFilter('all'); setVersionFilter(null); setOutdatedOnly(false) }

  function toggleUsecase(usecase: string) {
    if (usecaseFilter === usecase && !versionFilter) { setUsecaseFilter('all'); return }
    setUsecaseFilter(usecase)
    setVersionFilter(null)
  }

  function toggleVersion(usecase: string, version: string) {
    if (usecaseFilter === usecase && versionFilter === version) { setVersionFilter(null); return }
    setUsecaseFilter(usecase)
    setVersionFilter(version)
  }

  return <div className="max-w-6xl space-y-6">
    <header className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Pemasangan</h1>
      <p className="text-muted-foreground">Catatan pemasangan dan pembaruan oleh pengguna. Installer tidak bisa mengakses aplikasi mereka: tidak ada token yang disimpan.</p>
    </header>
    {error ? <Alert variant="destructive"><CircleAlert /><AlertDescription>{error.message}</AlertDescription></Alert>
      : !data ? <InstallationsSkeleton />
      : <>
        {usecases.length > 0 && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{usecases.map(usecase => {
          const rows = data.summary.filter(row => row.usecase === usecase)
          const activeCard = usecaseFilter === usecase
          const meta = appMeta.get(usecase)
          return <Card key={usecase} className={`gap-3 transition-colors ${activeCard ? 'border-primary ring-1 ring-primary/30' : ''}`}>
            <CardHeader>
              <CardTitle>
                <button type="button" onClick={() => toggleUsecase(usecase)} className="flex w-full items-baseline justify-between gap-2 text-left hover:text-primary">
                  <span className="truncate">{meta?.title ?? usecase}</span>
                  <span className="text-2xl tabular-nums">{rows.reduce((sum, row) => sum + row.count, 0)}</span>
                </button>
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-1.5">{rows.map(row => {
              const selected = usecaseFilter === usecase && versionFilter === row.version
              const old = isOutdated(usecase, row.version)
              return <button key={row.version} type="button" onClick={() => toggleVersion(usecase, row.version)} className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <Badge variant={selected ? 'default' : old ? 'warning' : 'secondary'}>v{row.version} · {row.count}</Badge>
              </button>
            })}</CardContent>
          </Card>
        })}</div>}

        {!allInstallations.length ? <p className="text-sm text-muted-foreground">Belum ada pemasangan.</p>
          : <>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Cari pengguna, aplikasi, alamat, akun…" aria-label="Cari pemasangan" className="pl-9" />
              </div>
              {usecases.length > 1 && <Select value={usecaseFilter} onValueChange={value => { setUsecaseFilter(value); setVersionFilter(null) }}>
                <SelectTrigger className="w-full sm:w-48" aria-label="Filter aplikasi"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Semua aplikasi</SelectItem>
                  {usecases.map(usecase => <SelectItem key={usecase} value={usecase}>{appMeta.get(usecase)?.title ?? usecase}</SelectItem>)}
                </SelectContent>
              </Select>}
              {outdatedCount > 0 && <Button type="button" size="sm" variant={outdatedOnly ? 'default' : 'outline'} onClick={() => setOutdatedOnly(value => !value)}>Versi lama saja ({outdatedCount})</Button>}
              {hasFilters && <Button type="button" size="sm" variant="ghost" onClick={clearFilters}>Atur ulang</Button>}
              <span className="ml-auto text-xs text-muted-foreground tabular-nums">{filtered.length} dari {allInstallations.length}</span>
            </div>

            {!filtered.length ? <p className="py-8 text-center text-sm text-muted-foreground">Tidak ada pemasangan yang cocok dengan filter.</p>
              : <>
                {/* Mobile card list */}
                <ul className="space-y-2.5 md:hidden">{filtered.map(row => {
                  const address = row.custom_domain ?? row.host
                  const meta = appMeta.get(row.usecase)
                  const old = isOutdated(row.usecase, row.version)
                  return <li key={row.id} className="space-y-2 rounded-xl border bg-card p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{meta?.title ?? row.usecase}</span>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="secondary">v{row.version}</Badge>
                        {old && <Badge variant="warning" title={`Ditawarkan v${meta?.offered}`}>Lama</Badge>}
                      </div>
                    </div>
                    <a className="inline-flex items-center gap-1 text-sm break-all underline" href={`https://${address}`} target="_blank" rel="noreferrer">{address}<ExternalLink className="size-3 shrink-0" /></a>
                    {row.custom_domain && <p className="font-mono text-xs break-all text-muted-foreground">{row.host}</p>}
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-1 border-t pt-2 text-xs">
                      <div><dt className="text-muted-foreground">Pengguna</dt><dd className="font-medium break-words">{row.username}</dd></div>
                      <div><dt className="text-muted-foreground">Akun Cloudflare</dt><dd className="truncate font-medium">{row.account_name}</dd></div>
                      <div className="col-span-2"><dt className="text-muted-foreground">Diperbarui</dt><dd>{date.format(new Date(row.updated_at))}</dd></div>
                    </dl>
                  </li>
                })}</ul>

                {/* Desktop table */}
                <div className="hidden rounded-lg border md:block"><Table>
                  <TableHeader><TableRow><TableHead>Pengguna</TableHead><TableHead>Aplikasi</TableHead><TableHead>Alamat</TableHead><TableHead>Akun Cloudflare</TableHead><TableHead>Diperbarui</TableHead></TableRow></TableHeader>
                  <TableBody>{filtered.map(row => {
                    const address = row.custom_domain ?? row.host
                    const meta = appMeta.get(row.usecase)
                    const old = isOutdated(row.usecase, row.version)
                    return <TableRow key={row.id}>
                      <TableCell className="font-medium">{row.username}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <span>{meta?.title ?? row.usecase}</span>
                          <span className="text-muted-foreground">v{row.version}</span>
                          {old && <Badge variant="warning" title={`Ditawarkan v${meta?.offered}`}>Lama</Badge>}
                        </div>
                      </TableCell>
                      <TableCell>
                        <a className="inline-flex items-center gap-1 underline" href={`https://${address}`} target="_blank" rel="noreferrer">{address}<ExternalLink className="size-3 shrink-0" /></a>
                        {row.custom_domain && <div className="font-mono text-xs text-muted-foreground">{row.host}</div>}
                      </TableCell>
                      <TableCell>{row.account_name}</TableCell>
                      <TableCell className="text-muted-foreground">{date.format(new Date(row.updated_at))}</TableCell>
                    </TableRow>
                  })}</TableBody>
                </Table></div>
              </>}
          </>}
        {allInstallations.length === 500 && <p className="text-xs text-muted-foreground">Menampilkan 500 pemasangan terbaru.</p>}
      </>}
  </div>
}
