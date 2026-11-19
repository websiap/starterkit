/** @jsxImportSource react */
// The routes of the payment form: new (`?invoice=<id>` pays that invoice, `?contact=<id>` starts for a customer;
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
import type { Invoice, Payment } from '../contract'
import { PaymentForm } from './PaymentForm'

const Loading = () => <div className="space-y-4"><Skeleton className="h-8 w-64" /><Skeleton className="h-24 w-full" /><Skeleton className="h-48 w-full" /></div>
const isId = (text: string | null): text is string => !!text && /^\d+$/.test(text)

function useFormLookups() {
  const books = useBooksState()
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'] })
  return { pending: books.isPending || accounts.isPending }
}

export function NewPayment() {
  const [params] = useSearchParams()
  const invoiceId = params.get('invoice')
  const contactId = params.get('contact')
  const lookups = useFormLookups()
  const invoice = useQuery<Invoice>({ queryKey: [`/api/invoices/${invoiceId}`], enabled: isId(invoiceId) })
  const contact = useQuery<Contact>({ queryKey: [`/api/contacts/${contactId}`], enabled: isId(contactId) && !isId(invoiceId) })
  const waiting = (isId(invoiceId) && invoice.isPending && !invoice.error) || (isId(contactId) && !isId(invoiceId) && contact.isPending && !contact.error)
  if (lookups.pending || waiting) return <Loading />
  if (invoice.error) return <EmptyState title="Faktur yang mau dibayar tidak ditemukan." description={invoice.error.message} />
  return <PaymentForm key={`${invoiceId ?? ''}-${contactId ?? 'new'}-${params}`} invoice={invoice.data} contact={contact.data} prefill={readPrefill(params)} />
}

export function EditPayment() {
  const { id } = useParams()
  const lookups = useFormLookups()
  const payment = useQuery<Payment>({ queryKey: [`/api/payments/${id}`] })
  if (lookups.pending || payment.isPending) return <Loading />
  if (payment.error) return <EmptyState title="Pembayaran tidak ditemukan." description={payment.error.message} />
  return <PaymentForm key={`${payment.data.id}-${payment.data.version}`} payment={payment.data} />
}
