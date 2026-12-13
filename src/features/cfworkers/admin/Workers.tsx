/** @jsxImportSource react */
import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Building2, Cpu, Lock } from 'lucide-react'
import { AccountFilter, FilterToolbar, GroupToggle, SearchInput, shortAccountName, useGroupedPreference } from '@/features/cf/admin/shared'
import type { Worker, WorkersPage } from '@/features/cfworkers/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card } from '@/ui/components/card'
import { EmptyState, PageHeader } from '@/ui/page'
import { WorkerSheet } from './WorkerSheet'
import { WorkerTable, workerText } from './WorkerTable'

const workerKey = (w: Worker) => `${w.account_id}/${w.name}`

/** /admin/workers: Workers across accounts (flat table or grouped by account), read-only. `?worker=<account>/<name>` opens the detail sheet. */
export default function Workers() {
  const { data, error } = useQuery<WorkersPage>({ queryKey: ['/api/admin/cfworkers'] })
  const [params, setParams] = useSearchParams()
  const only = params.get('account') ?? ''
  const q = params.get('q') ?? ''
  const openKey = params.get('worker') ?? ''
  const [grouped, setGrouped] = useGroupedPreference('cf:workers:grouped', false)

  const setParam = (patch: Record<string, string>) => setParams((current) => {
    const next = new URLSearchParams(current)
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    return next
  }, { replace: true })

  const term = q.trim().toLowerCase()
  const matches = (w: Worker) => !term || workerText(w).includes(term)

  const accountOptions = useMemo(() => {
    const counts = new Map<string, number>()
    for (const w of data?.workers ?? []) counts.set(w.account_id, (counts.get(w.account_id) ?? 0) + 1)
    return (data?.accounts ?? []).map((a) => ({ account_id: a.account_id, name: a.name, count: counts.get(a.account_id) ?? 0 }))
  }, [data])

  const filteredWorkers = useMemo(() =>
    (data?.workers ?? []).filter((w) => (!only || w.account_id === only) && matches(w)),
  [data, only, term])

  const visibleAccounts = useMemo(() =>
    (data?.accounts ?? []).filter((a) => (!only || a.account_id === only) && (!term || data!.workers.some((w) => w.account_id === a.account_id && matches(w)))),
  [data, only, term])

  const unreadable = useMemo(() =>
    (data?.accounts ?? []).filter((a) => !a.canRead && (!only || a.account_id === only)),
  [data, only])

  const openWorker = useMemo(() =>
    openKey ? (data?.workers.find((w) => workerKey(w) === openKey) ?? null) : null,
  [data, openKey])

  const hasFilter = !!(q || only)
  const reset = () => setParam({ q: '', account: '' })

  return <div className="space-y-5">
    <PageHeader title="Workers" description="Worker di setiap akun beserta custom domain, route, dan repo-nya, hanya baca. Dibaca dari snapshot, diperbarui setiap sinkronisasi." />
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}

    {data && !data.accounts.length ? <EmptyState icon={Cpu} title="Belum ada akun Workers" description="Workers muncul setelah token ditambahkan dan disinkronkan." />
    : <>
      <FilterToolbar
        active={hasFilter}
        onReset={reset}
        count={data ? (hasFilter ? `${filteredWorkers.length} dari ${data.workers.length} Worker` : `${data.workers.length} Worker`) : undefined}
      >
        <SearchInput value={q} onChange={(v) => setParam({ q: v })} placeholder="Cari Worker, URL, route, repo GitHub, atau akun…" />
        <AccountFilter accounts={accountOptions} value={only} onChange={(v) => setParam({ account: v })} />
        <GroupToggle grouped={grouped} onChange={setGrouped} />
      </FilterToolbar>

      {!grouped && unreadable.length > 0 && <Alert>
        <Lock className="size-4" />
        <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>
            <b>{unreadable.length} akun</b> belum memiliki izin baca Workers:{' '}
            {unreadable.map((a, i) => <span key={a.account_id}>{i > 0 && ', '}
              <Link className="underline underline-offset-2" to={`/admin/akun#token-${a.token_id}`} title={a.name}>{shortAccountName(a.name)}</Link>
            </span>)}.
          </span>
        </AlertDescription>
      </Alert>}

      {grouped ? (
        !data && !error
          ? <Card className="gap-0 py-0"><WorkerTable workers={[]} loading empty="" /></Card>
          : visibleAccounts.length ? <div className="space-y-4">
            {visibleAccounts.map((a) => {
              const workers = data!.workers.filter((w) => w.account_id === a.account_id && matches(w))
              return <Card key={a.account_id} className="gap-0 py-0">
                <div className="flex flex-wrap items-center gap-2 border-b px-5 py-3">
                  <Building2 className="size-4 text-muted-foreground" />
                  <b title={a.name}>{shortAccountName(a.name)}</b>
                  {a.canRead && <span className="text-xs text-muted-foreground tabular-nums">{workers.length} Worker</span>}
                  {a.canRead && !a.canRoutes && <span className="text-xs text-muted-foreground">· route tidak terbaca (token kurang izin Workers Routes)</span>}
                </div>
                {a.canRead ? <WorkerTable workers={workers} empty="Belum ada Worker di akun ini." onOpen={(w) => setParam({ worker: workerKey(w) })} />
                  : <div className="flex flex-wrap items-center gap-3 px-5 py-4 text-sm text-muted-foreground"><Lock className="size-4" />Token akun ini belum bisa membaca Workers.
                    <Button variant="outline" size="sm" className="ml-auto" asChild><Link to={`/admin/akun#token-${a.token_id}`}>Ganti token</Link></Button></div>}
              </Card>
            })}
          </div>
          : <Card className="py-10 text-center text-sm text-muted-foreground">
            <div className="space-y-2">
              <p>Tidak ada Worker yang cocok dengan filter saat ini.</p>
              {hasFilter && <Button variant="outline" size="sm" onClick={reset}>Atur ulang filter</Button>}
            </div>
          </Card>
      ) : <Card className="gap-0 py-0">
        <WorkerTable
          workers={filteredWorkers}
          withAccount
          loading={!data && !error}
          empty={hasFilter ? 'Tidak ada Worker yang cocok dengan filter saat ini.' : 'Belum ada Worker.'}
          onOpen={(w) => setParam({ worker: workerKey(w) })}
        />
      </Card>}
    </>}

    <WorkerSheet worker={openWorker} onClose={() => setParam({ worker: '' })} />
  </div>
}
