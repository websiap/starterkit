/** @jsxImportSource react */
import { useState } from 'react'
import { OUTSIDE_REASONS, REVIEW_NOTE_MAX, type Outside, type OutsideReason } from '@/features/review/contract'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Textarea } from '@/ui/components/textarea'

/** The reason an employee gives for a punch outside the work area. `value` is null until it is complete. */
export function useOutside() {
  const [reason, setReason] = useState<OutsideReason | ''>('')
  const [note, setNote] = useState('')
  const value: Outside | null = reason && (reason !== 'other' || note.trim()) ? { reason, note: note.trim() } : null
  return { reason, note, setReason, setNote, value, reset: () => { setReason(''); setNote('') } }
}

export function OutsideFields({ outside }: { outside: ReturnType<typeof useOutside> }) {
  const required = outside.reason === 'other'
  return <div className="space-y-3">
    <div className="space-y-2">
      <Label htmlFor="outside-reason">Alasan absen di luar area</Label>
      <Select value={outside.reason} onValueChange={(value) => outside.setReason(value as OutsideReason)}>
        <SelectTrigger id="outside-reason" className="w-full"><SelectValue placeholder="Pilih alasan" /></SelectTrigger>
        <SelectContent>{OUTSIDE_REASONS.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
      </Select>
    </div>
    <div className="space-y-2">
      <Label htmlFor="outside-note">Keterangan{required ? '' : ' (opsional)'}</Label>
      <Textarea id="outside-note" rows={2} maxLength={REVIEW_NOTE_MAX} value={outside.note} required={required} placeholder="Contoh: kirim barang ke toko cabang" onChange={(event) => outside.setNote(event.target.value)} />
    </div>
  </div>
}
