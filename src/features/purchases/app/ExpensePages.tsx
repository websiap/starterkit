/** @jsxImportSource react */
// The routes of the expense form: new (a duplicate with `?from=<id>`, a payee with `?contact=<id>`) and edit. They wait
// for the books, the accounts, the tax rates, and the expense, so the form starts with its final values.
import { useQuery } from '@tanstack/react-query'
import { useParams, useSearchParams } from 'react-router-dom'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState } from '@/ui/page'
import type { Contact } from '@/features/contacts/contract'
import type { TaxRate } from '@/features/items/contract'
import { useBooksState } from '@/features/ledger/app/ui'
import type { Account } from '@/features/ledger/contract'
import type { Expense } from '../contract'
import { ExpenseForm } from './ExpenseForm'

const Loading = () => <div className="space-y-4"><Skeleton className="h-8 w-64" /><Skeleton className="h-24 w-full" /><Skeleton className="h-48 w-full" /></div>
const isId = (text: string | null): text is string => !!text && /^\d+$/.test(text)

function useFormLookups() {
  const books = useBooksState()
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'] })
  const taxes = useQuery<{ items: TaxRate[] }>({ queryKey: ['/api/tax-rates'] })
  return { pending: books.isPending || accounts.isPending || taxes.isPending }
}

export function NewExpense() {
  const [params] = useSearchParams()
  const from = params.get('from')
  const contactParam = params.get('contact')
  const lookups = useFormLookups()
  const copy = useQuery<Expense>({ queryKey: [`/api/expenses/${from}`], enabled: isId(from) })
  const contact = useQuery<Contact>({ queryKey: [`/api/contacts/${contactParam}`], enabled: isId(contactParam) && !isId(from) })
  if (lookups.pending || (isId(from) && copy.isPending && !copy.error) || (isId(contactParam) && !isId(from) && contact.isPending && !contact.error)) return <Loading />
  if (copy.error) return <EmptyState title="Pengeluaran yang mau diduplikat tidak ditemukan." description={copy.error.message} />
  return <ExpenseForm key={`${from ?? ''}-${contactParam ?? 'new'}`} copy={isId(from) ? copy.data : undefined} payee={contact.data} />
}

export function EditExpense() {
  const { id } = useParams()
  const lookups = useFormLookups()
  const expense = useQuery<Expense>({ queryKey: [`/api/expenses/${id}`] })
  if (lookups.pending || expense.isPending) return <Loading />
  if (expense.error) return <EmptyState title="Pengeluaran tidak ditemukan." description={expense.error.message} />
  return <ExpenseForm key={`${expense.data.id}-${expense.data.version}`} expense={expense.data} />
}
