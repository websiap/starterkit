/** @jsxImportSource react */
// The routes of the payment form: new (`?bill=<id>` pays that bill, `?contact=<id>` starts for a vendor;
// `?date=&account=&amount=&return=` fill those in and send the user back after saving, see `form-prefill.ts`) and
// edit. They wait for the books, the accounts, and the document, so the form starts with its final values.
import { useQuery } from '@tanstack/react-query'
import { useParams, useSearchParams } from 'react-router-dom'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState } from '@/ui/page'
import type { Contact } from '@/features/contacts/contract'
import { readPrefill } from '@/features/ledger/app/form-prefill'
import { useBooksState } from '@/features/ledger/app/ui'
import type { Account } from '@/features/ledger/contract'
import type { Bill, PaymentMade } from '../contract'
import { PaymentMadeForm } from './PaymentMadeForm'

const Loading = () => <div className="space-y-4"><Skeleton className="h-8 w-64" /><Skeleton className="h-24 w-full" /><Skeleton className="h-48 w-full" /></div>
const isId = (text: string | null): text is string => !!text && /^\d+$/.test(text)

function useFormLookups() {
  const books = useBooksState()
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'] })
  return { pending: books.isPending || accounts.isPending }
}

export function NewPaymentMade() {
  const [params] = useSearchParams()
  const billId = params.get('bill')
  const contactId = params.get('contact')
  const lookups = useFormLookups()
  const bill = useQuery<Bill>({ queryKey: [`/api/bills/${billId}`], enabled: isId(billId) })
  const contact = useQuery<Contact>({ queryKey: [`/api/contacts/${contactId}`], enabled: isId(contactId) && !isId(billId) })
  const waiting = (isId(billId) && bill.isPending && !bill.error) || (isId(contactId) && !isId(billId) && contact.isPending && !contact.error)
  if (lookups.pending || waiting) return <Loading />
  if (bill.error) return <EmptyState title="Tagihan yang mau dibayar tidak ditemukan." description={bill.error.message} />
  return <PaymentMadeForm key={`${billId ?? ''}-${contactId ?? 'new'}-${params}`} bill={bill.data} contact={contact.data} prefill={readPrefill(params)} />
}

export function EditPaymentMade() {
  const { id } = useParams()
  const lookups = useFormLookups()
  const payment = useQuery<PaymentMade>({ queryKey: [`/api/payments-made/${id}`] })
  if (lookups.pending || payment.isPending) return <Loading />
  if (payment.error) return <EmptyState title="Pembayaran tidak ditemukan." description={payment.error.message} />
  return <PaymentMadeForm key={`${payment.data.id}-${payment.data.version}`} payment={payment.data} />
}
