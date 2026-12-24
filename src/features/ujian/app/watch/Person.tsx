/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { LockOpen, MessageSquare, Send, Smartphone } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request } from '@/ui/shared'
import type { WatchPage } from '../../contract'
import { failed } from '../bank/Ask'
import { useClock, useWords } from '../words'
import { STATUS, type Seen } from './Watch'

/** One participant, with what a proctor can do for them. */
export function PersonSheet({ page, person, left, path, onClose }: { page: WatchPage; person: Seen | undefined; left: string; path: string; onClose: () => void }) {
  const { time } = useClock(), who = useWords().participant.toLowerCase(), [minutes, setMinutes] = useState('5'), [asking, setAsking] = useState<'reset' | 'submit' | null>(null), [message, setMessage] = useState(false), [code, setCode] = useState<{ name: string; code: string } | null>(null)
  const row = person?.row, live = row && row.status !== 'submitted' && page.phase === 'open', base = `${path}/attempts/${row?.id}`
  const act = (what: string, body: unknown, done: string) => request(`${base}/${what}`, 'POST', body).then(() => { toast.success(done) }, failed)
  const fact = (label: string, value: string) => <div className="flex items-center justify-between gap-4 py-2 text-sm"><dt className="text-muted-foreground">{label}</dt><dd className="text-right font-medium tabular-nums">{value}</dd></div>
  return <><Sheet open={!!person} onOpenChange={open => { if (!open) onClose() }}><SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-md"><SheetHeader className="pr-14"><SheetTitle className="break-words">{person?.name}</SheetTitle><SheetDescription>{[person?.number, person?.group].filter(Boolean).join(' · ') || `Tidak terdaftar`}</SheetDescription></SheetHeader>
    {person && <div className="space-y-5 px-4 pb-6"><dl className="divide-y"><div className="flex items-center justify-between gap-4 py-2 text-sm"><dt className="text-muted-foreground">Status</dt><dd><Badge className={STATUS[person.status].tone}>{STATUS[person.status].label}</Badge></dd></div>
      {row && <>{fact('Mulai', time(row.started_at))}{fact('Dijawab', `${row.answered} dari ${page.total}`)}{live && fact('Sisa waktu', left)}{row.submitted_at && fact('Dikumpulkan', `${time(row.submitted_at)}${row.submitted_by === 'time' ? ', waktu habis' : row.submitted_by === 'proctor' ? ', oleh pengawas' : ''}`)}{fact('Pelanggaran', page.lock ? `${row.violations} dari ${page.lock}` : String(row.violations))}</>}</dl>
      {!live ? <p className="text-sm text-muted-foreground">{row ? 'Jawaban sudah dikumpulkan.' : page.phase === 'open' ? 'Belum masuk. Pastikan nomor, PIN, dan token sudah benar.' : 'Tidak mengerjakan sesi ini.'}</p> : <>
        {person.status === 'locked' && <div className="space-y-2"><Button className="w-full" onClick={() => void act('unlock', {}, 'Kunci dibuka.')}><LockOpen />Buka kunci</Button><p className="text-xs text-muted-foreground">Hitungan pelanggaran mulai lagi dari 0.</p></div>}
        {person.status === 'offline' && <p className="rounded-lg bg-warning/10 px-3 py-2 text-sm">{row.held ? `Halaman ujiannya tertutup atau koneksinya putus. Jawaban di perangkatnya terkirim setelah tersambung lagi.` : `Perangkat sudah direset. Menunggu ${who} masuk lagi.`}</p>}
        <form className="space-y-2" onSubmit={(event: FormEvent) => { event.preventDefault(); void act('minutes', { minutes: Number(minutes) }, 'Waktu ditambah.') }}><Label htmlFor="extra-minutes">Tambah waktu (menit)</Label><div className="flex gap-2"><Input id="extra-minutes" inputMode="numeric" maxLength={2} value={minutes} onChange={event => setMinutes(event.target.value.replace(/\D/g, ''))} /><Button type="submit" variant="outline">Tambah</Button></div></form>
        <div className="grid gap-2"><Button variant="outline" onClick={() => setMessage(true)}><MessageSquare />Kirim pesan</Button><Button variant="outline" onClick={() => setAsking('reset')}><Smartphone />Reset perangkat</Button><Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => setAsking('submit')}><Send />Kumpulkan jawabannya</Button></div></>}
    </div>}</SheetContent></Sheet>
    {message && person && <Message path={path} to={row!.id} name={person.name} onClose={() => setMessage(false)} />}
    <ConfirmDialog open={asking === 'reset'} onOpenChange={open => { if (!open) setAsking(null) }} title="Reset perangkat?" description={`${person?.name} boleh melanjutkan di perangkat lain, ${page.entry === 'open' ? 'dengan kode yang muncul setelah ini' : 'setelah masuk lagi dengan nomor dan PIN'}. Jawaban yang belum terkirim dari perangkat lama hilang.`} confirmLabel="Reset" onConfirm={async () => { const made = await request<{ code: string | null }>(`${base}/reset`, 'POST', {}); if (made.code) setCode({ name: person!.name, code: made.code }); else toast.success('Perangkat direset.') }} />
    <ConfirmDialog open={asking === 'submit'} onOpenChange={open => { if (!open) setAsking(null) }} destructive title="Kumpulkan jawabannya?" description={`Jawaban ${person?.name} yang sudah tersimpan dikumpulkan sekarang. Ini tidak bisa dibatalkan.`} confirmLabel="Kumpulkan" onConfirm={async () => { await request(`${base}/submit`, 'POST', {}); toast.success('Jawaban dikumpulkan.') }} />
    <Dialog open={!!code} onOpenChange={open => { if (!open) setCode(null) }}><DialogContent><DialogHeader><DialogTitle>Bacakan kode ini</DialogTitle><DialogDescription>Kepada {code?.name}. Kodenya ditulis di tautan ujian yang sama, di bagian Pindah dari perangkat lain. Berlaku sekali.</DialogDescription></DialogHeader><p className="rounded-lg bg-muted p-4 text-center font-mono text-3xl font-semibold tracking-[0.3em]">{code?.code}</p><DialogFooter><Button onClick={() => setCode(null)}>Selesai</Button></DialogFooter></DialogContent></Dialog></>
}

