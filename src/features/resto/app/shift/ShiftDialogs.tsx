/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { request, RequestError } from '@/ui/shared'
import { CASH_REASONS, type CashKind, type ShiftRecap } from '../../contract'
import { rupiah } from '../format'
import MoneyInput from '../MoneyInput'
import { useOperationKeys } from '../operationKey'

// The dialogs of a cashier shift: open (also asked for by Bayar), cash in/out, close with a blind count, force-close.

export const whole = (text: string) => /^\d{1,11}$/.test(text.trim()) ? Number(text.trim()) : null
const FLOATS = [0, 100_000, 200_000, 500_000]

export const shiftsUrl = (outletId: number) => `/api/resto/outlets/${outletId}/shifts`
/** The caller's open shift at the outlet (no totals: blind until the close), or null. */
export const useCurrentShift = (outletId: number) => useQuery<{ recap: ShiftRecap | null }>({ queryKey: [`${shiftsUrl(outletId)}/current`] })

/** Amount field with quick buttons. */
function MoneyField({ id, label, value, onChange, quick }: { id: string; label: string; value: string; onChange: (v: string) => void; quick?: number[] }) {
  return <div className="space-y-2">
    <Label htmlFor={id}>{label}</Label>
    <MoneyInput id={id} value={value} onValueChange={onChange} />
    {quick && <div className="flex flex-wrap gap-2">{quick.map((q) => <Button key={q} type="button" variant="outline" size="sm" onClick={() => onChange(String(q))}>{q ? rupiah(q) : 'Tanpa modal'}</Button>)}</div>}
  </div>
}

/** Opens the caller's shift with an opening float. A retried open keeps its operation key, so it never makes two. */
export function OpenShiftDialog({ outletId, reason, onDone, onClose }: { outletId: number; reason?: string; onDone: (recap: ShiftRecap) => void; onClose: () => void }) {
  const keys = useOperationKeys()
  const [amount, setAmount] = useState('0')
  const value = whole(amount)
  return <FormDialog title="Buka shift" description={reason ?? 'Masukkan uang modal di laci kasir. Boleh nol.'} submit="Buka shift" busyLabel="Membuka…" canSubmit={value !== null} onClose={onClose}
    onSubmit={async () => {
      const result = await request<{ recap: ShiftRecap }>(shiftsUrl(outletId), 'POST', { key: keys.for(value), openingFloat: value })
      toast.success(`Shift ${result.recap.shift.number} dibuka.`)
      onDone(result.recap)
    }}>
    <MoneyField id="shift-float" label="Modal awal" value={amount} onChange={setAmount} quick={FLOATS} />
  </FormDialog>
}

/** Cash put into (`IN`) or taken out of (`OUT`) the drawer, with a reason. */
/** Cash in or out of the drawer; tabs switch between the two, starting at `kind`. */
export function CashDialog({ outletId, shiftId, kind: initial, onClose }: { outletId: number; shiftId: number; kind: CashKind; onClose: () => void }) {
  const [kind, setKind] = useState<CashKind>(initial)
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState(CASH_REASONS[initial][0])
  const value = whole(amount)
  const keys = useOperationKeys()
  return <FormDialog title="Kas" description={kind === 'IN' ? 'Uang yang ditambahkan ke laci, misalnya tambahan modal.' : 'Uang yang diambil dari laci, misalnya untuk belanja atau disetor ke pemilik.'}
    submit="Catat" busyLabel="Mencatat…" canSubmit={value !== null && value > 0 && reason.trim().length > 0} onClose={onClose}
    onSubmit={async () => {
      const movement = { kind, amount: value, reason: reason.trim() }
      await request(`${shiftsUrl(outletId)}/${shiftId}/cash`, 'POST', { key: keys.for(movement), ...movement })
      toast.success(kind === 'IN' ? 'Kas masuk dicatat.' : 'Kas keluar dicatat.')
      onClose()
    }}>
    <div className="grid grid-cols-2 gap-1 rounded-md bg-muted p-1" role="tablist" aria-label="Jenis kas">
      {(['IN', 'OUT'] as const).map((k) => <Button key={k} type="button" size="sm" role="tab" aria-selected={kind === k} variant={kind === k ? 'default' : 'ghost'}
        onClick={() => { setKind(k); setReason(CASH_REASONS[k][0]) }}>{k === 'IN' ? 'Kas masuk' : 'Kas keluar'}</Button>)}
    </div>
    <MoneyField id="cash-amount" label="Jumlah" value={amount} onChange={setAmount} />
    <div className="space-y-2">
      <Label htmlFor="cash-reason">Alasan</Label>
      <div className="flex flex-wrap gap-2">{CASH_REASONS[kind].map((r) => <Button key={r} type="button" size="sm" variant={reason === r ? 'default' : 'outline'} aria-pressed={reason === r} onClick={() => setReason(r)}>{r}</Button>)}</div>
      <Input id="cash-reason" maxLength={100} value={reason} onChange={(e) => setReason(e.target.value)} />
    </div>
  </FormDialog>
}

