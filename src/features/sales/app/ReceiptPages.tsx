/** @jsxImportSource react */
// The routes of the receipt form: new (`?from=<id>` duplicates, `?contact=<id>` starts for a customer) and edit.
import { useQuery } from '@tanstack/react-query'
import { useParams, useSearchParams } from 'react-router-dom'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState } from '@/ui/page'
import type { Contact } from '@/features/contacts/contract'
import type { TaxRate } from '@/features/items/contract'
import { useBooksState } from '@/features/ledger/app/ui'
import type { Account } from '@/features/ledger/contract'
import type { Receipt } from '../contract'
import { ReceiptForm } from './ReceiptForm'

const Loading = () => <div className="space-y-4"><Skeleton className="h-8 w-64" /><Skeleton className="h-24 w-full" /><Skeleton className="h-48 w-full" /></div>
const isId = (text: string | null): text is string => !!text && /^\d+$/.test(text)

function useFormLookups() {
  const books = useBooksState()
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'] })
  const taxes = useQuery<{ items: TaxRate[] }>({ queryKey: ['/api/tax-rates'] })
  return { pending: books.isPending || accounts.isPending || taxes.isPending }
}

export function NewReceipt() {
  const [params] = useSearchParams()
  const from = params.get('from')
  const contactId = params.get('contact')
  const lookups = useFormLookups()
  const copy = useQuery<Receipt>({ queryKey: [`/api/receipts/${from}`], enabled: isId(from) })
  const contact = useQuery<Contact>({ queryKey: [`/api/contacts/${contactId}`], enabled: isId(contactId) && !isId(from) })
  const waiting = (isId(from) && copy.isPending && !copy.error) || (isId(contactId) && !isId(from) && contact.isPending && !contact.error)
  if (lookups.pending || waiting) return <Loading />
  if (copy.error) return <EmptyState title="Kuitansi yang mau diduplikat tidak ditemukan." description={copy.error.message} />
  return <ReceiptForm key={`${from ?? ''}-${contactId ?? 'new'}`} copy={copy.data} contact={contact.data} />
}

export function EditReceipt() {
  const { id } = useParams()
  const lookups = useFormLookups()
  const receipt = useQuery<Receipt>({ queryKey: [`/api/receipts/${id}`] })
  if (lookups.pending || receipt.isPending) return <Loading />
  if (receipt.error) return <EmptyState title="Kuitansi tidak ditemukan." description={receipt.error.message} />
  return <ReceiptForm key={`${receipt.data.id}-${receipt.data.version}`} receipt={receipt.data} />
}
