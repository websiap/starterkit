/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Receipt } from 'lucide-react'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState } from '@/ui/page'
import type { InvoiceLine } from '../contract'
import { Money } from './labels'
import { longDate } from './ReceiptPage'

/** One line's payments, as a sheet from the invoice (the payments that paid it, voided ones marked). */
export function LinePayments({ line, typeName, onClose }: { line: InvoiceLine; typeName: string; onClose: () => void }) {
  const query = useQuery<{ transactionId: number; number: string; date: string; methodName: string; amount: number; voided: boolean }[]>({ queryKey: [`/api/schoolpay/invoices/lines/${line.id}/payments`] })
  const payments = query.data ?? []
  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose() }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{typeName} · {line.label}</SheetTitle>
          <SheetDescription>Dibayar <Money value={line.paid} /> dari tagihan <Money value={line.tariff} />.</SheetDescription>
        </SheetHeader>
        <div className="space-y-2 px-4 pb-4">
          {query.isLoading ? <Skeleton className="h-24 w-full" /> : query.error ? <EmptyState title="Riwayat tidak bisa dibuka" description={query.error.message} />
            : payments.length === 0 ? <EmptyState icon={Receipt} title="Belum ada pembayaran" description="Baris ini belum dibayar." />
              : payments.map(payment => (
                <div key={payment.transactionId} className="flex items-center justify-between gap-3 rounded-md border p-3">
                  <div className="min-w-0 text-sm">
                    <Link className="font-medium underline-offset-4 hover:underline" to={`/app/kuitansi/${payment.transactionId}`}>{payment.number}</Link>
                    <div className="text-xs text-muted-foreground">{longDate(payment.date)} · {payment.methodName}{payment.voided ? ' · Dibatalkan' : ''}</div>
                  </div>
                  <Money value={payment.amount} className={payment.voided ? 'text-muted-foreground line-through' : undefined} />
                </div>
              ))}
        </div>
      </SheetContent>
    </Sheet>
  )
}
