// Opens the print window for an invoice: fetches the business profile and the customer's details (cached), then prints.
import type { QueryClient } from '@tanstack/react-query'
import type { Contact } from '@/features/contacts/contract'
import { printHtml } from '@/features/ledger/app/print'
import type { BusinessProfile } from '@/features/ledger/profile'
import type { Invoice } from '../contract'
import { invoicePrintHtml, invoicePrintTitle, type PrintFormat } from '../invoice-print'

/** Throws (Indonesian message) when the data cannot be loaded or the browser blocks the pop-up. */
export async function printInvoice(queryClient: QueryClient, invoice: Invoice, fmt: PrintFormat): Promise<void> {
  const [profile, contact] = await Promise.all([
    queryClient.fetchQuery<BusinessProfile>({ queryKey: ['/api/ledger/profile'], staleTime: 60_000 }),
    queryClient.fetchQuery<Contact>({ queryKey: [`/api/contacts/${invoice.contact_id}`], staleTime: 60_000 }),
  ])
  printHtml(invoicePrintTitle(invoice, profile.name), invoicePrintHtml({ invoice, profile, customer: { address: contact.billing_address, npwp: contact.npwp, phone: contact.phone } }, fmt))
}
