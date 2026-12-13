/** @jsxImportSource react */
import { useNavigate, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { FileText } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import type { ListPage } from '@/features/list/contract'
import type { ReportSummary } from '../contract'
import { fullDate, when } from './format'
import { FormError, Row, Rows } from './parts'
import { reportLine } from './ReportView'
import { SyncStatus } from './Sync'
import { useOfficer } from './use-officer'

const SIZE = 20
/** The officer's own submitted reports. */
export default function History() {
  const officer = useOfficer()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const page = Math.max(1, Number(params.get('page')) || 1)
  const { data, error } = useQuery<ListPage<ReportSummary>>({ queryKey: [`/api/posjaga/reports?page=${page}`], placeholderData: keepPreviousData })
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / SIZE))
  return <div className="mx-auto w-full max-w-2xl space-y-6">
    <SyncStatus live={officer} />
    <PageHeader title="Riwayat" description="Laporan shift yang sudah Anda kirim." />
    {error && !data ? <FormError>{error instanceof TypeError ? 'Riwayat perlu koneksi internet.' : error.message}</FormError> : !data ? <Skeleton className="h-48 w-full" />
      : !data.items.length ? <EmptyState icon={FileText} title="Belum ada laporan" description="Laporan muncul di sini setelah shift ditutup dan terkirim." />
      : <Rows>{data.items.map((report) => <Row key={report.id} title={`Shift ${report.slot_name}, ${fullDate(report.started_at)}`} detail={`${reportLine(report)} · dikirim ${when(report.submitted_at)}`} aside={report.problems ? <Badge variant="outline">Ada temuan</Badge> : undefined} onOpen={() => navigate(`/app/history/${report.id}`)} />)}</Rows>}
    {pages > 1 && <div className="flex items-center justify-between"><Button variant="outline" disabled={page <= 1} onClick={() => setParams({ page: String(page - 1) })}>Sebelumnya</Button><span className="text-sm text-muted-foreground tabular-nums">{page} dari {pages}</span><Button variant="outline" disabled={page >= pages} onClick={() => setParams({ page: String(page + 1) })}>Berikutnya</Button></div>}
  </div>
}
