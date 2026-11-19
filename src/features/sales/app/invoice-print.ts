// Opens the print window for an invoice: fetches the business profile and the customer's details (cached), then prints.
import type { QueryClient } from '@tanstack/react-query'
import type { Contact } from '@/features/contacts/contract'
import { printHtml } from '@/features/ledger/app/print'
import type { BusinessProfile } from '@/features/ledger/profile'
import type { CreditNote, Estimate, Invoice, Receipt } from '../contract'
import { creditNotePrintHtml, estimatePrintHtml, invoicePrintHtml, invoicePrintTitle, receiptPrintHtml } from '../invoice-print'
import type { PrintFormat } from '@/features/ledger/document-print'

/** The business profile and the customer's address, tax number, and phone (none for a receipt without a customer). */
async function printData(queryClient: QueryClient, contactId: number | null) {
  const [profile, contact] = await Promise.all([
    queryClient.fetchQuery<BusinessProfile>({ queryKey: ['/api/ledger/profile'], staleTime: 60_000 }),
    contactId === null ? null : queryClient.fetchQuery<Contact>({ queryKey: [`/api/contacts/${contactId}`], staleTime: 60_000 }),
  ])
  return { profile, customer: { address: contact?.billing_address ?? '', npwp: contact?.npwp ?? '', phone: contact?.phone ?? '' } }
}

/** Throws (Indonesian message) when the data cannot be loaded or the browser blocks the pop-up. */
export async function printInvoice(queryClient: QueryClient, invoice: Invoice, fmt: PrintFormat): Promise<void> {
  const data = await printData(queryClient, invoice.contact_id)
  printHtml(invoicePrintTitle(invoice, data.profile.name), invoicePrintHtml({ invoice, ...data }, fmt))
}

export async function printEstimate(queryClient: QueryClient, estimate: Estimate, fmt: PrintFormat): Promise<void> {
  const data = await printData(queryClient, estimate.contact_id)
  printHtml(invoicePrintTitle(estimate, data.profile.name), estimatePrintHtml({ estimate, ...data }, fmt))
}

export async function printReceipt(queryClient: QueryClient, receipt: Receipt, fmt: PrintFormat): Promise<void> {
  const data = await printData(queryClient, receipt.contact_id)
  printHtml(invoicePrintTitle(receipt, data.profile.name), receiptPrintHtml({ receipt, ...data }, fmt))
}

export async function printCreditNote(queryClient: QueryClient, creditNote: CreditNote, fmt: PrintFormat): Promise<void> {
  const data = await printData(queryClient, creditNote.contact_id)
  printHtml(invoicePrintTitle(creditNote, data.profile.name), creditNotePrintHtml({ creditNote, ...data }, fmt))
}
