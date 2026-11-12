/** @jsxImportSource react */
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Checkbox } from '@/ui/components/checkbox'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'
import type { Bill } from '../../contract'
import { rupiah } from '../format'
import { ITEM_STATUS_LABELS } from './labels'

/**
 * Moves whole lines to a new bill. One operation key per dialog, so a retry after a network failure returns the same new
 * bill instead of splitting twice. The source keeps at least one active line, so the last one cannot be chosen.
 */
export default function SplitDialog({ outletId, bill, onClose }: { outletId: number; bill: Bill; onClose: () => void }) {
  const key = useRef(crypto.randomUUID())
  const navigate = useNavigate()
  const lines = bill.items.filter((i) => i.status !== 'CANCELED' && i.status !== 'VOID')
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [keepTable, setKeepTable] = useState(true)
  const toggle = (id: number, on: boolean) => setPicked((p) => { const n = new Set(p); if (on) n.add(id); else n.delete(id); return n })
  return <FormDialog title={`Pisah bill ${bill.number}`} description="Pilih item yang dipindah ke bill baru. Status dapur item ikut pindah dan tidak dikirim ulang." submit="Pisah bill" busyLabel="Memisah…" canSubmit={picked.size >= 1 && picked.size < lines.length} onClose={onClose}
    onSubmit={async () => {
      const result = await request<{ bill: Bill }>(`/api/resto/outlets/${outletId}/bills/${bill.id}/split`, 'POST', { key: key.current, itemIds: [...picked], keepTable })
      toast.success(`Bill ${result.bill.number} dibuat.`, { action: { label: 'Buka', onClick: () => navigate(`/app/resto/o/${outletId}/cashier/${result.bill.id}`) } })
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
    {lines.length > 1 && picked.size === lines.length && <p className="text-sm text-destructive" role="alert">Sisakan minimal satu item di bill asal.</p>}
    {bill.tableId !== null && <div className="flex items-center gap-2">
      <Checkbox id="split-table" checked={keepTable} onCheckedChange={(v) => setKeepTable(v === true)} />
      <Label htmlFor="split-table">Bill baru tetap di meja {bill.tableLabel}</Label>
    </div>}
  </FormDialog>
}
