/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { request } from '@/ui/shared'
import type { PaymentMethod, Shift } from '../../contract'
import { rupiah } from '../format'
import { useOperationKeys } from '../operationKey'
import { shiftsUrl } from '../shift/ShiftDialogs'

type Sale = { outletId: number; billId: number; number: string; total: number; payments: { method: PaymentMethod; amount: number }[] }

function RefundDialog({ outletId, billId, number, total, payments, onClose }: Sale & { onClose: () => void }) {
  const keys = useOperationKeys()
  const cash = payments.filter((p) => p.method === 'CASH').reduce((sum, p) => sum + p.amount, 0)
  const open = useQuery<{ shifts: Shift[] }>({ queryKey: [`${shiftsUrl(outletId)}?status=open`], enabled: cash > 0 })
  const [chosen, setChosen] = useState<string>()
  const shiftId = chosen ?? (open.data?.shifts.length === 1 ? String(open.data.shifts[0]!.id) : undefined)
  return <FormDialog title={`Refund ${number}?`} submit={`Refund ${rupiah(total)}`} busyLabel="Memproses…" destructive canSubmit={!cash || !!shiftId} onClose={onClose}
    description={`Seluruh pesanan dikembalikan, sekali saja, dan mengurangi penjualan hari ini. Item yang belum diantar di-void. ${cash < total ? 'Uang non-tunai dikembalikan di luar aplikasi, lewat cara yang sama seperti saat diterima.' : ''}`}
    onSubmit={async (data) => {
      const refund = { reason: String(data.get('reason') ?? ''), shiftId: cash ? Number(shiftId) : null }
      await request(`/api/resto/outlets/${outletId}/bills/${billId}/refund`, 'POST', { key: keys.for(refund), ...refund })
      toast.success(`${number} direfund.`); onClose()
    }}>
    {cash > 0 && <div className="space-y-2">
      <Label htmlFor="rf-shift">{rupiah(cash)} tunai diambil dari shift</Label>
      <Select value={shiftId ?? ''} onValueChange={setChosen}>
        <SelectTrigger id="rf-shift" className="w-full"><SelectValue placeholder="Pilih shift yang terbuka" /></SelectTrigger>
        <SelectContent>{open.data?.shifts.map((s) => <SelectItem key={s.id} value={String(s.id)}>{s.number} · {s.userName}</SelectItem>)}</SelectContent>
      </Select>
      {open.data && !open.data.shifts.length && <p className="text-sm text-destructive" role="alert">Tidak ada shift terbuka. Buka shift dulu untuk mengeluarkan uang tunai.</p>}
    </div>}
    <div className="space-y-2"><Label htmlFor="rf-reason">Alasan</Label><Input id="rf-reason" name="reason" required maxLength={300} autoComplete="off" /></div>
  </FormDialog>
}

/** Gives a paid bill's money back. Show it to supervisors and company admins only, on a sale that was not refunded. */
export default function RefundButton(sale: Sale) {
  const [open, setOpen] = useState(false)
  if (!sale.total) return null
  return <>
    <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}><Undo2 />Refund</Button>
    {open && <RefundDialog {...sale} onClose={() => setOpen(false)} />}
  </>
}
