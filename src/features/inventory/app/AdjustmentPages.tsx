/** @jsxImportSource react */
// The routes of the adjustment form: new and edit. They wait for the books and the adjustment, so the form starts with its final values.
import { useQuery } from '@tanstack/react-query'
import { useParams } from 'react-router-dom'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState } from '@/ui/page'
import { useBooksState } from '@/features/ledger/app/ui'
import type { Adjustment } from '../contract'
import { AdjustmentForm } from './AdjustmentForm'

const Loading = () => <div className="space-y-4"><Skeleton className="h-8 w-64" /><Skeleton className="h-24 w-full" /><Skeleton className="h-48 w-full" /></div>

export function NewAdjustment() {
  const books = useBooksState()
  if (books.isPending) return <Loading />
  return <AdjustmentForm />
}

export function EditAdjustment() {
  const { id } = useParams()
  const books = useBooksState()
  const adjustment = useQuery<Adjustment>({ queryKey: [`/api/inventory/adjustments/${id}`] })
  if (books.isPending || adjustment.isPending) return <Loading />
  if (adjustment.error) return <EmptyState title="Penyesuaian tidak ditemukan." description={adjustment.error.message} />
  return <AdjustmentForm key={`${adjustment.data.id}-${adjustment.data.version}`} adjustment={adjustment.data} />
}
