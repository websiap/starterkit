/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Receipt } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState } from '@/ui/page'
import { cn } from '@/ui/utils'
import type { InvoiceLine } from '../contract'
import { Money } from './labels'
import { longDate, printedLabel, useReceiptView } from './ReceiptPage'

/**
 * One line's payments, as a sheet from the invoice (the payments that paid it, voided ones marked). A payment opens its
 * receipt in the same sheet (print, WhatsApp, void), with a way back to the list: the page underneath stays as it was.
 */
export function LinePayments({ line, typeName, onClose }: { line: InvoiceLine; typeName: string; onClose: () => void }) {
  const query = useQuery<{ transactionId: number; number: string; date: string; methodName: string; amount: number; voided: boolean }[]>({ queryKey: [`/api/schoolpay/invoices/lines/${line.id}/payments`] })
  const [receiptId, setReceiptId] = useState<string | null>(null)
  const receipt = useReceiptView(receiptId)
  const payments = query.data ?? []
  const r = receipt.receipt
  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose() }}>
      <SheetContent className={cn('w-full overflow-y-auto', receiptId ? 'sm:max-w-xl' : 'sm:max-w-md')}>
        {receiptId ? <>
          <SheetHeader>
            <Button variant="ghost" size="sm" className="-ml-2 w-fit" onClick={() => setReceiptId(null)}><ArrowLeft />{typeName} · {line.label}</Button>
            <SheetTitle>{r ? <>Kuitansi {r.number}{r.voided && <Badge variant="secondary" className="ml-2">Batal</Badge>}</> : 'Kuitansi'}</SheetTitle>
            <SheetDescription>{r ? printedLabel(r) : ' '}</SheetDescription>
          </SheetHeader>
          <div className="space-y-4 px-4 pb-4">
            {receipt.query.isLoading ? <Skeleton className="h-80 w-full" />
              : !r ? <EmptyState title="Kuitansi tidak ditemukan" description={receipt.query.error?.message} />
                : <><div className="flex flex-wrap gap-2">{receipt.actions}</div>{receipt.body}</>}
          </div>
        </> : <>
          <SheetHeader>
            <SheetTitle>{typeName} · {line.label}</SheetTitle>
            <SheetDescription>Dibayar <Money value={line.paid} /> dari tagihan <Money value={line.tariff} />.</SheetDescription>
          </SheetHeader>
          <div className="space-y-2 px-4 pb-4">
            {query.isLoading ? <Skeleton className="h-24 w-full" /> : query.error ? <EmptyState title="Riwayat tidak bisa dibuka" description={query.error.message} />
              : payments.length === 0 ? <EmptyState icon={Receipt} title="Belum ada pembayaran" description="Baris ini belum dibayar." />
                : payments.map(payment => (
                  <button key={payment.transactionId} type="button" onClick={() => setReceiptId(String(payment.transactionId))}
                    className="flex w-full items-center justify-between gap-3 rounded-md border p-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <div className="min-w-0 text-sm">
                      <div className="font-medium">{payment.number}</div>
                      <div className="text-xs text-muted-foreground">{longDate(payment.date)} · {payment.methodName}{payment.voided ? ' · Dibatalkan' : ''}</div>
                    </div>
                    <Money value={payment.amount} className={payment.voided ? 'text-muted-foreground line-through' : undefined} />
                  </button>
                ))}
          </div>
        </>}
      </SheetContent>
    </Sheet>
  )
}
