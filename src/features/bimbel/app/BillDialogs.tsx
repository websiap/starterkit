/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Printer, Send } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Switch } from '@/ui/components/switch'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Skeleton } from '@/ui/components/skeleton'
import { date, request } from '@/ui/shared'
import { MONTH_NAMES, rupiah, type AutoBillingSettings, type Bill, type BillReceipt, type GenerateResult } from '../contract'
import { receiptMessage, waLink } from '../wa'
import { Field } from './fields'
import { useDefaults } from './me'

const monthValue = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}`

/** `Buat tagihan`: one month for the branch (or all branches). The answer says how many were made, existed, and had no tariff. */
export function GenerateDialog({ branchId, month, onClose }: { branchId: number | null; month: string; onClose: () => void }) {
  const [value, setValue] = useState(month)
  const [result, setResult] = useState<GenerateResult | null>(null)
  if (result) {
    return (
      <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Tagihan {value}</DialogTitle><DialogDescription>{result.created} dibuat, {result.existing} sudah ada sebelumnya.</DialogDescription></DialogHeader>
          {result.noTariff.length > 0 && (
            <div className="space-y-1 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-medium">Tarif belum diatur untuk {result.noTariff.length} siswa:</p>
              <p>{result.noTariff.join(', ')}</p>
            </div>
          )}
          <div className="flex justify-end"><Button onClick={onClose}>Tutup</Button></div>
        </DialogContent>
      </Dialog>
    )
  }
  return (
    <FormDialog title="Buat tagihan SPP" description={`${branchId ? 'Untuk cabang yang dipilih' : 'Untuk semua cabang aktif'}. Siswa aktif mendapat satu tagihan per bulan; menjalankannya dua kali tidak membuat dobel.`}
      submit="Buat tagihan" busyLabel="Membuat…" onClose={onClose}
      onSubmit={async () => {
        const [year, month] = value.split('-').map(Number)
        setResult(await request<GenerateResult>(`/api/bimbel/bills/generate${branchId ? `?cabang=${branchId}` : ''}`, 'POST', { year, month }))
        throw new Error('')
      }}>
      <Field label="Bulan" htmlFor="gen-month"><Input id="gen-month" type="month" value={value} onChange={e => setValue(e.target.value)} required /></Field>
    </FormDialog>
  )
}

export function CancelBillDialog({ bill, onClose }: { bill: Bill; onClose: () => void }) {
  return (
    <FormDialog title={`Batalkan tagihan ${bill.studentName}`} description={`SPP ${MONTH_NAMES[bill.month]} ${bill.year}, ${rupiah(bill.amount)}. Dipakai untuk siswa yang tidak hadir bulan itu. Hanya bisa selama belum ada pembayaran.`}
      submit="Batalkan tagihan" busyLabel="Membatalkan…" destructive onClose={onClose}
      onSubmit={async (data) => { await request(`/api/bimbel/bills/${bill.id}/cancel`, 'POST', { reason: data.get('reason') }); toast.success('Tagihan dibatalkan.'); onClose() }}>
      <Field label="Alasan" htmlFor="cancel-reason"><Input id="cancel-reason" name="reason" required maxLength={300} /></Field>
    </FormDialog>
  )
}

/** Automatic billing: on or off, the day (1–28) and when the next run is due. Central admin. */
export function AutoBillingDialog({ onClose }: { onClose: () => void }) {
  const query = useQuery<AutoBillingSettings>({ queryKey: ['/api/bimbel/billing'], gcTime: 0 })
  if (!query.data) return <Dialog open onOpenChange={(open) => { if (!open) onClose() }}><DialogContent><DialogHeader><DialogTitle>Tagihan otomatis</DialogTitle></DialogHeader><Skeleton className="h-24 w-full" /></DialogContent></Dialog>
  return <AutoBillingForm initial={query.data} onClose={onClose} />
}

function AutoBillingForm({ initial, onClose }: { initial: AutoBillingSettings; onClose: () => void }) {
  const [on, setOn] = useState(initial.autoBilling)
  const [day, setDay] = useState(String(initial.billingDay))
  return (
    <FormDialog title="Tagihan otomatis" description="Pada tanggal ini, pukul 00.10 waktu lembaga, tagihan bulan berjalan dibuat untuk semua cabang aktif. Siswa yang mendaftar di tengah bulan tetap langsung mendapat tagihan bulan itu."
      submit="Simpan" busyLabel="Menyimpan…" onClose={onClose}
      onSubmit={async () => {
        const saved = await request<AutoBillingSettings>('/api/bimbel/billing', 'PUT', { autoBilling: on, billingDay: Number(day) })
        toast.success(saved.nextRun ? `Berikutnya ${date.format(new Date(saved.nextRun))}.` : 'Tagihan otomatis dimatikan.')
        onClose()
      }}>
      <label className="flex items-center gap-3 text-sm"><Switch checked={on} onCheckedChange={setOn} />Buat tagihan otomatis setiap bulan</label>
      <Field label="Tanggal (1–28)" htmlFor="auto-day" hint="Dibatasi sampai 28 supaya setiap bulan punya tanggal itu."><Input id="auto-day" type="number" min={1} max={28} value={day} disabled={!on} onChange={e => setDay(e.target.value)} required /></Field>
      {initial.nextRun && on && <p className="text-xs text-muted-foreground">Jadwal sekarang: {date.format(new Date(initial.nextRun))}.</p>}
    </FormDialog>
  )
}

/** Every receipt of a bill, with print and WhatsApp links. */
export function HistoryDialog({ bill, onClose }: { bill: Bill; onClose: () => void }) {
  const query = useQuery<{ items: BillReceipt[] }>({ queryKey: [`/api/bimbel/bills/${bill.id}/receipts`], gcTime: 0 })
  const defaults = useDefaults()
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Pembayaran {bill.studentName}</DialogTitle><DialogDescription>SPP {MONTH_NAMES[bill.month]} {bill.year}: {rupiah(bill.paid)} dari {rupiah(bill.amount)}.</DialogDescription></DialogHeader>
        {query.isLoading ? <Skeleton className="h-20 w-full" /> : (query.data?.items.length ?? 0) === 0 ? <p className="text-sm text-muted-foreground">Belum ada pembayaran.</p> : (
          <ul className="divide-y rounded-md border text-sm">
            {query.data!.items.map(receipt => (
              <li key={receipt.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <div className="min-w-0">
                  <div className={receipt.voided ? 'font-medium line-through' : 'font-medium'}>{receipt.number} {receipt.voided && <Badge variant="outline">Batal</Badge>}</div>
                  <div className="text-xs text-muted-foreground">{date.format(new Date(receipt.paidOn))} · {receipt.method} · {rupiah(receipt.amount)}{receipt.voidReason ? ` · ${receipt.voidReason}` : ''}</div>
                </div>
                <div className="flex gap-1">
                  <Button asChild size="icon" variant="ghost" aria-label="Lihat dan cetak"><Link to={`/app/spp/kwitansi/${receipt.id}`}><Printer /></Link></Button>
                  {!receipt.voided && defaults && (
                    <Button size="icon" variant="ghost" aria-label="Kirim WhatsApp" onClick={async () => {
                      const detail = await request<import('../contract').ReceiptDetail>(`/api/bimbel/receipts/${receipt.id}`)
                      window.open(waLink(detail.parentPhone, receiptMessage(detail, `${location.origin}/k/${detail.token}`)), '_blank', 'noopener')
                      await request(`/api/bimbel/receipts/${receipt.id}/sent`, 'POST', {})
                    }}><Send /></Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}
