/** @jsxImportSource react */
// Ulangi (SPEC "Tugas"): makes this card a template that is copied on a schedule: target list; daily, weekly on days,
// or monthly on a day; the time; start and end days; the name suffix; what to copy. Stopping keeps the cards made.
import { useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import type { Me } from '../../contract'
import type { Board, CardDetail } from '../../contract-tasks'
import { COPY_OPTIONS, type CardFrequency, type CardRule, type CopyOption, type NameSuffix, type Weekday } from '../../recurrence'
import { DayToggles } from '../events/DayToggles'
import { dayKey, weekday } from '../format'
import { act, cardKey } from '../tasks'
import { DatePicker } from '../DatePicker'

const COPY_LABELS: Record<CopyOption, string> = {
  labels: 'Label', members: 'Anggota', checklists: 'Ceklis', items: 'Item ceklis', itemMembers: 'Anggota item ceklis', attachments: 'Lampiran',
}
const SUFFIX_LABELS: Record<NameSuffix, string> = { none: 'Tanpa akhiran', date: 'Tanggal (· 19 Nov 2026)', week: 'Minggu ke- (· Minggu 47)', sequence: 'Nomor urut (· #12)' }

export function RepeatDialog({ card, board, me, open, onOpenChange }: { card: CardDetail; board: Board | undefined; me: Me; open: boolean; onOpenChange: (open: boolean) => void }) {
  const today = dayKey(Date.now(), me.company.timeZone)
  const [listId, setListId] = useState(0)
  const [frequency, setFrequency] = useState<CardFrequency>('daily')
  const [days, setDays] = useState<Weekday[]>([])
  const [dayOfMonth, setDayOfMonth] = useState('1')
  const [time, setTime] = useState('08:00')
  const [start, setStart] = useState(today)
  const [end, setEnd] = useState('')
  const [suffix, setSuffix] = useState<NameSuffix>('date')
  const [copy, setCopy] = useState<CardRule['copy']>({ labels: true, members: true, checklists: true, items: true, itemMembers: true, attachments: false })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    const current = card.recurrence
    const lists = board?.lists ?? []
    setListId(current?.listId ?? lists.find(list => list.completeType === 'todo')?.id ?? lists[0]?.id ?? 0)
    if (current) {
      const rule = current.rule
      setFrequency(rule.frequency); setDays(rule.days); setDayOfMonth(String(rule.dayOfMonth)); setTime(rule.time)
      setStart(rule.start < today ? today : rule.start); setEnd(rule.end ?? ''); setSuffix(rule.suffix); setCopy(rule.copy)
    } else {
      setFrequency('daily'); setDays([weekday(today) as Weekday]); setDayOfMonth(String(Number(today.slice(8, 10)))); setTime('08:00')
      setStart(today); setEnd(''); setSuffix('date')
    }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (frequency === 'weekly' && !days.length) { toast.error('Pilih paling sedikit satu hari.'); return }
    setBusy(true)
    const rule = { frequency, days, dayOfMonth: Number(dayOfMonth), time, start, end: end || null, suffix, copy }
    const saved = await act(`${cardKey(card.id)}/recurrence`, 'PUT', { listId, rule }, 'Tugas akan dibuat ulang sesuai jadwal.')
    setBusy(false)
    if (saved) onOpenChange(false)
  }

  async function stop() {
    if (await act(`${cardKey(card.id)}/recurrence`, 'DELETE', undefined, 'Pengulangan dihentikan. Tugas yang sudah dibuat tetap ada.')) onOpenChange(false)
  }

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Ulangi tugas</DialogTitle>
        <DialogDescription>Salinan tugas ini dibuat otomatis sesuai jadwal, dengan tenggat satu periode setelahnya.</DialogDescription>
      </DialogHeader>
      <form id="repeat-form" onSubmit={submit} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5"><Label htmlFor="repeat-frequency">Frekuensi</Label>
            <Select value={frequency} onValueChange={value => setFrequency(value as CardFrequency)}>
              <SelectTrigger id="repeat-frequency" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="daily">Setiap hari</SelectItem><SelectItem value="weekly">Setiap minggu</SelectItem><SelectItem value="monthly">Setiap bulan</SelectItem></SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5"><Label htmlFor="repeat-time">Dibuat jam</Label><Input id="repeat-time" type="time" value={time} onChange={change => setTime(change.target.value)} required /></div>
        </div>
        {frequency === 'weekly' && <div className="space-y-1.5"><Label>Pada hari</Label><DayToggles idPrefix="repeat-day" value={days} onChange={setDays} /></div>}
        {frequency === 'monthly' && <div className="space-y-1.5"><Label htmlFor="repeat-dom">Tanggal</Label>
          <Input id="repeat-dom" type="number" min={1} max={31} value={dayOfMonth} onChange={change => setDayOfMonth(change.target.value)} className="w-24" />
          <p className="text-xs text-muted-foreground">Bulan yang lebih pendek memakai hari terakhirnya.</p>
        </div>}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5"><Label>Mulai</Label><div><DatePicker value={start} min={today} clearable={false} timeZone={me.company.timeZone} label="Mulai" onChange={setStart} /></div></div>
          <div className="space-y-1.5"><Label>Berakhir <span className="font-normal text-muted-foreground">(boleh kosong)</span></Label><div><DatePicker value={end} min={start} timeZone={me.company.timeZone} label="Berakhir" placeholder="Tidak berakhir" onChange={setEnd} /></div></div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5"><Label htmlFor="repeat-list">Masuk ke list</Label>
            <Select value={listId ? String(listId) : ''} onValueChange={value => setListId(Number(value))}>
              <SelectTrigger id="repeat-list" className="w-full"><SelectValue placeholder="Pilih list" /></SelectTrigger>
              <SelectContent>{board?.lists.map(list => <SelectItem key={list.id} value={String(list.id)}>{list.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5"><Label htmlFor="repeat-suffix">Akhiran nama</Label>
            <Select value={suffix} onValueChange={value => setSuffix(value as NameSuffix)}>
              <SelectTrigger id="repeat-suffix" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{(Object.keys(SUFFIX_LABELS) as NameSuffix[]).map(value => <SelectItem key={value} value={value}>{SUFFIX_LABELS[value]}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </div>
        <fieldset className="space-y-2"><legend className="text-sm font-medium">Yang disalin</legend>
          <div className="grid grid-cols-2 gap-2">{COPY_OPTIONS.map(option => <label key={option} className="flex items-center gap-2 text-sm">
            <Checkbox checked={copy[option]} disabled={(option === 'items' || option === 'itemMembers') && !copy.checklists}
              onCheckedChange={on => setCopy(current => ({ ...current, [option]: on === true }))} />{COPY_LABELS[option]}
          </label>)}</div>
        </fieldset>
      </form>
      <DialogFooter className="gap-2 sm:justify-between">
        {card.recurrence ? <Button type="button" variant="ghost" className="text-destructive" onClick={() => void stop()}>Hentikan pengulangan</Button> : <span />}
        <Button type="submit" form="repeat-form" disabled={!listId || busy}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
