/** @jsxImportSource react */
// An exam's sessions: running, coming, and finished, with what would go wrong (SPEC 7).
import { useState, type FormEvent, type ReactNode } from 'react'
import { CalendarClock, CalendarPlus, CircleCheck, CircleHelp, Link2, MapPin, MonitorPlay, Pencil, PencilLine, Plus, Printer, Square, Trash2, TriangleAlert, UserCheck, Users, type LucideIcon } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import type { ExamPage, Phase, SessionRow } from '../../contract'
import { copyText, linkOf } from '../Home'
import { useClock, useWords } from '../words'
import { SessionForm } from './SessionForm'

const PHASES: [Phase, string][] = [['open', 'Sedang berlangsung'], ['coming', 'Akan datang'], ['done', 'Selesai']]
type Editing = { session: SessionRow } | { makeup: SessionRow }

/** `makeup`: opens at once with a makeup session for those who missed this one. */
export function Sessions({ page, creating, onCreate, makeup }: { page: ExamPage; creating: boolean; onCreate: (open: boolean) => void; makeup?: SessionRow }) {
  const { exam, sessions } = page, [editing, setEditing] = useState<Editing | null>(makeup ? { makeup } : null), [asking, setAsking] = useState<{ what: 'close' | 'delete'; session: SessionRow } | null>(null), [why, setWhy] = useState<SessionRow | null>(null), who = useWords().participant.toLowerCase()
  const card = (session: SessionRow) => <Card key={session.id} session={session} usable={exam.status === 'published'} onEdit={() => setEditing({ session })} onMakeup={() => setEditing({ makeup: session })} onClose={() => setAsking({ what: 'close', session })} onDelete={() => setAsking({ what: 'delete', session })} onWhy={() => setWhy(session)} />
  const closing = asking?.what === 'close', path = `/api/ujian/sessions/${asking?.session.id}`, working = (asking?.session.started ?? 0) - (asking?.session.submitted ?? 0)
  return <>
    {exam.status === 'draft' ? <EmptyState icon={CalendarClock} title="Terbitkan dulu ujiannya" description="Setelah terbit, kamu bisa menjadwalkan sesi di sini." />
      : !sessions.length ? <EmptyState icon={CalendarClock} title="Belum ada sesi" description="Sesi menentukan kapan ujian dibuka dan siapa yang ikut." action={exam.status === 'published' && <Button onClick={() => onCreate(true)}><Plus />Buat sesi</Button>} />
      : PHASES.map(([phase, title]) => { const list = sessions.filter(session => session.phase === phase); return list.length > 0 && <section key={phase} className="space-y-3"><h2 className="font-semibold">{title}</h2><ul className="grid gap-3">{(phase === 'done' ? list.reverse() : list).map(card)}</ul></section> })}
    {(creating || editing) && <SessionForm key={editing ? 'session' in editing ? editing.session.id : -editing.makeup.id : 'new'} exam={exam} count={sessions.length} session={editing && 'session' in editing ? editing.session : null} makeup={editing && 'makeup' in editing ? editing.makeup : null} onClose={() => { onCreate(false); setEditing(null) }} />}
    <ConfirmDialog open={asking !== null} onOpenChange={open => { if (!open) setAsking(null) }} destructive title={closing ? `Tutup ${asking?.session.name}?` : `Hapus ${asking?.session.name}?`} confirmLabel={closing ? 'Tutup sesi' : 'Hapus'}
      description={closing ? `${working ? `${working} ${who} masih mengerjakan, dan jawabannya dikumpulkan sekarang.` : 'Tidak ada yang sedang mengerjakan.'} Sesi yang ditutup tidak bisa dibuka lagi.` : 'Sesi ini dihapus dari jadwal. Belum ada yang mengerjakan.'}
      onConfirm={async () => { if (closing) await request(`${path}/close`, 'POST', {}); else await request(path, 'DELETE'); toast.success(closing ? 'Sesi ditutup.' : 'Sesi dihapus.') }} />
    {why && <Why session={why} onClose={() => setWhy(null)} />}
  </>
}

