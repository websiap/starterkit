/** @jsxImportSource react */
// Closing the shift: what is still unanswered, a summary, and sending the report.
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { CircleCheck, Clock, Send } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { PageHeader } from '@/ui/page'
import { CONDITIONS, checkSection, type Findings, type Shift } from '../contract'
import { position } from './device'
import { now } from './format'
import { newOp, write } from './live'
import { Choice, FormError, SpeechField, message } from './parts'
import type { View } from './queue'
import { ConditionForm, saveConditions } from './section-forms'
import { SyncStatus } from './Sync'
import { useOfficer } from './use-officer'

export default function Close() {
  const officer = useOfficer()
  const { view, ready } = officer
  /** The shift this page was opened for: once it has gone from the device, the server has the report. */
  const [closed, setClosed] = useState<string | null>(null)
  const waiting = closed !== null && (view?.closing.some((shift) => shift.id === closed) ?? false)
  const back = closed !== null && view?.shift?.id === closed // the submission was refused and discarded
  return <div className="mx-auto w-full max-w-2xl space-y-6">
    <SyncStatus live={officer} />
    {closed && !back ? <div className="flex flex-col items-center gap-3 py-10 text-center" aria-live="polite">
      {waiting ? <Clock className="size-14 text-warning" /> : <CircleCheck className="size-14 text-success" />}
      <h1 className="text-2xl font-semibold tracking-tight">{waiting ? (officer.sending ? 'Mengirim laporan…' : 'Laporan menunggu sinyal') : 'Laporan terkirim'}</h1>
      <p className="max-w-sm text-muted-foreground">{waiting ? 'Laporan sudah tersimpan di HP dan terkirim sendiri begitu ada sinyal. Buka aplikasi ini lagi saat sudah ada sinyal.' : 'Admin sudah menerima laporan shift ini. Terima kasih.'}</p>
      <Button asChild className="mt-2 h-12 min-w-44"><Link to="/app">Selesai</Link></Button>
    </div>
      : !ready || !view ? <p className="text-sm text-muted-foreground">Memuat data shift…</p>
      : !view.shift ? <div className="space-y-4 py-10 text-center"><p className="text-muted-foreground">Tidak ada shift yang sedang berjalan.</p><Button asChild variant="outline"><Link to="/app">Ke halaman shift</Link></Button></div>
      : <CloseForm key={view.shift.id} view={view} shift={view.shift} onSent={setClosed} />}
  </div>
}

