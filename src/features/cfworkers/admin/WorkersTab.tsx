/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import type { OverviewTabProps } from '@/features/cf/admin/tabs'
import { useState } from 'react'
import type { Worker, WorkersPage } from '@/features/cfworkers/contract'
import { Card } from '@/ui/components/card'
import { WorkerSheet } from './WorkerSheet'
import { WorkerTable, workerText } from './WorkerTable'

/** The overview's "Workers" tab: every Worker of every account, from the snapshot. */
export default function WorkersTab({ q, account }: OverviewTabProps) {
  const { data, error } = useQuery<WorkersPage>({ queryKey: ['/api/admin/cfworkers'] })
  const rows = (data?.workers ?? []).filter((w) => (!account || w.account_id === account)
    && (!q || workerText(w).includes(q.toLowerCase())))
  const [open, setOpen] = useState<Worker | null>(null)
  return <Card className="gap-0 py-0">
    {error ? <p className="px-5 py-8 text-center text-sm text-destructive">{error.message}</p>
      : <WorkerTable workers={rows} withAccount empty={data ? 'Tidak ada Worker yang cocok.' : 'Memuat…'} onOpen={setOpen} />}
    <WorkerSheet worker={open} onClose={() => setOpen(null)} />
  </Card>
}