const names = (list: string[]) => list.slice(0, 3).join(', ') + (list.length > 3 ? `, dan ${list.length - 3} lainnya` : '')
function Card({ session: s, usable, onEdit, onMakeup, onClose, onDelete, onWhy }: { session: SessionRow; usable: boolean; onEdit: () => void; onMakeup: () => void; onClose: () => void; onDelete: () => void; onWhy: () => void }) {
  const who = useWords().participant.toLowerCase(), { range } = useClock(), navigate = useNavigate()
  const fact = (Icon: LucideIcon, text: ReactNode) => <span className="flex min-w-0 items-center gap-1.5"><Icon className="size-4 shrink-0 text-muted-foreground" /><span className="min-w-0 break-words">{text}</span></span>
  const people = s.entry === 'open' ? `Lewat tautan, paling banyak ${s.max_open}` : [s.groups.map(group => group.name).join(', '), s.participants.length > 0 && `${s.participants.length} ${who} dipilih`].filter(Boolean).join(' + ') + (s.groups.length ? ` (${s.expected})` : '')
  return <li className="space-y-3 rounded-xl border bg-card p-4">
    <div className="flex items-start gap-3"><div className="min-w-0 flex-1"><h3 className="font-medium break-words">{s.name}{s.paused && <Badge variant="secondary" className="ml-2">Dijeda</Badge>}</h3><p className="text-sm">{range(s.starts_at, s.until)}</p>{s.token && s.phase !== 'done' && <p className="text-sm text-muted-foreground">Token <b className="font-mono tracking-wider text-foreground">{s.token}</b></p>}</div>
      {s.phase !== 'coming' && <Button asChild size="sm" variant={s.phase === 'open' ? 'default' : 'outline'}><Link to={`/app/pengawasan/${s.id}`}><MonitorPlay />{s.phase === 'open' ? 'Awasi' : 'Lihat'}</Link></Button>}
      <RowActions label={`Pilihan untuk ${s.name}`} actions={[{ label: 'Ubah', icon: Pencil, hidden: s.phase === 'done' || !usable, onSelect: onEdit }, { label: 'Salin tautan', icon: Link2, hidden: s.phase === 'done', onSelect: () => void copyText(linkOf(s.code), 'Tautan disalin.') }, { label: 'Cetak daftar hadir', icon: Printer, onSelect: () => navigate(`/app/pengawasan/${s.id}/hadir`) }, { label: 'Kenapa tidak muncul?', icon: CircleHelp, hidden: s.entry === 'open' || s.phase === 'done', onSelect: onWhy }]}
        danger={[{ label: 'Tutup sesi', icon: Square, hidden: s.phase !== 'open', onSelect: onClose }, { label: 'Hapus', icon: Trash2, hidden: s.started > 0, onSelect: onDelete }]} /></div>
    <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm">{fact(Users, people || 'Belum dipilih')}{s.room && fact(MapPin, s.room)}{fact(UserCheck, s.proctors.map(person => person.name).join(', ') || 'Tanpa pengawas')}{s.phase !== 'coming' && fact(PencilLine, `${s.started} mengerjakan, ${s.submitted} selesai`)}</div>
    {s.problems.length > 0 ? <div className="flex flex-wrap items-center gap-2 rounded-lg bg-warning/10 px-3 py-2 text-sm"><TriangleAlert className="size-4 shrink-0 text-warning" /><span className="min-w-40 flex-1">{s.problems.join(' ')}</span>{usable && <Button variant="outline" size="sm" onClick={onEdit}>Lengkapi</Button>}</div>
      : s.phase === 'coming' && <p className="flex items-center gap-1.5 text-sm text-success"><CircleCheck className="size-4" />Siap dijalankan</p>}
    {s.absent.length > 0 && <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted px-3 py-2 text-sm"><span className="min-w-40 flex-1">{s.absent.length} {who} tidak ikut: {names(s.absent)}</span>{usable && <Button variant="outline" size="sm" onClick={onMakeup}><CalendarPlus />Buat susulan</Button>}</div>}
  </li>
}

function Why({ session, onClose }: { session: SessionRow; onClose: () => void }) {
  const who = useWords().participant.toLowerCase(), [number, setNumber] = useState(''), [answer, setAnswer] = useState<{ ok: boolean; name: string; reason: string } | null>(null)
  const ask = (event: FormEvent) => { event.preventDefault(); if (number.trim()) void request<{ ok: boolean; name: string; reason: string }>(`/api/ujian/sessions/${session.id}/why?number=${encodeURIComponent(number.trim())}`).then(setAnswer, error => setAnswer({ ok: false, name: '', reason: error instanceof Error ? error.message : 'Gagal. Coba lagi.' })) }
  return <Dialog open onOpenChange={open => { if (!open) onClose() }}><DialogContent><DialogHeader><DialogTitle>Kenapa tidak muncul?</DialogTitle><DialogDescription>Tulis nomor {who} yang tidak mendapat {session.name}.</DialogDescription></DialogHeader>
    <form className="flex gap-2" onSubmit={ask}><Input autoFocus aria-label={`Nomor ${who}`} maxLength={30} autoComplete="off" value={number} onChange={event => { setNumber(event.target.value); setAnswer(null) }} /><Button type="submit" disabled={!number.trim()}>Cek</Button></form>
    <div role="status">{answer && <div className={`rounded-lg p-3 text-sm ${answer.ok ? 'bg-success/10' : 'bg-warning/10'}`}>{answer.name && <b className="block font-medium">{answer.name}</b>}{answer.reason}</div>}</div></DialogContent></Dialog>
}
