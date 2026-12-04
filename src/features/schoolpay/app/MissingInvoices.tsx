/** @jsxImportSource react */
import { useState } from 'react'
import { FilePlus2, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'
import { rupiah, type MissingType } from '../contract'

/** `SPP, Uang Gedung (2026/2027); Daftar Ulang (2027/2028)`. */
const byYear = (missing: MissingType[]) => [...Map.groupBy(missing, type => type.yearName)].map(([year, types]) => `${types.map(type => type.name).join(', ')} (${year})`).join('; ')

const tariffOf = (type: MissingType) => type.kind === 'monthly' ? `${rupiah(type.amount)} per bulan, Juli–Juni` : `${rupiah(type.amount)} sekali bayar`

/**
 * "Belum ditagih": the active and next year's types a student has no invoice for. The bendahara creates them here (as "Buat
 * tagihan" on Jenis pembayaran would, for this student only); a kasir is told to ask the bendahara.
 */
export function MissingInvoices({ studentId, studentName, missing, admin }: { studentId: number; studentName: string; missing: MissingType[]; admin: boolean }) {
  const [open, setOpen] = useState(false)
  if (missing.length === 0) return null
  return (
    <div role="status" className="flex flex-col gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 sm:flex-row sm:items-center dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
      <TriangleAlert className="size-5 shrink-0" aria-hidden />
      <p className="flex-1">
        <strong>Belum ditagih:</strong> {byYear(missing)}.{' '}
        {admin ? 'Tagihannya belum dibuat, jadi belum bisa dibayar.' : 'Tagihannya belum dibuat, jadi belum bisa dibayar. Minta bendahara membuatnya.'}
      </p>
      {admin && <Button size="sm" onClick={() => setOpen(true)}><FilePlus2 />Buat tagihan</Button>}
      {open && <CreateDialog studentId={studentId} studentName={studentName} missing={missing} onClose={() => setOpen(false)} />}
    </div>
  )
}

function CreateDialog({ studentId, studentName, missing, onClose }: { studentId: number; studentName: string; missing: MissingType[]; onClose: () => void }) {
  const [picked, setPicked] = useState(() => new Set(missing.map(type => type.typeId)))
  const toggle = (id: number, on: boolean) => setPicked((current) => { const next = new Set(current); if (on) next.add(id); else next.delete(id); return next })
  return (
    <FormDialog title={`Buat tagihan ${studentName}`} description="Tarif mengikuti jenis pembayaran dan tingkat kelasnya; bulan beasiswa memakai tarif beasiswa. Jenis yang tidak dicentang bisa dibuat nanti."
      submit={`Buat ${picked.size} tagihan`} busyLabel="Membuat…" canSubmit={picked.size > 0} onClose={onClose}
      onSubmit={async () => {
        const result = await request<{ created: number }>(`/api/schoolpay/students/${studentId}/invoices`, 'POST', { typeIds: [...picked] })
        toast.success(`${result.created} tagihan dibuat untuk ${studentName}.`)
        onClose()
      }}>
      <ul className="divide-y rounded-md border">
        {missing.map(type => {
          const id = `missing-${type.typeId}`
          return (
            <li key={type.typeId} className="flex items-start gap-3 p-3">
              <Checkbox id={id} className="mt-1" checked={picked.has(type.typeId)} onCheckedChange={(on) => toggle(type.typeId, on === true)} />
              <Label htmlFor={id} className="grid flex-1 cursor-pointer gap-0.5 font-normal">
                <span className="text-sm font-medium">{type.name} <span className="font-normal text-muted-foreground">{type.yearName}</span></span>
                <span className="text-xs text-muted-foreground">{tariffOf(type)}</span>
              </Label>
            </li>
          )
        })}
      </ul>
    </FormDialog>
  )
}