function CloseForm({ view, shift, onSent }: { view: View; shift: Shift; onSent: (id: string) => void }) {
  const { a, b, e } = shift.data
  const [found, setFound] = useState<Findings>(e ?? { none: false, damage: '', found: '', reportedTo: '' })
  const [answer, setAnswer] = useState<'no' | 'yes' | null>(e ? (e.none ? 'no' : 'yes') : null)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState('')
  const checked = answer === null ? null : checkSection('e', { ...found, none: answer === 'no' })
  const value = checked && typeof checked !== 'string' ? checked.value as Findings : null

  /** Keeps a finished answer also when the officer leaves without sending. */
  async function saveFindings() {
    if (value && JSON.stringify(value) !== JSON.stringify(e)) await write(newOp('section.save', { shift_id: shift.id, section: 'e', value }))
  }
  const sent = useRef(false)
  const leave = useRef(saveFindings)
  leave.current = saveFindings
  useEffect(() => () => { if (!sent.current) void leave.current().catch(() => {}) }, [])

  async function send() {
    setError('')
    setBusy(true)
    try {
      await saveFindings()
      const submitted_at = now()
      const where = await position()
      sent.current = true
      onSent(shift.id)
      await write(newOp('shift.submit', { shift_id: shift.id, submitted_at, ...where }))
    } catch (reason) { sent.current = false; setError(message(reason)); setBusy(false) }
  }

  const visits = view.guests.filter((guest) => guest.shift_id === shift.id)
  const inside = view.guests.filter((guest) => guest.remaining > 0)
  const unfinished = view.incidents.filter((incident) => incident.status !== 'closed').length
  const problems = a ? CONDITIONS.filter(({ key }) => a[key] === 1).length : 0
  const missing = [!a && 'kondisi pos', !value && 'kerusakan dan temuan'].filter(Boolean)
  const summary: [string, string][] = [
    ['Kondisi pos', !a ? 'Belum diisi' : problems ? `${problems} bermasalah` : 'Semua baik'],
    ['Patroli', `${b?.length ?? 0} kali`],
    ['Tamu masuk', `${visits.length} kunjungan, ${visits.reduce((sum, guest) => sum + guest.people, 0)} orang`],
    ['Kejadian', String(view.incidents.filter((incident) => incident.shift_id === shift.id).length)],
  ]
  return <>
    <PageHeader back={{ to: '/app', label: 'Shift' }} title="Tutup shift" description="Jawab yang belum terisi, lalu kirim laporan ke admin." />
    <FormError>{error}</FormError>
    {!a && <section className="space-y-3 rounded-xl border p-4"><h2 className="font-semibold">Bagaimana kondisi pos?</h2><div className="grid grid-cols-2 gap-2">
      <Button variant="outline" className="h-12" disabled={busy} onClick={() => void saveConditions(shift.id).catch((reason) => setError(message(reason)))}>Semua baik</Button>
      <Button variant="outline" className="h-12" disabled={busy} onClick={() => setEditing(true)}>Ada masalah</Button></div></section>}
    <section className="space-y-4 rounded-xl border p-4"><h2 className="font-semibold">Ada kerusakan atau barang temuan?</h2>
      <Choice label="Ada kerusakan atau barang temuan?" hideLabel value={answer} onChange={setAnswer} disabled={busy} options={[{ value: 'no', label: 'Tidak ada' }, { value: 'yes', label: 'Ada' }]} />
      {answer === 'yes' && <div className="space-y-4"><p className="text-sm text-muted-foreground">Isi salah satu atau keduanya.</p>
        <SpeechField id="damage" label="Kerusakan fasilitas" rows={2} maxLength={1000} disabled={busy} value={found.damage} onChange={(damage) => setFound((current) => ({ ...current, damage }))} placeholder="Contoh: Keran air kamar mandi pos bocor" />
        <SpeechField id="found" label="Barang atau hal yang ditemukan" rows={2} maxLength={1000} disabled={busy} value={found.found} onChange={(item) => setFound((current) => ({ ...current, found: item }))} placeholder="Contoh: Dompet hitam di masjid, dititipkan di pos" />
        <SpeechField id="reported" label="Sudah dilaporkan ke siapa?" hint="(opsional)" maxLength={200} disabled={busy} value={found.reportedTo} onChange={(reportedTo) => setFound((current) => ({ ...current, reportedTo }))} placeholder="Contoh: Ust. Rahmat, bagian sarana" />
      </div>}
    </section>
    <section className="space-y-2"><h2 className="font-semibold">Ringkasan</h2>
      <dl className="divide-y rounded-xl border px-4">{summary.map(([label, text]) => <div key={label} className="flex justify-between gap-4 py-2.5 text-sm"><dt className="text-muted-foreground">{label}</dt><dd className="text-right font-medium tabular-nums">{text}</dd></div>)}</dl>
      {(inside.length > 0 || unfinished > 0) && <p className="text-sm text-muted-foreground">Diteruskan ke shift berikutnya: {[inside.length > 0 && `${inside.reduce((sum, guest) => sum + guest.remaining, 0)} tamu masih di dalam`, unfinished > 0 && `${unfinished} kejadian belum selesai`].filter(Boolean).join(', ')}.</p>}
    </section>
    <div className="space-y-2"><Button className="h-12 w-full text-base" disabled={busy || missing.length > 0} onClick={() => void send()}><Send />{busy ? 'Menyiapkan laporan…' : 'Kirim laporan'}</Button>
      <p className="text-center text-sm text-muted-foreground">{missing.length ? `Belum diisi: ${missing.join(', ')}.` : 'Setelah dikirim, laporan tidak bisa diubah.'}</p></div>
    {editing && <ConditionForm shiftId={shift.id} value={a} onClose={() => setEditing(false)} />}
  </>
}