type Difference = { counted: number; expected: number; difference: number }
const differenceOf = (error: unknown): Difference | null => {
  const current = error instanceof RequestError && error.status === 409 ? (error.data as { current?: Partial<Difference> }).current : undefined
  return current && typeof current.difference === 'number' ? current as Difference : null
}
export const differenceText = (d: number) => d === 0 ? 'Pas' : d > 0 ? `Lebih ${rupiah(d)}` : `Kurang ${rupiah(-d)}`

/**
 * Closes a shift with the counted cash. The expected figure is not shown first: the count goes to the server, which
 * closes an exact count at once or answers with the difference; then a note is asked for. `force` is a supervisor's
 * close of someone else's shift, where the note is the required reason.
 */
export function CloseShiftDialog({ outletId, recap, force, onDone, onClose }: { outletId: number; recap: ShiftRecap; force?: boolean; onDone: (recap: ShiftRecap) => void; onClose: () => void }) {
  const [counted, setCounted] = useState('')
  const [note, setNote] = useState('')
  const [found, setFound] = useState<Difference | null>(null)
  const value = whole(counted)
  const needNote = force || found !== null
  const s = recap.shift
  return <FormDialog title={force ? `Tutup paksa ${s.number}` : 'Tutup shift'} description={force ? `Shift milik ${s.userName}. Hitung uang di lacinya dan tulis alasannya.` : 'Hitung semua uang tunai di laci, lalu masukkan jumlahnya.'}
    submit={force ? 'Tutup paksa' : found ? 'Tutup dengan catatan' : 'Tutup shift'} busyLabel="Menutup…" destructive={force}
    canSubmit={value !== null && (!needNote || note.trim().length > 0)} onClose={onClose}
    onSubmit={async () => {
      try {
        const result = await request<{ recap: ShiftRecap }>(`${shiftsUrl(outletId)}/${s.id}/${force ? 'force-close' : 'close'}`, 'POST', { counted: value, ...(note.trim() ? { note: note.trim() } : {}) })
        toast.success(`Shift ${s.number} ditutup.`)
        onDone(result.recap)
      } catch (error) {
        const d = differenceOf(error)
        if (d) { setFound(d); throw new Error(`${differenceText(d.difference)}. Periksa lagi hitungannya, atau tulis catatan lalu tutup.`) }
        throw error
      }
    }}>
    {recap.openBills > 0 && <Alert role="status"><AlertDescription>Masih ada {recap.openBills} nota yang belum ditutup di outlet ini. Shift tetap bisa ditutup; nota itu dibayar di shift berikutnya.</AlertDescription></Alert>}
    <MoneyField id="close-counted" label="Uang tunai yang dihitung" value={counted} onChange={(v) => { setCounted(v); setFound(null) }} />
    {found && <div className="grid grid-cols-3 gap-2 rounded-lg border p-3 text-sm" role="status">
      <div><div className="text-muted-foreground">Dihitung</div><div className="font-medium">{rupiah(found.counted)}</div></div>
      <div><div className="text-muted-foreground">Seharusnya</div><div className="font-medium">{rupiah(found.expected)}</div></div>
      <div><div className="text-muted-foreground">Selisih</div><div className={`font-semibold ${found.difference < 0 ? 'text-destructive' : ''}`}>{differenceText(found.difference)}</div></div>
    </div>}
    {needNote && <div className="space-y-2"><Label htmlFor="close-note">{force ? 'Alasan' : 'Catatan selisih'}</Label><Textarea id="close-note" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></div>}
  </FormDialog>
}
