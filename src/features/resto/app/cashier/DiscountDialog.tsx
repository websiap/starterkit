/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { request } from '@/ui/shared'
import type { Bill, DiscountKind, OutletDetail, RestoRole } from '../../contract'

/** Whether this account can do anything with the bill's discount: give one, or remove the one it has. */
export function useCanDiscount(outletId: number, role: RestoRole, bill: Bill | null) {
  const limit = useQuery<{ outlet: OutletDetail }>({ queryKey: [`/api/resto/outlets/${outletId}`] }).data?.outlet.charges.cashierDiscountPct ?? 0
  return { limit: role === 'cashier' ? limit : null, can: role !== 'cashier' || limit > 0 || !!bill?.discount }
}

/** Gives, changes, or removes the bill's discount. The server checks the cashier's limit again. */
export default function DiscountDialog({ outletId, bill, limit, onSaved, onClose }: {
  outletId: number; bill: Bill; limit: number | null; onSaved: (result: { bill: Bill }) => void; onClose: () => void
}) {
  const url = `/api/resto/outlets/${outletId}/bills/${bill.id}/discount`
  const [kind, setKind] = useState<DiscountKind>(bill.discount?.kind ?? 'PERCENT')
  const remove = async () => {
    try { onSaved(await request(url, 'DELETE')); toast.success('Diskon dihapus.'); onClose() }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menghapus diskon.') }
  }
  return <FormDialog title={`Diskon ${bill.number}`} description={limit === null ? 'Diskon untuk seluruh pesanan. Alasan wajib dan tercatat.' : `Diskon untuk seluruh pesanan, paling banyak ${limit}%. Alasan wajib dan tercatat.`} submit="Simpan diskon" busyLabel="Menyimpan…" onClose={onClose}
    onSubmit={async (data) => {
      onSaved(await request(url, 'PUT', { kind, value: Number(data.get('value')), reason: data.get('reason') }))
      toast.success('Diskon disimpan.'); onClose()
    }}>
    <div className="grid grid-cols-[8rem_1fr] gap-2">
      <div className="space-y-2"><Label htmlFor="dc-kind">Jenis</Label>
        <Select value={kind} onValueChange={(v) => setKind(v as DiscountKind)}>
          <SelectTrigger id="dc-kind" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="PERCENT">Persen</SelectItem><SelectItem value="AMOUNT">Rupiah</SelectItem></SelectContent>
        </Select>
      </div>
      <div className="space-y-2"><Label htmlFor="dc-value">{kind === 'PERCENT' ? 'Persen' : 'Rupiah'}</Label>
        <Input key={kind} id="dc-value" name="value" type="number" inputMode="numeric" required min={1} max={kind === 'PERCENT' ? 100 : undefined} step={1} defaultValue={bill.discount?.kind === kind ? bill.discount.value : ''} autoFocus /></div>
    </div>
    <div className="space-y-2"><Label htmlFor="dc-reason">Alasan</Label><Input id="dc-reason" name="reason" required maxLength={300} defaultValue={bill.discount?.reason ?? ''} autoComplete="off" /></div>
    {bill.discount && <Button type="button" variant="outline" onClick={() => void remove()}>Hapus diskon</Button>}
  </FormDialog>
}
