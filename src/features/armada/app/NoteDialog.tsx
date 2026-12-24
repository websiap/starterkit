/** @jsxImportSource react */
import { useState } from 'react'
import { toast } from 'sonner'
import { BOOKING_LIMITS } from '@/features/armada/contract'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request } from '@/ui/shared'

/** What an action says and where it goes. `note`: whether a text is asked for; a reason is required. */
export type Ask = { title: string; description?: string; confirm: string; path: string; done: string; note?: 'optional' | 'required'; destructive?: boolean }

export const approveAsk = (id: number, who: string): Ask => ({ title: `Setujui pesanan ${who}?`, confirm: 'Setujui', path: `/api/admin/armada/bookings/${id}/approve`, done: 'Pesanan disetujui.', note: 'optional' })
export const rejectAsk = (id: number, who: string): Ask => ({ title: `Tolak pesanan ${who}?`, description: 'Pemesan akan melihat alasannya. Mobil langsung bisa dipesan orang lain.', confirm: 'Tolak', path: `/api/admin/armada/bookings/${id}/reject`, done: 'Pesanan ditolak.', note: 'required', destructive: true })

/** Asks before an action on a booking, with a note or a required reason. Render it only while something is asked. */
export function NoteDialog({ ask, onClose }: { ask: Ask; onClose: () => void }) {
  const [note, setNote] = useState('')
  return <ConfirmDialog open onOpenChange={(open) => { if (!open) onClose() }} title={ask.title} description={ask.description} confirmLabel={ask.confirm} cancelLabel="Kembali" destructive={ask.destructive}
    onConfirm={async () => {
      if (ask.note === 'required' && !note.trim()) throw new Error('Alasan wajib diisi.')
      await request(ask.path, 'POST', { note })
      toast.success(ask.done)
    }}>
    {ask.note && <div className="space-y-2"><Label htmlFor="action-note">{ask.note === 'required' ? 'Alasan' : 'Catatan (boleh kosong)'}</Label>
      <Textarea id="action-note" rows={3} maxLength={BOOKING_LIMITS.note} value={note} onChange={(event) => setNote(event.target.value)} /></div>}
  </ConfirmDialog>
}
