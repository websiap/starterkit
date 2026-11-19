/** @jsxImportSource react */
// The routes of the credit note form: new (`?from=<id>` duplicates a credit note, `?bill=<id>` returns a bill,
// `?contact=<id>` starts for a vendor) and edit.
import { useQuery } from '@tanstack/react-query'
import { useParams, useSearchParams } from 'react-router-dom'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState } from '@/ui/page'
import type { Contact } from '@/features/contacts/contract'
import type { TaxRate } from '@/features/items/contract'
import { useBooksState } from '@/features/ledger/app/ui'
import type { Account } from '@/features/ledger/contract'
import type { VendorCredit, Bill } from '../contract'
import { VendorCreditForm } from './VendorCreditForm'

const Loading = () => <div className="space-y-4"><Skeleton className="h-8 w-64" /><Skeleton className="h-24 w-full" /><Skeleton className="h-48 w-full" /></div>
const isId = (text: string | null): text is string => !!text && /^\d+$/.test(text)

function useFormLookups() {
  const books = useBooksState()
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'] })
  const taxes = useQuery<{ items: TaxRate[] }>({ queryKey: ['/api/tax-rates'] })
  return { pending: books.isPending || accounts.isPending || taxes.isPending }
}

export function NewVendorCredit() {
  const [params] = useSearchParams()
  const from = params.get('from')
  const billId = params.get('bill')
  const contactId = params.get('contact')
  const lookups = useFormLookups()
  const copy = useQuery<VendorCredit>({ queryKey: [`/api/vendor-credits/${from}`], enabled: isId(from) })
  const bill = useQuery<Bill>({ queryKey: [`/api/bills/${billId}`], enabled: isId(billId) && !isId(from) })
  const contact = useQuery<Contact>({ queryKey: [`/api/contacts/${contactId}`], enabled: isId(contactId) && !isId(from) && !isId(billId) })
  const waiting = (isId(from) && copy.isPending && !copy.error) || (isId(billId) && !isId(from) && bill.isPending && !bill.error) || (isId(contactId) && !isId(from) && !isId(billId) && contact.isPending && !contact.error)
  if (lookups.pending || waiting) return <Loading />
  if (copy.error) return <EmptyState title="Nota kredit pemasok yang mau diduplikat tidak ditemukan." description={copy.error.message} />
  if (bill.error) return <EmptyState title="Tagihan tidak ditemukan." description={bill.error.message} />
  // A return of a bill copies its lines and says in the notes which bill it is for.
  const returned = bill.data && !isId(from) ? { ...bill.data, reference: '', notes: `Retur atas tagihan ${bill.data.number}` } : undefined
  return <VendorCreditForm key={`${from ?? ''}-${billId ?? ''}-${contactId ?? 'new'}`} copy={isId(from) ? copy.data : returned} contact={contact.data} />
}

export function EditVendorCredit() {
  const { id } = useParams()
  const lookups = useFormLookups()
  const note = useQuery<VendorCredit>({ queryKey: [`/api/vendor-credits/${id}`] })
  if (lookups.pending || note.isPending) return <Loading />
  if (note.error) return <EmptyState title="Nota kredit pemasok tidak ditemukan." description={note.error.message} />
  return <VendorCreditForm key={`${note.data.id}-${note.data.version}`} note={note.data} />
}
