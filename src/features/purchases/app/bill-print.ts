// Opens the print window for a bill: fetches the business profile and the vendor's details (cached), then prints.
import type { QueryClient } from '@tanstack/react-query'
import type { Contact } from '@/features/contacts/contract'
import { printHtml } from '@/features/ledger/app/print'
import type { PrintFormat } from '@/features/ledger/document-print'
import type { BusinessProfile } from '@/features/ledger/profile'
import { billPrintHtml, billPrintTitle } from '../bill-print'
import type { Bill, Expense, PaymentMade } from '../contract'
import { expensePrintHtml, expensePrintTitle } from '../expense-print'
import { paymentMadePrintHtml, paymentMadePrintTitle } from '../payment-print'

/** Throws (Indonesian message) when the data cannot be loaded or the browser blocks the pop-up. */
export async function printBill(queryClient: QueryClient, bill: Bill, fmt: PrintFormat): Promise<void> {
  const [profile, contact] = await Promise.all([
    queryClient.fetchQuery<BusinessProfile>({ queryKey: ['/api/ledger/profile'], staleTime: 60_000 }),
    queryClient.fetchQuery<Contact>({ queryKey: [`/api/contacts/${bill.contact_id}`], staleTime: 60_000 }),
  ])
  printHtml(billPrintTitle(bill, profile.name), billPrintHtml({ bill, profile, vendor: { address: contact.billing_address, npwp: contact.npwp, phone: contact.phone } }, fmt))
}

/** Opens the print window for a payment made (the cash-out voucher). */
export async function printPaymentMade(queryClient: QueryClient, payment: PaymentMade, fmt: PrintFormat): Promise<void> {
  const [profile, contact] = await Promise.all([
    queryClient.fetchQuery<BusinessProfile>({ queryKey: ['/api/ledger/profile'], staleTime: 60_000 }),
    queryClient.fetchQuery<Contact>({ queryKey: [`/api/contacts/${payment.contact_id}`], staleTime: 60_000 }),
  ])
  printHtml(paymentMadePrintTitle(payment, profile.name), paymentMadePrintHtml({ payment, profile, vendor: { address: contact.billing_address, npwp: contact.npwp, phone: contact.phone } }, fmt))
}

/** Opens the print window for an expense (the cash-out voucher); the payee's details are fetched when one is named. */
export async function printExpense(queryClient: QueryClient, expense: Expense, fmt: PrintFormat): Promise<void> {
  const [profile, contact] = await Promise.all([
    queryClient.fetchQuery<BusinessProfile>({ queryKey: ['/api/ledger/profile'], staleTime: 60_000 }),
    expense.contact_id === null ? null : queryClient.fetchQuery<Contact>({ queryKey: [`/api/contacts/${expense.contact_id}`], staleTime: 60_000 }),
  ])
  printHtml(expensePrintTitle(expense, profile.name), expensePrintHtml({ expense, profile, payee: { address: contact?.billing_address ?? '', npwp: contact?.npwp ?? '', phone: contact?.phone ?? '' } }, fmt))
}
