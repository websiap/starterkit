/** @jsxImportSource react */
// The routes of the estimate form: new (`?from=<id>` duplicates, `?contact=<id>` starts for a customer) and edit.
import { useQuery } from '@tanstack/react-query'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState } from '@/ui/page'
import type { Contact } from '@/features/contacts/contract'
import type { TaxRate } from '@/features/items/contract'
import { useBooksState } from '@/features/ledger/app/ui'
import type { Account } from '@/features/ledger/contract'
import type { Estimate } from '../contract'
import { EstimateForm } from './EstimateForm'

const Loading = () => <div className="space-y-4"><Skeleton className="h-8 w-64" /><Skeleton className="h-24 w-full" /><Skeleton className="h-48 w-full" /></div>
const isId = (text: string | null): text is string => !!text && /^\d+$/.test(text)

function useFormLookups() {
  const books = useBooksState()
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'] })
  const taxes = useQuery<{ items: TaxRate[] }>({ queryKey: ['/api/tax-rates'] })
  return { pending: books.isPending || accounts.isPending || taxes.isPending }
}

export function NewEstimate() {
  const [params] = useSearchParams()
  const from = params.get('from')
  const contactId = params.get('contact')
  const lookups = useFormLookups()
  const copy = useQuery<Estimate>({ queryKey: [`/api/estimates/${from}`], enabled: isId(from) })
  const contact = useQuery<Contact>({ queryKey: [`/api/contacts/${contactId}`], enabled: isId(contactId) && !isId(from) })
  const waiting = (isId(from) && copy.isPending && !copy.error) || (isId(contactId) && !isId(from) && contact.isPending && !contact.error)
  if (lookups.pending || waiting) return <Loading />
  if (copy.error) return <EmptyState title="Penawaran yang mau diduplikat tidak ditemukan." description={copy.error.message} />
  return <EstimateForm key={`${from ?? ''}-${contactId ?? 'new'}`} copy={copy.data} contact={contact.data} />
}

export function EditEstimate() {
  const { id } = useParams()
  const lookups = useFormLookups()
  const estimate = useQuery<Estimate>({ queryKey: [`/api/estimates/${id}`] })
  if (lookups.pending || estimate.isPending) return <Loading />
  if (estimate.error) return <EmptyState title="Penawaran tidak ditemukan." description={estimate.error.message} />
  if (estimate.data.status === 'converted') {
    return <EmptyState title={`${estimate.data.number} sudah dijadikan faktur`} description="Penawaran yang sudah jadi faktur tidak bisa diubah. Hapus fakturnya dulu bila penawaran perlu diubah."
      action={<Button variant="outline" asChild><Link to={`/app/estimates?view=${estimate.data.id}`}>Lihat penawaran</Link></Button>} />
  }
  return <EstimateForm key={`${estimate.data.id}-${estimate.data.version}`} estimate={estimate.data} />
}
