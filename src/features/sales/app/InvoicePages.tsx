/** @jsxImportSource react */
// The routes of the invoice form: new (a duplicate with `?from=<id>`, a customer with `?contact=<id>`) and edit. They
// wait for the books, the accounts, the tax rates, and the invoice, so the form starts with its final values.
import { useQuery } from '@tanstack/react-query'
import { useParams, useSearchParams } from 'react-router-dom'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState } from '@/ui/page'
import type { Contact } from '@/features/contacts/contract'
import type { TaxRate } from '@/features/items/contract'
import { useBooksState } from '@/features/ledger/app/ui'
import type { Account } from '@/features/ledger/contract'
import type { Invoice } from '../contract'
import { InvoiceForm } from './InvoiceForm'

const Loading = () => <div className="space-y-4"><Skeleton className="h-8 w-64" /><Skeleton className="h-24 w-full" /><Skeleton className="h-48 w-full" /></div>
const isId = (text: string | null): text is string => !!text && /^\d+$/.test(text)

/** The books, accounts, and tax rates the form's defaults come from. */
function useFormLookups() {
  const books = useBooksState()
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'] })
  const taxes = useQuery<{ items: TaxRate[] }>({ queryKey: ['/api/tax-rates'] })
  return { pending: books.isPending || accounts.isPending || taxes.isPending }
}

export function NewInvoice() {
  const [params] = useSearchParams()
  const from = params.get('from')
  const contactParam = params.get('contact')
  const lookups = useFormLookups()
  const copy = useQuery<Invoice>({ queryKey: [`/api/invoices/${from}`], enabled: isId(from) })
  // The customer's payment terms set the due date: of the one in the link, or of the invoice being duplicated.
  const contactId = isId(from) ? (copy.data ? String(copy.data.contact_id) : null) : contactParam
  const contact = useQuery<Contact>({ queryKey: [`/api/contacts/${contactId}`], enabled: isId(contactId) })
  const waitingForCopy = isId(from) && copy.isPending && !copy.error
  if (lookups.pending || waitingForCopy || (isId(contactId) && contact.isPending && !contact.error)) return <Loading />
  if (copy.error) return <EmptyState title="Faktur yang mau diduplikat tidak ditemukan." description={copy.error.message} />
  return <InvoiceForm key={`${from ?? ''}-${contactParam ?? 'new'}`} copy={copy.data} contact={contact.data} />
}

export function EditInvoice() {
  const { id } = useParams()
  const lookups = useFormLookups()
  const invoice = useQuery<Invoice>({ queryKey: [`/api/invoices/${id}`] })
  if (lookups.pending || invoice.isPending) return <Loading />
  if (invoice.error) return <EmptyState title="Faktur tidak ditemukan." description={invoice.error.message} />
  return <InvoiceForm key={`${invoice.data.id}-${invoice.data.version}`} invoice={invoice.data} />
}
