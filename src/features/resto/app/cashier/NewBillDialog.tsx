/** @jsxImportSource react */
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { request } from '@/ui/shared'
import type { Bill, ServiceMode, ServiceType, Table } from '../../contract'
import { SERVICE_MODE_LABELS, SERVICE_TYPE_LABELS } from './labels'

const NONE = 'none'

/** Opens a bill. One operation key per dialog, so a retry after a network failure returns the same bill instead of a second one. */
export default function NewBillDialog({ outletId, tables, tableId, onClose }: { outletId: number; tables: Table[]; tableId?: number; onClose: () => void }) {
  const key = useRef(crypto.randomUUID())
  const navigate = useNavigate()
  const [type, setType] = useState<ServiceType>('DINE_IN')
  const [table, setTable] = useState(tableId ? String(tableId) : NONE)
  return <FormDialog title="Bill baru" description="Pilih jenis layanan. Meja boleh dikosongkan dan diisi nanti." submit="Buat bill" busyLabel="Membuat…" onClose={onClose}
    onSubmit={async (data) => {
      const result = await request<{ bill: Bill }>(`/api/resto/outlets/${outletId}/bills`, 'POST', {
        key: key.current, serviceType: type, serviceMode: data.get('serviceMode') as ServiceMode,
        tableId: type === 'DINE_IN' && table !== NONE ? Number(table) : null, customerName: data.get('customerName'),
      })
      toast.success(`Bill ${result.bill.number} dibuat.`)
      navigate(`/app/resto/o/${outletId}/cashier/${result.bill.id}`)
    }}>
    <div className="space-y-2"><Label htmlFor="nb-type">Layanan</Label>
      <Select value={type} onValueChange={(v) => setType(v as ServiceType)}>
        <SelectTrigger id="nb-type" className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>{(Object.keys(SERVICE_TYPE_LABELS) as ServiceType[]).map((t) => <SelectItem key={t} value={t}>{SERVICE_TYPE_LABELS[t]}</SelectItem>)}</SelectContent>
      </Select>
    </div>
    <div className="space-y-2"><Label htmlFor="nb-mode">Pembayaran</Label>
      <Select name="serviceMode" defaultValue="POSTPAID">
        <SelectTrigger id="nb-mode" className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>{(Object.keys(SERVICE_MODE_LABELS) as ServiceMode[]).map((m) => <SelectItem key={m} value={m}>{SERVICE_MODE_LABELS[m]}</SelectItem>)}</SelectContent>
      </Select>
    </div>
    {type === 'DINE_IN' && <div className="space-y-2"><Label htmlFor="nb-table">Meja</Label>
      <Select value={table} onValueChange={setTable}>
        <SelectTrigger id="nb-table" className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value={NONE}>Tanpa meja</SelectItem>{tables.filter((t) => t.active).map((t) => <SelectItem key={t.id} value={String(t.id)}>{t.label}{t.area ? ` · ${t.area}` : ''}</SelectItem>)}</SelectContent>
      </Select>
    </div>}
    <div className="space-y-2"><Label htmlFor="nb-name">Nama pelanggan (opsional)</Label><Input id="nb-name" name="customerName" maxLength={100} autoComplete="off" /></div>
  </FormDialog>
}
