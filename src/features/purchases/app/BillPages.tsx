/** @jsxImportSource react */
// The routes of the bill form: new (a duplicate with `?from=<id>`, a vendor with `?contact=<id>`) and edit. They wait
// for the books, the accounts, the tax rates, and the bill, so the form starts with its final values.
import { useQuery } from '@tanstack/react-query'
import { useParams, useSearchParams } from 'react-router-dom'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState } from '@/ui/page'
import type { Contact } from '@/features/contacts/contract'
import type { TaxRate } from '@/features/items/contract'
import { useBooksState } from '@/features/ledger/app/ui'
import type { Account } from '@/features/ledger/contract'
import type { Bill } from '../contract'
import { BillForm } from './BillForm'

const Loading = () => <div className="space-y-4"><Skeleton className="h-8 w-64" /><Skeleton className="h-24 w-full" /><Skeleton className="h-48 w-full" /></div>
const isId = (text: string | null): text is string => !!text && /^\d+$/.test(text)

/** The books, accounts, and tax rates the form's defaults come from. */
function useFormLookups() {
  const books = useBooksState()
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'] })
  const taxes = useQuery<{ items: TaxRate[] }>({ queryKey: ['/api/tax-rates'] })
  return { pending: books.isPending || accounts.isPending || taxes.isPending }
}

export function NewBill() {
  const [params] = useSearchParams()
  const from = params.get('from')
  const contactParam = params.get('contact')
  const lookups = useFormLookups()
  const copy = useQuery<Bill>({ queryKey: [`/api/bills/${from}`], enabled: isId(from) })
  // The vendor's payment terms set the due date: of the one in the link or of the bill being duplicated.
  const contactId = isId(from) ? (copy.data ? String(copy.data.contact_id) : null) : contactParam
  const contact = useQuery<Contact>({ queryKey: [`/api/contacts/${contactId}`], enabled: isId(contactId) })
  if (lookups.pending || (isId(from) && copy.isPending && !copy.error) || (isId(contactId) && contact.isPending && !contact.error)) return <Loading />
  if (copy.error) return <EmptyState title="Tagihan yang mau diduplikat tidak ditemukan." description={copy.error.message} />
  return <BillForm key={`${from ?? ''}-${contactParam ?? 'new'}`} copy={isId(from) ? copy.data : undefined} contact={contact.data} />
}

export function EditBill() {
  const { id } = useParams()
  const lookups = useFormLookups()
  const bill = useQuery<Bill>({ queryKey: [`/api/bills/${id}`] })
  if (lookups.pending || bill.isPending) return <Loading />
  if (bill.error) return <EmptyState title="Tagihan tidak ditemukan." description={bill.error.message} />
  return <BillForm key={`${bill.data.id}-${bill.data.version}`} bill={bill.data} />
}
