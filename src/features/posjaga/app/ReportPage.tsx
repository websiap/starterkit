/** @jsxImportSource react */
import type { ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import type { Report } from '../contract'
import { FormError } from './parts'
import { ReportView } from './ReportView'

/** A report's page, for its officer (`/app/history/:id`) and for admins (`/admin/reports/:id`). */
export function ReportPage({ api, back, actions }: { api: string; back: { to: string; label: string }; actions?: (report: Report) => ReactNode }) {
  const { id } = useParams()
  const { data, error } = useQuery<Report>({ queryKey: [`${api}/${id}`] })
  return <div className="mx-auto w-full max-w-3xl space-y-4">
    <Button asChild variant="ghost" size="sm" className="no-print -ml-2"><Link to={back.to}><ChevronLeft />{back.label}</Link></Button>
    {data ? <ReportView report={data} actions={actions?.(data)} /> : error ? <FormError>{error instanceof TypeError ? 'Laporan perlu koneksi internet.' : error.message}</FormError> : <Skeleton className="h-96 w-full" />}
  </div>
}
