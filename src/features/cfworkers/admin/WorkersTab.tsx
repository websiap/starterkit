/** @jsxImportSource react */
import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import type { OverviewTabProps } from '@/features/cf/admin/tabs'
import type { Worker, WorkersPage } from '@/features/cfworkers/contract'
import { Card } from '@/ui/components/card'
import { WorkerSheet } from './WorkerSheet'
import { WorkerTable, workerText } from './WorkerTable'

const workerKey = (w: Worker) => `${w.account_id}/${w.name}`

function filterWorkers(data: WorkersPage | undefined, { q, account }: OverviewTabProps) {
  const term = q.trim().toLowerCase()
  return (data?.workers ?? []).filter((w) => (!account || w.account_id === account) && (!term || workerText(w).includes(term)))
}

export function useWorkersCount(props: OverviewTabProps) {
  const { data } = useQuery<WorkersPage>({ queryKey: ['/api/admin/cfworkers'] })
  return useMemo(() => (data ? filterWorkers(data, props).length : undefined), [data, props.q, props.account])
}

/** The overview's "Workers" tab: every Worker of every account, from the snapshot. */
export default function WorkersTab({ q, account }: OverviewTabProps) {
  const { data, error } = useQuery<WorkersPage>({ queryKey: ['/api/admin/cfworkers'] })
  const [params, setParams] = useSearchParams()
  const rows = useMemo(() => filterWorkers(data, { q, account }), [data, q, account])
  const openKey = params.get('worker') ?? ''
  const open = useMemo(() => (openKey ? data?.workers.find((w) => workerKey(w) === openKey) ?? null : null), [data, openKey])

  const setOpen = (w: Worker | null) => setParams((current) => {
    const next = new URLSearchParams(current)
    if (w) next.set('worker', workerKey(w))
    else next.delete('worker')
    return next
  }, { replace: true })

  return <Card className="gap-0 py-0">
    {error ? <p className="px-5 py-8 text-center text-sm text-destructive">{error.message}</p>
      : <WorkerTable workers={rows} withAccount loading={!data && !error} empty="Tidak ada Worker yang cocok." onOpen={setOpen} />}
    <WorkerSheet worker={open} onClose={() => setOpen(null)} />
  </Card>
}
