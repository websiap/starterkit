/** @jsxImportSource react */
// Create or edit a check-in (SPEC "Pertanyaan"): the question, the days and time it is asked, recipients (the room by
// default), and the secret switch.
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Lock } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Switch } from '@/ui/components/switch'
import type { Me } from '../../contract'
import { SCHEDULE_LIMITS, type CheckinDetail } from '../../contract-schedule'
import type { Weekday } from '../../recurrence'
import { Avatars } from '../board/CardTile'
import { DayToggles } from '../events/DayToggles'
import { PeoplePicker } from '../pickers'
import { act, useRoom } from '../tasks'

const WORKDAYS: Weekday[] = [0, 1, 2, 3, 4]

export function CheckinDialog({ me, open, onOpenChange, roomId, checkin, question: suggested }: {
  me: Me
  open: boolean
  onOpenChange: (open: boolean) => void
  roomId: number
  checkin?: CheckinDetail
  /** An example from the empty state. */
  question?: string
}) {
  const navigate = useNavigate()
  const [question, setQuestion] = useState('')
  const [days, setDays] = useState<Weekday[]>(WORKDAYS)
  const [time, setTime] = useState('09:00')
  const [everyone, setEveryone] = useState(true)
  const [recipients, setRecipients] = useState<number[]>([])
  const [secret, setSecret] = useState(false)
  const [busy, setBusy] = useState(false)
  const { data: room } = useRoom(open ? roomId : 0)
  const people = useMemo(() => room?.members.map(member => ({ id: member.id, fullName: member.fullName })) ?? [], [room])

  useEffect(() => {
    if (!open) return
    if (checkin) {
      setQuestion(checkin.question); setDays(checkin.days); setTime(checkin.time); setEveryone(false)
      setRecipients(checkin.recipientList.map(person => person.id)); setSecret(checkin.secret)
    } else {
      setQuestion(suggested ?? ''); setDays(WORKDAYS); setTime('09:00'); setEveryone(true); setRecipients([]); setSecret(false)
    }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!days.length) { toast.error('Pilih paling sedikit satu hari.'); return }
    if (!everyone && !recipients.length) { toast.error('Pilih paling sedikit satu penerima.'); return }
    setBusy(true)
    if (checkin) {
      const ok = await act(`/api/ruangtim/checkins/${checkin.id}`, 'PATCH', { question, days, time, recipientIds: everyone ? people.map(person => person.id) : recipients })
      setBusy(false)
      if (ok) { toast.success('Pertanyaan disimpan.'); onOpenChange(false) }
      return
    }
    const created = await act<{ id: number }>('/api/ruangtim/checkins', 'POST', { roomId, question, days, time, recipientIds: everyone ? null : recipients, secret })
    setBusy(false)
    if (!created) return
    onOpenChange(false)
    navigate(`/app/ruang/${roomId}/pertanyaan/${created.id}`)
    toast.success('Pertanyaan dijadwalkan. Penerima mendapat notifikasi setiap kali waktunya tiba.')
  }

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{checkin ? 'Ubah pertanyaan' : 'Buat pertanyaan rutin'}</DialogTitle>
        <DialogDescription>Ditanyakan otomatis pada hari dan jam yang dipilih. Jawaban semua orang terkumpul per hari.</DialogDescription>
      </DialogHeader>
      <form id="checkin-form" onSubmit={submit} className="space-y-4">
        <div className="space-y-1.5"><Label htmlFor="checkin-question">Pertanyaan</Label>
          <Input id="checkin-question" value={question} onChange={change => setQuestion(change.target.value)} maxLength={SCHEDULE_LIMITS.question} required autoFocus placeholder="Apa yang kamu kerjakan hari ini?" />
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2"><Label>Hari</Label>
            <span className="flex gap-1">
              <Button type="button" variant="ghost" size="sm" className="h-7" onClick={() => setDays(WORKDAYS)}>Hari kerja</Button>
              <Button type="button" variant="ghost" size="sm" className="h-7" onClick={() => setDays([0, 1, 2, 3, 4, 5, 6])}>Setiap hari</Button>
            </span>
          </div>
          <DayToggles idPrefix="checkin-day" value={days} onChange={setDays} />
        </div>
        <div className="space-y-1.5"><Label htmlFor="checkin-time">Jam</Label>
          <Input id="checkin-time" type="time" value={time} onChange={change => setTime(change.target.value)} required className="w-32" />
        </div>
        <div className="space-y-2 rounded-lg border p-3">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="checkin-everyone" className="font-normal">Tanyakan ke semua anggota ruang{room ? ` (${people.length})` : ''}</Label>
            <Switch id="checkin-everyone" checked={everyone} onCheckedChange={on => { setEveryone(on); if (!on && !recipients.length) setRecipients(people.map(person => person.id)) }} />
          </div>
          {!everyone && <div className="flex items-center gap-2">
            <Avatars ids={recipients} people={new Map(people.map(person => [person.id, person.fullName]))} max={6} />
            <PeoplePicker people={people} value={recipients} onChange={setRecipients} title="Penerima" trigger={<Button type="button" variant="outline" size="sm">Pilih penerima ({recipients.length})</Button>} />
          </div>}
        </div>
        {!checkin && <div className="flex items-start justify-between gap-3 rounded-lg border p-3">
          <div>
            <Label htmlFor="checkin-secret" className="flex items-center gap-1.5"><Lock className="size-3.5" />Rahasia</Label>
            <p className="text-xs text-muted-foreground">{secret ? 'Hanya penerima, kamu, dan Administrator yang bisa melihat pertanyaan dan jawabannya.' : 'Semua anggota ruang bisa melihat jawaban.'}</p>
          </div>
          <Switch id="checkin-secret" checked={secret} onCheckedChange={setSecret} />
        </div>}
      </form>
      <DialogFooter><Button type="submit" form="checkin-form" disabled={!question.trim() || busy}>{busy ? 'Menyimpan…' : checkin ? 'Simpan' : 'Jadwalkan'}</Button></DialogFooter>
    </DialogContent>
  </Dialog>
}
