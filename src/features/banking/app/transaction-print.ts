// Opens the print window of a cash or bank transaction: fetches the business profile and the contact's details (cached), then prints.
import type { QueryClient } from '@tanstack/react-query'
import type { Contact } from '@/features/contacts/contract'
import { printHtml } from '@/features/ledger/app/print'
import type { PrintFormat } from '@/features/ledger/document-print'
import type { BusinessProfile } from '@/features/ledger/profile'
import type { BankTransaction } from '../contract'
import { transactionPrintHtml, transactionPrintTitle } from '../transaction-print'

/** Throws (Indonesian message) when the data cannot be loaded or the browser blocks the pop-up. */
export async function printTransaction(queryClient: QueryClient, transaction: BankTransaction, fmt: PrintFormat): Promise<void> {
  const [profile, contact] = await Promise.all([
    queryClient.fetchQuery<BusinessProfile>({ queryKey: ['/api/ledger/profile'], staleTime: 60_000 }),
    transaction.contact_id === null ? null : queryClient.fetchQuery<Contact>({ queryKey: [`/api/contacts/${transaction.contact_id}`], staleTime: 60_000 }),
  ])
  printHtml(transactionPrintTitle(transaction, profile.name),
    transactionPrintHtml({ transaction, profile, party: { address: contact?.billing_address ?? '', npwp: contact?.npwp ?? '', phone: contact?.phone ?? '' } }, fmt))
}