/** To one attempt, or with `to` null to everybody who is working. Only pages that are open get it. */
export function Message({ path, to, name, onClose }: { path: string; to: number | null; name: string; onClose: () => void }) {
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), who = useWords().participant.toLowerCase()
  const send = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true)
    try { const { reached } = await request<{ reached: number }>(`${path}/message`, 'POST', { text, attempt: to }); if (reached) toast.success(to === null ? `Pesan terkirim ke ${reached} ${who}.` : 'Pesan terkirim.'); else toast.warning('Tidak ada yang sedang terhubung, jadi pesan ini tidak sampai.'); onClose() } catch (error) { failed(error); setBusy(false) }
  }
  return <Dialog open onOpenChange={open => { if (!open) onClose() }}><DialogContent><DialogHeader><DialogTitle>Kirim pesan</DialogTitle><DialogDescription>Kepada {to === null ? 'semua yang sedang mengerjakan' : name}. Muncul di layarnya sekarang juga.</DialogDescription></DialogHeader>
    <form id="message-form" className="space-y-2" onSubmit={send}><Label htmlFor="message-text">Pesan</Label><Textarea id="message-text" autoFocus maxLength={200} rows={3} value={text} onChange={event => setText(event.target.value)} /><p className="text-xs text-muted-foreground">Paling panjang 200 karakter.</p></form>
    <DialogFooter><Button variant="outline" onClick={onClose}>Batal</Button><Button type="submit" form="message-form" disabled={busy || !text.trim()}>Kirim</Button></DialogFooter></DialogContent></Dialog>
}
