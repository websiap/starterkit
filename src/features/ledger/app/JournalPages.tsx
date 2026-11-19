/** @jsxImportSource react */
// The routes of the journal form: new (optionally a duplicate, `?from=<id>`) and edit. They wait for the books and the
// journal, so the form starts with its final values.
import { useQuery } from '@tanstack/react-query'
import { useParams, useSearchParams } from 'react-router-dom'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState } from '@/ui/page'
import type { Journal } from '../contract'
import { JournalForm } from './JournalForm'
import { useBooksState } from './ui'

const Loading = () => <div className="space-y-4"><Skeleton className="h-8 w-64" /><Skeleton className="h-24 w-full" /><Skeleton className="h-48 w-full" /></div>

export function NewJournal() {
  const [params] = useSearchParams()
  const from = params.get('from')
  const books = useBooksState()
  const copy = useQuery<Journal>({ queryKey: [`/api/ledger/journals/${from}`], enabled: !!from && /^\d+$/.test(from) })
  if (books.isPending || (from && copy.isPending)) return <Loading />
  if (copy.error) return <EmptyState title="Jurnal yang mau diduplikat tidak ditemukan." description={copy.error.message} />
  return <JournalForm key={from ?? 'new'} copy={copy.data} />
}

export function EditJournal() {
  const { id } = useParams()
  const books = useBooksState()
  const journal = useQuery<Journal>({ queryKey: [`/api/ledger/journals/${id}`] })
  if (books.isPending || journal.isPending) return <Loading />
  if (journal.error) return <EmptyState title="Jurnal tidak ditemukan." description={journal.error.message} />
  return <JournalForm key={`${journal.data.id}-${journal.data.version}`} journal={journal.data} />
}
