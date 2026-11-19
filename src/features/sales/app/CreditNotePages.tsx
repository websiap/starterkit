/** @jsxImportSource react */
// The routes of the credit note form: new (`?from=<id>` duplicates a credit note, `?invoice=<id>` returns an invoice,
// `?contact=<id>` starts for a customer) and edit.
import { useQuery } from '@tanstack/react-query'
import { useParams, useSearchParams } from 'react-router-dom'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState } from '@/ui/page'
import type { Contact } from '@/features/contacts/contract'
import type { TaxRate } from '@/features/items/contract'
import { useBooksState } from '@/features/ledger/app/ui'
import type { Account } from '@/features/ledger/contract'
import type { CreditNote, Invoice } from '../contract'
import { CreditNoteForm } from './CreditNoteForm'

const Loading = () => <div className="space-y-4"><Skeleton className="h-8 w-64" /><Skeleton className="h-24 w-full" /><Skeleton className="h-48 w-full" /></div>
const isId = (text: string | null): text is string => !!text && /^\d+$/.test(text)

function useFormLookups() {
  const books = useBooksState()
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'] })
  const taxes = useQuery<{ items: TaxRate[] }>({ queryKey: ['/api/tax-rates'] })
  return { pending: books.isPending || accounts.isPending || taxes.isPending }
}

export function NewCreditNote() {
  const [params] = useSearchParams()
  const from = params.get('from')
  const invoiceId = params.get('invoice')
  const contactId = params.get('contact')
  const lookups = useFormLookups()
  const copy = useQuery<CreditNote>({ queryKey: [`/api/credit-notes/${from}`], enabled: isId(from) })
  const invoice = useQuery<Invoice>({ queryKey: [`/api/invoices/${invoiceId}`], enabled: isId(invoiceId) && !isId(from) })
  const contact = useQuery<Contact>({ queryKey: [`/api/contacts/${contactId}`], enabled: isId(contactId) && !isId(from) && !isId(invoiceId) })
  const waiting = (isId(from) && copy.isPending && !copy.error) || (isId(invoiceId) && !isId(from) && invoice.isPending && !invoice.error) || (isId(contactId) && !isId(from) && !isId(invoiceId) && contact.isPending && !contact.error)
  if (lookups.pending || waiting) return <Loading />
  if (copy.error) return <EmptyState title="Nota kredit yang mau diduplikat tidak ditemukan." description={copy.error.message} />
  if (invoice.error) return <EmptyState title="Faktur tidak ditemukan." description={invoice.error.message} />
  // A return of an invoice copies its lines and names it in the reference.
  const returned = invoice.data && !isId(from) ? { ...invoice.data, reference: invoice.data.number } : undefined
  return <CreditNoteForm key={`${from ?? ''}-${invoiceId ?? ''}-${contactId ?? 'new'}`} copy={isId(from) ? copy.data : returned} contact={contact.data} />
}

export function EditCreditNote() {
  const { id } = useParams()
  const lookups = useFormLookups()
  const note = useQuery<CreditNote>({ queryKey: [`/api/credit-notes/${id}`] })
  if (lookups.pending || note.isPending) return <Loading />
  if (note.error) return <EmptyState title="Nota kredit tidak ditemukan." description={note.error.message} />
  return <CreditNoteForm key={`${note.data.id}-${note.data.version}`} note={note.data} />
}
