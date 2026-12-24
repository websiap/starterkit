/** @jsxImportSource react */
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Checkbox } from '@/ui/components/checkbox'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'
import { computeCharges } from '../../charges'
import type { Bill } from '../../contract'
import { rupiah } from '../format'
import { useOperationKeys } from '../operationKey'
import { ITEM_STATUS_LABELS } from './labels'

/**
 * Moves whole lines to a new bill. A retry after a network failure keeps its operation key, so it returns the same new
 * bill instead of splitting twice. The source keeps at least one active line, so the last one cannot be chosen.
 */
export default function SplitDialog({ outletId, bill, onClose }: { outletId: number; bill: Bill; onClose: () => void }) {
  const keys = useOperationKeys()
  const navigate = useNavigate()
  const lines = bill.items.filter((i) => i.status !== 'CANCELED' && i.status !== 'VOID')
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [keepTable, setKeepTable] = useState(true)
  const moving = lines.filter((i) => picked.has(i.id))
  // Each bill computes its own service, tax, and rounding; a discounted bill cannot be split.
  const comesTo = (part: typeof lines) => part.length ? computeCharges(part.reduce((sum, i) => sum + i.lineTotal, 0), bill.serviceType, bill.rates, null).total : 0
  const moved = comesTo(moving)
  const kept = comesTo(lines.filter((i) => !picked.has(i.id)))
  const toggle = (id: number, on: boolean) => setPicked((p) => { const n = new Set(p); if (on) n.add(id); else n.delete(id); return n })
  return <FormDialog title={`Pisah pesanan ${bill.number}`} description="Pilih item yang dipindah ke pesanan baru. Status dapur item ikut pindah dan tidak dikirim ulang." submit={moving.length ? `Pisah ${rupiah(moved)}` : 'Pisah pesanan'} busyLabel="Memisah…" canSubmit={picked.size >= 1 && picked.size < lines.length} onClose={onClose}
    onSubmit={async () => {
      const split = { itemIds: [...picked], keepTable }
      const result = await request<{ bill: Bill }>(`/api/resto/outlets/${outletId}/bills/${bill.id}/split`, 'POST', { key: keys.for(split), ...split })
      toast.success(`Pesanan ${result.bill.number} dibuat.`, { action: { label: 'Buka', onClick: () => navigate(`/app/resto/o/${outletId}/cashier?bill=${result.bill.id}`) } })
      onClose()
    }}>
    <ul className="space-y-2" aria-label="Item yang dipindah">
      {lines.map((i) => <li key={i.id} className="flex items-start gap-2">
        <Checkbox id={`split-${i.id}`} checked={picked.has(i.id)} onCheckedChange={(v) => toggle(i.id, v === true)} />
        <Label htmlFor={`split-${i.id}`} className="flex-1 flex-wrap justify-between gap-2 font-normal">
          <span>{i.name} <span className="text-muted-foreground">×{i.qty} · {ITEM_STATUS_LABELS[i.status]}</span></span><span>{rupiah(i.lineTotal)}</span>
        </Label>
      </li>)}
    </ul>
    {/* What each bill comes to after the split, updated as lines are ticked. */}
    <div className="grid grid-cols-2 gap-2" aria-live="polite">
      <div className="rounded-lg border p-3"><div className="text-xs text-muted-foreground">Tetap di {bill.number.slice(-4)}</div><div className="text-xs text-muted-foreground">{lines.length - moving.length} item</div><div className="text-lg font-semibold tabular-nums">{rupiah(kept)}</div></div>
      <div className={`rounded-lg border p-3 ${moving.length ? 'border-primary bg-primary/5' : ''}`}><div className="text-xs text-muted-foreground">Pesanan baru</div><div className="text-xs text-muted-foreground">{moving.length} item</div><div className="text-lg font-semibold tabular-nums">{rupiah(moved)}</div></div>
    </div>
    {lines.length > 1 && picked.size === lines.length && <p className="text-sm text-destructive" role="alert">Sisakan minimal satu item di pesanan asal.</p>}
    {bill.tableId !== null && <div className="flex items-center gap-2">
      <Checkbox id="split-table" checked={keepTable} onCheckedChange={(v) => setKeepTable(v === true)} />
      <Label htmlFor="split-table">Pesanan baru tetap di meja {bill.tableLabel}</Label>
    </div>}
  </FormDialog>
}
